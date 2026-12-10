---
status: active
project: van-gogh
type: kb
tags: [architecture, content-domains, ipc, java, krema]
---

# Architecture — New Content Domains

How VanGogh adds a content domain (Movies, Music, Books, Games, TV, …) while
reusing the Krema IPC, service and frontend patterns. What ships is in
`docs/features.md`; read the controllers and `frontend/src/bridge/` for the exact
shapes rather than copying code from a doc.

My Music is the one section that is not a remote form: it indexes and plays
local files instead of calling an API, so it keeps its own layers. That slice is
documented in "My Music — local songs" below.

## The pattern

Every form is the same four layers; records and clients/services live in
per-form packages under `src/main/java/vangogh/`, controllers share
`controller/`:

| Layer | Example | Job |
|---|---|---|
| Record | `movie/Movie` | plain data carrier the page renders |
| Client | `net/TmdbClient` | one upstream API; poster proxy + failover, no real network in tests |
| Service | `movie/TmdbMovieService` | search/trending, row → record mapping, bounded poster cache |
| Controller | `controller/MovieController` | `@KremaCommand` IoC surface, generation counter, artwork drain |

`VanGoghApp` registers every controller once. The page reaches it through
`frontend/src/bridge/domains.ts`: one `DomainIpc` row per form holds the
request/data/art/event names, the detail request/poll/art triple and `idField`;
`commands.ts` switches on that row. `app/store.ts` keeps one `Session` per form.

IPC invariants (the Windows Krema constraint): a request command is synchronous
on the UI thread and only *kicks off* IO-pool work, returning a generation at
once; data and artwork arrive through drains. `engine.eval` is silently dropped
off the UI thread. Set `JAVA_HOME` and run `mvn compile exec:exec`, never
`exec:java` (it drops the pom's `-XstartOnFirstThread`).

## Adding a domain (checklist)

1. **Record** — `vangogh/<domain>/<DomainItem>.java` (id, title, year, rating,
   genre, overview, posterUrl, plus domain fields).
2. **Client** — `vangogh/net/<Domain>Client.java` behind an injectable
   constructor; no hard-coded network in tests.
3. **Service** — `vangogh/<domain>/<Domain>Service.java` with search/trending and
   a poster data-URI cache capped like `TmdbMovieService.posterCache`.
4. **Controller** — `vangogh/controller/<Domain>Controller.java` with
   `@KremaCommand` methods, `setEventEmitter`, an IO thread pool and a
   generation counter; copy an existing controller's drain skeleton.
5. **Register** — add the instance to `.commands(...)` in `VanGoghApp.main()`.
6. **Frontend** — add a `DomainIpc` row to `bridge/domains.ts`, a card in
   `components/cards/`, a detail view under `components/detail/<domain>/` and the
   form button (`data-domain="<domain>"`) in `components/shell/Sidebar.tsx`.
   Nothing else needs to know the form exists. Then `npm run build` and commit
   the output.
7. **Tests** — stub client + controller test following `MovieControllerTest`.

Reuse `lib/format.ts` (`messageOf`, `secureLink`), the placeholder fallback in
`components/cards/CardShell.tsx`, and the skeleton/empty states in
`components/browse/BrowseView.tsx`.

## Settled decisions

These were open questions in the original design; the code has answered them.
Follow the code, not the question.

- **Explicit per-domain commands** (`requestMovies`, `requestBooks`, …), not one
  dispatcher: it keeps each call narrowly typed.
- **Per-domain records**, not a shared `ContentItem`; the grid shares a renderer,
  not a shape.
- **Domain-specific event names** (`poster`, `gamePoster`, `musicPoster`,
  `bookCover`): controllers stay unambiguous with no `domain` field in art.
- **One shared page** (`src/main/resources/movie-page/`) for every form.

## My Music — local songs

My Music is not a `DomainIpc` row. There is no upstream API, no cards and no
artwork drain: it indexes files that already live on the machine, reads their
tags in the page, and streams the originals back through a loopback server.
The Genius song form (cards, `requestGeniusMusic`, `SongDetailView`) is still
the remote music path; see `docs/music-domain.md`. The two meet only in the
song detail's "Find in local and play" action.

| Layer | File | Job |
|---|---|---|
| Index | `src/main/java/vangogh/storage/LocalSongRepository` | `local_song` rows: list, idempotent `addAll`, batched `saveTags`, remove, clear |
| Server | `src/main/java/vangogh/localmusic/LocalMediaServer` | random-port `127.0.0.1` HTTP server; per-launch token, path allowlist, Range/206 |
| Service | `src/main/java/vangogh/localmusic/LocalMusicService` | recursive scan, picker add, remove/clear, allowlist, stream prefix |
| Controller | `src/main/java/vangogh/controller/LocalMusicController` | `@KremaCommand` surface; async folder scan only |
| Page store | `frontend/src/components/mymusic/localLibrary.ts` | hydrate rows into `Track[]`, read tags/covers, import actions |
| Player | `frontend/src/components/mymusic/transport.ts` | Howler transport + queue store (`myMusicPlayer`) |

`VanGoghApp.main()` constructs `LocalMusicService` from the library database
and registers `LocalMusicController` last; the media server is closed right
after `run()` returns, before the database. Rows are keyed `(user_id, uri)`
where `uri` is the absolute path, so one user can import the same folder twice
without duplicates and another user can index the same file.

### Flow: import

1. `MyMusicView` calls `importMusicFolder()` or `importMusicFiles()`
   (`localLibrary.ts`), which open the native dialog through the bridge. A
   webview drop never exposes the dropped path, so the pickers are the only
   import route: nothing is copied and the picked path is the identity.
2. Folder: `requestLocalMusicScan(path)` bumps a generation, submits the walk
   to the controller's single `local-music-scan` thread and returns at once;
   `pollLocalMusicScan(generation)` drains through `LatestResult` until
   `done`/`error`. `LocalMusicService.scan` follows junctions and directory
   symlinks, skips hidden directories and unreadable entries, keeps the
   playable extensions, sorts paths, and inserts idempotently.
3. Files: `addLocalMusicFiles(paths)` filters to existing playable files and
   indexes them in place synchronously, then returns the reloaded library.
4. Both paths end in `reload()` → `loadLocalMusic()` → `hydrate()`. Newly
   scanned rows have no tags yet, so the tag read below fills them in.

### Flow: launch hydrate and the tag cache

`loadLocalMusic` returns every row plus `baseUrl`. `hydrate()` builds each
row either straight from its columns or by reading the file:

- `tagsReadAt > 0`: the row is complete. `trackOf()` makes a `Track` with no
  file access. A tag edited in another app therefore shows up only after that
  file is read again; that is the accepted cache semantics, not a bug.
- `tagsReadAt == 0` (a row from before V3, or a failed read): `readTrack()`
  fetches bytes `0..2 MiB` from `<baseUrl>&path=<uri>`, parses them with
  `music-metadata`'s `parseBuffer`, and derives the track. Up to four reads run
  at once; each finished track is published, then the whole pass is saved with
  `saveLocalSongTags` in chunks of 500 rows — one `@KremaCommand` and one
  SQLite transaction per chunk, never one command per track.
- Covers are not stored in the database. Once the library is `ready`,
  `loadCovers()` reads each uncached file again (concurrency 2) and stores the
  embedded picture as a blob URL. `cover: null` means "read, no artwork", so a
  coverless track is not reopened on every load.

Every hydrate and clear bumps `runToken`; a tag or cover worker checks it
before writing, so a slow pass cannot resurrect rows a newer load (or Clear)
removed. The same guard drops cache entries for URIs that disappeared.

### Flow: play

1. A row or queue action calls `myMusicPlayer.playQueue(tracks, index)`; the
   whole list becomes the queue and `Transport.load` opens one `Howl`.
2. `createAudioTransport` prefers Web Audio decode and falls back to Howler's
   HTML5 streaming path for formats the decoder rejects (`STREAM_EXTENSIONS`,
   or a missing codec); a failed decode retries once through `<audio>`. The
   loopback URL ends in `&path=`, so the format comes from the indexed path's
   extension, not the URL.
3. Howler's `<audio>` elements are patched to carry `crossOrigin` before `src`
   is assigned; the streaming node is tapped into the shared audio graph.
   `mymusic/audioGraph.ts` owns the only master chain:
   `masterGain → EQ filters (only while enabled) → analyser → destination`.
   The equalizer and every visualizer connect through it; a Butterchurn tap
   must survive an EQ toggle.
4. Auto-advance, shuffle and repeat live in `createPlayerStore`, driven by the
   transport's one-shot `ended` flag, so the queue and the element agree on
   the next row. Removing the current queue row loads its successor; Clear all
   empties the queue.
5. Demo rows (`demo: true`, the bundled fallback library shown only when the
   index is empty) keep a silent clock. A track with no `src` reports an error
   instead of pretending to play.

### Flow: song detail → local file

`SongDetailView`'s primary action calls `findLocalMatches(local.tracks,
detail.title, detail.artist)` from `frontend/src/lib/music.ts`. Matching
normalizes titles (case, accents,
punctuation), accepts containment in both directions with a whole-word rule
for the shorter side, and ranks same artist, then exact title, then shortest
title. One match plays immediately through `myMusicPlayer.playQueue`, several
open a chooser, none reports "not found" and points at the My Music import.

### Where the page lives

`App.tsx` keeps `MyMusicView` mounted with `hidden={view !== "mymusic"}`, so
the library and the player survive navigation. Outside My Music the
`FloatingPlayer` takes over the same `myMusicPlayer` snapshot; its position,
visualizer preference and stop-on-close live in `mymusic/miniPlayer.ts` under
`localStorage["vangogh.mini-player"]`, not the app store. The dock, queue and
Now playing all read the player store through `usePlayerValue` selectors, so a
clock tick re-renders the dock, not fifty rows.

### Rules

- Files are referenced where they live. Never copy audio into the app folder,
  never hand the page a `file://` URL, and keep the media server's two guards:
  the per-launch token and the allowlist of indexed paths.
- Range requests are required, not optional: `<audio>` seeking depends on
  `Accept-Ranges`, `206` and `Content-Range`.
- Local reads and small writes are synchronous SQLite commands on the UI
  thread. Only the folder walk is asynchronous, because the Krema rule
  (`engine.eval` is dropped off the UI thread) forbids the reverse.
- `local_song` schema changes go through a new migration; V1 creates the
  table and V3 adds the tag columns. `tags_read_at` is the cache marker — 0
  means the page must read the file, and a null tag column means the file has
  no such tag.
- The demo library is a fallback, never a second library: it appears only
  when the index is empty.

## Related files

- `AGENTS.md` — commands, IPC constraints, frontend invariants, git workflow
- `docs/features.md` — what ships and the roadmap
- `docs/music-domain.md` — the remote music path (Genius, MusicBrainz, covers)
- `src/main/java/vangogh/controller/` — one controller per form
- `src/main/java/vangogh/localmusic/` — local scan, index service, media server
- `frontend/src/bridge/domains.ts` — the one-row-per-form IPC contract
- `frontend/src/components/mymusic/` — local library, transport, dock, visuals
- `src/main/resources/db/migration/V3__local_song_metadata.sql` — tag columns
- `repos/krema/krema/krema-core/` — vendored, read-only `KremaCommand`/`EventEmitter`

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
documented in "My Music - local songs" below. My Games follows the same pattern
for installs, My Books for PDFs, and My Movies for videos; all are documented
next to it.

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
| Index | `src/main/java/vangogh/storage/LocalSongRepository` | `local_song` rows joined to the per-user lookup tables: list, idempotent `addAll`, batched `saveTags` reusing artist/album/folder rows, remove, clear |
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

`loadLocalMusic` returns every row (joined from `local_song` and its lookup
tables) plus `baseUrl`. `hydrate()` builds each row either straight from its
row or by reading the file:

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
  table, V3 adds the tag columns, V13 normalizes repeated tag text into
  per-user `local_artist`, `local_album` and `local_folder` lookup rows
  referenced by foreign keys, and V15 drops `local_genre` with the page's
  genre lane. The page browses albums only. `local_folder` is not My
  Music's table alone: V14 made My Books share it, so it stays.
  `tags_read_at` is the cache marker — 0 means the page must read the file,
  and a null lookup column means the file has no such tag.
- The demo library is a fallback, never a second library: it appears only
  when the index is empty.

## My Games - local installs

My Games is the second local destination and the fifth Library entry. It is not
a `DomainIpc` row and it is not My Saved or My Collections: the IGDB game form stays
the remote catalogue, while My Games indexes the installs already on the
machine. A row is metadata plus two absolute path references, so nothing is
copied and uninstalling from the page is impossible.

| Layer | File | Job |
|---|---|---|
| Index | `src/main/java/vangogh/storage/LocalGameRepository` | `local_game` rows: list, find, byFolder, idempotent add, link, touchPlayed, remove, clear; `local_game_launch` extras per row |
| Install | `src/main/java/vangogh/localgames/GameInstall` | bounded candidate walk, state calculation, file validation, guarded launch |
| Process | `src/main/java/vangogh/localgames/GameProcess` | finds the game's own processes after its stub hands off |
| Shortcut | `src/main/java/vangogh/localgames/GameShortcut` | compact Windows `.lnk` target parse plus known-folder search |
| Service | `src/main/java/vangogh/localgames/LocalGameService` | catalogue add, folder import, link/re-link, remove, launch files, play, stop |
| Controller | `src/main/java/vangogh/controller/LocalGameController` | synchronous `@KremaCommand` surface; a write returns the reloaded library |
| Page store | `frontend/src/app/store.ts` (`myGames` slice) and `hooks/useMyGames.ts` | rows, selected row, writes, pill state |
| View | `frontend/src/components/mygames/MyGamesView.tsx` | install grid plus selected-game detail pane |

### Keys and states

- A row's key is its identity: `thegamesdb:<id>` for a catalogue game (the
  detail page's "Add to My Games" pill) or `folder:<absolute path>` for an
  import. `UNIQUE(user_id, game_key)` makes both add routes idempotent, and a
  partial unique index on `(user_id, folder)` stops two rows claiming one
  install while leaving unlinked rows alone.
- Install state is read from disk on every list: `ready` when the folder and the
  recorded game file exist, `unlinked` when no folder is chosen, `missing` when
  the folder disappeared, `nofile` when the folder is there but no game file is
  recorded.
- The detail page's launch picker lists every candidate file in the install
  plus shortcuts added later. Picking one writes it to `local_game.executable`,
  so Play always starts the file shown in the dropdown; the page still sends a
  key, never a path to run.
- Extra launch files live in `local_game_launch`, keyed by `(user_id,
  game_key, path)`: a dropped or browsed shortcut survives reloads and re-links
  to the same row. Removing the row cascades the table.
- A dropped file is recorded by its path when the webview exposes one.
  WebView2 usually hides it, so the page asks `resolveLocalGameDrop` to match
  the bare name inside the install folder, Desktop and Start Menu, and only
  then opens the native picker.
- Play starts the file recorded in the database. A picked `.lnk` is stored as
  its target when Windows recorded one; an unparseable shortcut is started
  through `cmd /c start`. Either way the file must still sit inside the install
  folder or be a previously added launch file.
- A launch is followed by process, not by handle. Pressing Play often runs a
  stub — a batch that calls `start`, a `.lnk` the shell resolves, a launcher
  that forks the game and quits — so `GameProcess` counts any live process whose
  executable is the started file or sits inside the install folder. The row
  stays "Now playing" until that process is gone: a 30-second window for a stub
  to hand off before the game appears, then a 5-second grace once it has been
  seen. Stop closes the processes the watcher recorded.
- One game runs at a time: `LocalGameService` refuses a second launch while any
  row is live, and the page disables every other Play button. Stop ends the
  session, and cards read "Ready to play" at rest and "Now playing" while live.
- Playtime accumulates into `playtime_seconds` in small increments while the
  game is live plus a final flush when it exits.

### Rules

- Folder imports are titled from the folder name; a catalogue add keeps the
  catalogue title and artwork when it is linked later.
- Detection is a bounded walk (three levels, a capped entry count): it collects
  every file that looks startable, scores the platform's native binaries first,
  and skips uninstallers, setup tools and redistributables. The picker can be
  reloaded without re-indexing the row.
- Writes are synchronous SQLite calls on the UI thread and answer with the whole
  reloaded library, so there is no generation or drain. A failed link or launch
  keeps the rows and reports one line.
- `local_game` schema changes go through a new migration; V4 creates the table,
  V5 adds `playtime_seconds`, and V6 adds `local_game_launch`.
- My Games and My Saved are separate memberships: the pill adds only to My
  Games, and neither library mirrors the other.

### Where the page lives

`App.tsx` keeps `MyGamesView` mounted with `hidden={view !== "mygames"}`, so the
index and the selected row survive navigation. Like My Music, the view owns the
main column and paints its own top bar in place of the search header; Escape
returns to the browse grid.

## My Books - local PDFs

My Books is the third local destination and the sixth Library entry. Open
Library remains the remote catalogue; My Books indexes the PDFs already on the
machine and reads them in place. A row is metadata plus an absolute folder
and/or file reference, so nothing is copied and removing a row never moves the
PDF.

| Layer | File | Job |
|---|---|---|
| Index | `src/main/java/vangogh/storage/LocalBookRepository` | `local_book` rows joined to per-user author/folder lookups: list, find, byFile, idempotent add, link, setFile, saveProgress, remove, clear |
| Files | `src/main/java/vangogh/localbooks/LocalBookFiles` | bounded PDF walk, state calculation, path validation, title/relative labels |
| Server | `src/main/java/vangogh/localbooks/LocalBookServer` | loopback `/book` route with a per-launch token, allowlist, CORS and byte ranges |
| Service | `src/main/java/vangogh/localbooks/LocalBookService` | catalogue add, file/folder import, link/re-link, picker, selected PDF, progress |
| Controller | `src/main/java/vangogh/controller/LocalBookController` | synchronous `@KremaCommand` surface; a write returns the reloaded library and base URL |
| Page store | `frontend/src/app/store.ts` (`myBooks` slice), `hooks/useMyBooks.ts`, `lib/myBooks.ts` | rows, selected row, base URL, writes, labels, reader URL, pill state |
| Reader | `frontend/src/components/mybooks/PdfReader.tsx` | PDF.js canvases, page/zoom controls, single page or long strip, progress writes, theme-keyed page filter |
| View | `frontend/src/components/mybooks/MyBooksView.tsx` and `MyBookDetail.tsx` | shelf grid plus the book's reading detail |

### Keys and states

- A row's key is its identity: `openlibrary:<workKey>` for a catalogue book (the
  detail page's "Add to My Books" pill), `file:<absolute path>` for one picked
  PDF, or `folder:<absolute path>` for a folder import.
  `UNIQUE(user_id, book_key)` makes every add route idempotent; a partial unique
  index on `(user_id, file)` stops two single-file rows claiming one PDF.
- A folder row stores both `folder` and the selected `file`; a single-file row
  stores `folder = null` and only `file`, so its picker cannot grow into every
  PDF sitting beside it.
- The PDF state is read from disk on every list: `ready` when the recorded PDF
  exists, `unlinked` when no file is chosen, `missing` when the linked folder is
  gone, and `nofile` when the folder is there but the recorded PDF is missing or
  is not a `.pdf`.
- Reading progress is part of the row: `last_page`, `page_count`, `progress`
  (0..1) and `last_read_at`. The reader writes them on page turns and once more
  when it closes, and the reload refreshes the shelf's progress bar.
- The detail page's picker lists every PDF in a folder row (or the one file a
  single-file row carries). Picking one writes it to `local_book.file`, so Read
  always opens the dropdown's entry; the page sends a key, never a path to
  read.
- Read opens the stage: the PDF takes the middle column and the book's tiles
  move into a scrollable rail beside it. Widening hands the rail's room to the
  PDF, and hiding folds the reader into a slim strip that keeps the document and
  the page, so restoring it needs no reload.

### Rules

- Folder detection is a bounded walk: four levels, a capped entry count and a
  candidate cap, skipping hidden and heavy directories. The shallow, shortest
  path sorts first, so a book at the folder root is recommended over a copy
  buried in an "old" subfolder. Detection finds PDFs only.
- A folder import records the best PDF it found; a catalogue add stays
  unlinked until the user links a file or folder. A re-link replaces the row's
  paths without changing its key.
- A linked file must still exist, end in `.pdf`, and, when the row has a
  folder, sit inside that folder. The validated path is what the loopback
  server later serves.
- The reader server is the My Music media-server pattern with one MIME type:
  `127.0.0.1` on a random port, a random per-launch token, and an allowlist of
  paths already in `local_book` or returned by its picker. It answers `GET` and
  `HEAD` with `Accept-Ranges` and `206` responses, which PDF.js needs to fetch
  large books page by page. Nothing outside the allowlist is served.
- PDF.js runs in the page with its bundled worker (`pdfjs-dist`), renders pages
  into canvases, and saves the page number rather than the document. Page fit is
  one page (width or whole page) or the long strip, which stacks every page in
  one scroll and paints only the sheets near the viewport. Arrow keys turn
  pages. The canvas carries `--book-page-filter`; `mybooks.css` sets that
  variable per `data-theme`, so warm skins keep paper and the dark skins invert
  it without a theme sheet learning about the reader.
- Writes are synchronous SQLite calls on the UI thread and answer with the whole
  reloaded library, so there is no generation or drain. A failed link or read
  keeps the rows and reports one line.
- `local_book` schema changes go through a new migration; V8 creates the table
  with the reading-progress columns, and V14 normalizes repeated authors and
  folders into per-user `local_author` and shared `local_folder` lookup rows
  referenced by foreign keys. (V7 is Create's `create_root`, so the
  My Books table lands beside it rather than sharing the number.)
- My Books and My Saved are separate memberships: the pill adds only to My
  Books, and neither library mirrors the other.

### Where the page lives

`App.tsx` keeps `MyBooksView` mounted with `hidden={view !== "mybooks"}`, so the
index, the selected row and the reader server's base URL survive navigation.
The view owns the main column and paints its own top bar instead of the search
header. Escape closes the reader first (the reader marks itself as a lightbox),
then the book detail, then the destination back to the browse grid.

## My Movies - local videos

My Movies is the fourth local destination and the seventh Library entry. Open
Library remains the remote catalogue; My Movies indexes the video files already
on the machine and plays them in place. A row is a title plus an absolute folder
and/or file reference, so nothing is copied and removing a row never moves or
deletes the film. A row is a film or a TV series: the film layout keeps one video
with a dropdown, the series layout paints a watch page with an episode rail.

Like My Books, a TMDB film carries an "Add to My Movies" pill: it writes an
unlinked `tmdb:<id>` row and the row's detail links a video or a folder later.
Imports also stay library entries of their own, one file or one folder at a
time, and a folder import first asks whether the folder is a film or a series.

| Layer | File | Job |
|---|---|---|
| Index | `src/main/java/vangogh/storage/LocalMovieRepository` | `local_movie` rows: list, find, byFile, idempotent add, link, setFile, setKind, saveProgress, restoreProgress, remove, clear |
| Episodes | `src/main/java/vangogh/storage/LocalMovieEpisodeRepository` | `local_movie_episode` rows: list in ordinal order, one-set saveAll with progress kept, episode progress, removeAll |
| Posters | `src/main/java/vangogh/storage/LocalMoviePosterRepository`, `localmovies/LocalMoviePosters` | `local_movie_poster` URL/MIME cache plus image files under `~/.van-gogh/my-movie-posters`: TMDB `/search/multi` title match, first film-or-show result with a poster, session negative cache for unmatched titles |
| Files | `src/main/java/vangogh/localmovies/LocalMovieFiles` | bounded video walk, state calculation, path validation, title/relative labels, natural episode order |
| Server | `src/main/java/vangogh/localmovies/LocalVideoServer` | loopback `/video` route with a per-launch token, allowlist, CORS and byte ranges |
| Service | `src/main/java/vangogh/localmovies/LocalMovieService` | catalogue add, file/folder import, link/re-link, picker, selected video, progress, episode index, kind switch, dropped-name resolution |
| Controller | `src/main/java/vangogh/controller/LocalMovieController` | synchronous `@KremaCommand` surface for writes (reloaded library + base URL); poster refresh/poll drain emits `localMoviePoster` keyed by row |
| Page store | `frontend/src/app/store.ts` (`myMovies` slice), `hooks/useMyMovies.ts`, `lib/myMovies.ts` | rows, selected row, base URL, poster art map, writes, labels, player URL, resume second |
| Player | `frontend/src/components/mymovies/VideoPlayer.tsx`, `PlayerControls.tsx`, `hooks/usePlayerPrefs.ts` | one Video.js instance per source, resume seek frozen per file, five-second progress writes, skip handle, ←/→ skip, ↑/↓ volume, F full screen, auto-next and default-volume preferences |
| View | `frontend/src/components/mymovies/MyMoviesView.tsx`, `MyMovieDetail.tsx` and `MovieDialogs.tsx` | shelf grid, the film detail, the series watch page, folder-kind and keep-episode dialogs |

### Keys and states

- A row's key is its identity: `tmdb:<id>` for a catalogue film whose video is
  linked later, `file:<absolute path>` for one picked video or
  `folder:<absolute path>` for a folder import. `UNIQUE(user_id, movie_key)`
  makes every add route idempotent; a partial unique index on `(user_id, file)`
  stops two single-file rows claiming one video.
- A folder row stores both `folder` and the selected `file`; a single-file row
  stores `folder = null` and only `file`, so its picker cannot grow into every
  video sitting beside it.
- `kind` is the row's layout: `movie` keeps today's page, `series` paints the
  watch rail. A series still stores `folder` and one selected `file`; the row's
  watch columns mirror the episode the player currently opens.
- An episode is one `local_movie_episode` row per video: absolute `path`, title,
  a 1-based `ordinal`, and its own position/duration/progress/last-watched. The
  composite key `(user_id, movie_key, path)` makes a re-index an upsert that
  keeps progress, and the foreign key drops episodes with their row.
- Episodes are ordered by the natural file-name sort, so `Episode 2` precedes
  `Episode 10`; the full path breaks a same-name tie. Overlapping candidate sets
  are de-duplicated before numbering, so the recorded file on its own never
  shifts every ordinal.
- The video state is read from disk on every list: `ready` when the recorded
  video exists, `unlinked` when no file is chosen, `missing` when the linked
  folder is gone, and `nofile` when the folder is there but the recorded video is
  missing or is not a known container. An episode reports `ready` or `missing`.
- Watch progress is part of the row: `position_seconds`, `duration_seconds`,
  `progress` (0..1) and `last_watched_at`. The player writes them every five
  seconds, on pause and on end, and once more when the pane closes; the reload
  refreshes the shelf's progress bar. A series write lands on the episode row and
  mirrors onto the series row in the same round-trip.
- A duration of 0 means the webview never measured the file, so the write is
  skipped in the page and again in the repository: the row keeps its last known
  position instead of a meaningless 0/0 pair.
- The resume second is frozen when the detail mounts. The five-second writes
  reload the row, and a live resume value would recreate the player mid-film.
  A film watched to within five seconds of the end starts over.
- The seek step, auto-next and default volume are page preferences in
  `vangogh.video-player`, not row state. Each field falls back on its own when
  the stored entry is broken, and a live change follows the running player
  without rebuilding it; every later film and episode opens with the same
  values.
- The film detail's picker lists every video in a folder row (or the one file a
  single-file row carries). Picking one writes it to `local_movie.file`, so Watch
  always opens the dropdown's entry; the page sends a key, never a path to read.
- The series detail is the watch page: the player is open from the first paint,
  the episode rail is the right column, and the row's records sit below the
  stage. The rail is exactly as tall as the video and scrolls its list inside
  that frame, so the title box below never stretches it. Picking an episode
  writes `local_movie.file` and restores that episode's position onto the row;
  the rail keeps every episode's own progress. When an episode ends and
  auto-next is on, the next episode in natural order is selected and starts
  playing from its own resume point.
- The film detail's cover, title and actions share one boxed hero tile. The
  cover is the shelf's 2:3 poster frame (the cached TMDB image) beside the copy
  rather than a separate still, so opening the player keeps it as a compact
  portrait thumbnail in the rail instead of hiding a duplicate frame.
- The shelf grid packs cards from 176px (140px below 720px). Each card is the
  movie catalogue's tall poster card (`movie-card` + `card-poster` + `card-info`)
  with the state pill and progress bar added, so My Movies reads like the movie
  grid. The cover comes from a TMDB title match cached as a URL in `local_movie_poster` with the image saved under `~/.van-gogh/my-movie-posters`;
  an unmatched row keeps the monogram placeholder.

### Rules

- A catalogue film arrives through the same `local_movie` insert with null
  `folder`/`file`, so it reads `unlinked` until a video or folder is linked. The
  same key added twice stays one row and the existing row's link is untouched.
- Folder detection is the My Books walk with a video extension list: four levels,
  a capped entry count and a candidate cap, skipping hidden and heavy
  directories. The shallow, shortest path sorts first, so the film at the root is
  recommended over a trailer buried in an "extras" subfolder.
- A folder import records the best video it found; a re-link replaces the row's
  paths without changing its key. A linked file must still exist, end in a known
  container, and, when the row has a folder, sit inside that folder. A series
  import records the naturally first episode instead of the shallowest file.
- Re-indexing a folder is `saveAll`: every walked video, the recorded file and
  every stored episode form the new set, so progress survives and a video
  dropped from outside the folder is not lost by a re-link.
- Toggling a series back to a film keeps its episode rows (and their progress)
  and writes the chosen episode to `local_movie.file`; the page asks which one
  stays. Only a series accepts added episodes, and the Java side refuses the
  write on a film even if the page asked.
- A dropped video whose path WebView2 hides is resolved by bare name inside the
  series folder (`resolveLocalMovieDrop`); an empty answer falls back to the
  native multi-file picker, so a drop is never silently ignored.
- The video server is the reader server with range support as the main event:
  `127.0.0.1` on a random port, a random per-launch token, and an allowlist of
  paths already in `local_movie` or returned by its picker. It answers `GET` and
  `HEAD` with `Accept-Ranges` and `206` responses, which the player needs to seek
  and to start without fetching the whole film. Nothing outside the allowlist is
  served.
- Video.js runs in the page against the loopback URL. Its chrome is restyled
  through the role tokens, so a skin repaints the player without the component
  knowing which one is active. The pane carries `data-player-open`, so Escape
  closes the player first, then the detail, then the destination.
- Opening the player splits the stage at width: the video takes the main column
  and the movie's tiles become a plain flow rail beside it, the My Books
  arrangement. The hero cover stays as a compact thumbnail in the rail, and
  below 1181px the rail stacks under the film.
- Writes are synchronous SQLite calls on the UI thread and answer with the whole
  reloaded library, so there is no generation or drain. A failed link or write
  keeps the rows and reports one line. Episode commands answer with the library
  and the rail in one reply.
- `local_movie` schema changes go through a new migration; V9 creates the table
  with the watch-progress columns, V10 adds `kind` plus `local_movie_episode`,
  V11 adds `local_movie_poster`, and V12 replaces its poster bytes with
  `poster_url`/`poster_mime` while the image file lives under
  `~/.van-gogh/my-movie-posters`. The composite foreign key cascades so
  dropping a row drops its cached URL row.
- Shelf posters stream asynchronously like every other artwork surface: the page
  arms `refreshLocalMoviePosters` only while My Movies is visible, polls
  `pollLocalMoviePosters` (emits `localMoviePoster` `{id: rowKey, dataUri}`),
  and the IO pool does the TMDB search and image fetch. A cached row never
  touches the network; a transport failure is retried later, an empty match is
  remembered for the session.

### Where the page lives

`App.tsx` keeps `MyMoviesView` mounted with `hidden={view !== "mymovies"}`, so
the index, the selected row and the player server's base URL survive navigation.
The view owns the main column and paints its own top bar instead of the search
header. Escape closes the film player first (the pane marks itself as a
lightbox), then the movie detail, then the destination back to the browse grid. A
series opens with its player already in the stage, so Escape goes straight to the
detail and then the grid.

## Related files

- `AGENTS.md` — commands, IPC constraints, frontend invariants, git workflow
- `docs/features.md` — what ships and the roadmap
- `docs/music-domain.md` — the remote music path (Genius, MusicBrainz, covers)
- `src/main/java/vangogh/controller/` — one controller per form
- `src/main/java/vangogh/localmusic/` — local scan, index service, media server
- `src/main/java/vangogh/localgames/` — install detection, launch files, guarded launch
- `src/main/java/vangogh/localbooks/` — PDF detection, local book service, reader server
- `src/main/java/vangogh/localmovies/` — video detection, local movie service, player server
- `frontend/src/bridge/domains.ts` — the one-row-per-form IPC contract
- `frontend/src/components/mymusic/` — local library, transport, dock, visuals
- `frontend/src/components/mygames/` — the local install library and its pane
- `frontend/src/components/mybooks/` — the PDF shelf, reading detail and reader
- `frontend/src/components/mymovies/` — the video shelf, watch detail and Video.js player
- `src/main/resources/db/migration/V3__local_song_metadata.sql` — tag columns
- `src/main/resources/db/migration/V4__local_game.sql` — local install rows
- `src/main/resources/db/migration/V5__local_game_playtime.sql` — playtime column
- `src/main/resources/db/migration/V6__local_game_launch.sql` — saved launch files
- `src/main/resources/db/migration/V7__create_root.sql` — the concept folder row
- `src/main/resources/db/migration/V8__local_book.sql` — local PDF rows and reading progress
- `src/main/resources/db/migration/V9__local_movie.sql` — local video rows and watch progress
- `src/main/resources/db/migration/V10__local_movie_series.sql` — film/series kind and the episode table
- `src/main/resources/db/migration/V11__local_movie_poster.sql` — cached TMDB shelf posters for local movie rows
- `src/main/resources/db/migration/V12__local_movie_poster_url.sql` — stores poster URL/MIME instead of image bytes
- `src/main/resources/db/migration/V13__local_song_normalize.sql` — per-user artist/album/genre/folder lookup tables for local songs
- `src/main/resources/db/migration/V14__local_book_normalize.sql` — per-user author lookup and shared folder reference for local books
- `src/main/resources/db/migration/V15__local_song_drop_genre.sql` — drops `local_song.genre_id` and `local_genre`
- `repos/krema/krema/krema-core/` — vendored, read-only `KremaCommand`/`EventEmitter`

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

## Related files

- `AGENTS.md` — commands, IPC constraints, frontend invariants, git workflow
- `docs/features.md` — what ships and the roadmap
- `src/main/java/vangogh/controller/` — one controller per form
- `frontend/src/bridge/domains.ts` — the one-row-per-form IPC contract
- `repos/krema/krema/krema-core/` — vendored, read-only `KremaCommand`/`EventEmitter`

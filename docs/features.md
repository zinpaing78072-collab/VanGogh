---
title: "Features — what VanGogh ships and how it is wired"
date: 2026-11-29
project: "[[VanGogh]]"
tags: [features, inventory, architecture, roadmap]
status: current
---

# Features — what VanGogh ships and how it is wired

VanGogh is a desktop application (Java 25 + Krema 0.3.2 system webview) that
recommends entertainment content (movies, music, books, games) from a single
user query. Results render in a dark card grid with poster artwork, streamed
through Krema IPC.

Agent rules (commands, IPC constraints, style invariants, git workflow) live in
`AGENTS.md`. This page is the inventory and the settled roadmap.

## Core behavior

- **Input**: a keyword or content name (`"Inception"`, `"Taylor Swift"`,
  `"Minecraft"`).
- **Output**: related content across Movies, Music, Books and Games (all four
  wired).
- **Mechanism**: the frontend invokes `requestMovies` / `requestGames` /
  `requestGeniusMusic` / `requestBooks`; those `@KremaCommand` handlers only
  *kick off* the IO-pool fetch and return the request generation immediately
  (blocking the UI thread on network I/O froze the window). Card metadata
  arrives through the `pollMovieData` / `pollGameData` /
  `pollGeniusMusicData` / `pollBookData` drains (`pending` / `done` / `error` /
  `superseded`); artwork streams through the `pollMoviePosters` /
  `pollGamePosters` / `pollGeniusMusicPosters` / `pollBookCovers` drains
  (emitting `"poster"` / `"gamePoster"` / `"musicPoster"` / `"bookCover"`).
  Skeleton cards show while a fetch is in flight.
- **Navigation**: a collapsible sidebar switches the content form with one
  button per form (Music / Movies / Books / Games) — all four connect to their
  APIs (TMDB, TheGamesDB, Genius, Open Library). **Settings** (sidebar foot)
  opens two cards: **Appearance** (theme picker, read/written through
  `loadTheme` / `saveTheme` into `~/.van-gogh/theme.conf`) and **AI
  recommendations** (reads and writes `~/.van-gogh/llm.conf` through
  `loadLlmSettings` / `saveLlmSettings`, so a key saved there is the key the
  engine uses). **My Lists** and **Favorites** are one destination with two
  filters: the saved-item queue, Favorites being the same queue with the
  favorites filter on (see `docs/my-lists.md`). **Home** and the notification
  button are still shell chrome with no backend; the header avatar opens the
  **Profile** page (a presentation slice: identity, universe stats and
  collection tiles, with no profile store behind it). `Menu` and `Library` are
  section labels, not destinations.

## Tech stack

- **Language**: Java 25 (LTS), compiled with `--release 25`.
- **UI framework**: Krema 0.3.2 (system webview via Panama FFM).
- **Frontend**: React 19 + TypeScript (strict) + Tailwind CSS v4, source in
  `frontend/`, built by Vite into the committed classpath page
  `src/main/resources/movie-page/`.
- **HTTP client**: Java `java.net.http.HttpClient` (Gson for JSON) for the
  content sources; the LLM slice uses `com.openai:openai-java` (OkHttp +
  Jackson) with `baseUrl` pointed at any OpenAI-compatible endpoint.
- **Data sources**: TMDB (movies), TheGamesDB (games), MusicBrainz + Cover Art
  Archive (the earlier album slice), Genius (the live music form), Open Library
  + Open Library Covers (books).
- **Poster proxy**: `wsrv.nl`, with the preference persisted in
  `~/.van-gogh/poster-proxy.conf`. Needed because `image.tmdb.org` is
  unreachable from this machine/ISP (TLS dies mid-handshake;
  `api.themoviedb.org` works) — poster loading depends on the proxy failover.
- **Tests**: JUnit 5; all network calls stubbed (no real API keys needed).
- **IPC**: `@KremaCommand` methods on controllers; `<parameters>true</parameters>`
  in maven-compiler-plugin for argument binding by name.

## Features wired

- `VanGoghApp` — Krema window builder (title, identifier, size, debug mode,
  assets, events, commands).
- `MovieController` — `requestMovies(kind, query)` (non-blocking kickoff,
  returns the generation), data + poster drains, generation-counted poster
  streaming via `events.emit("poster", ...)`; `kind=recommend` routes through
  the LLM engine. `requestMovieDetail` / `pollMovieDetail` /
  `pollMovieDetailArt` resolve one film for the detail page (identity, facts
  ledger, cast & crew, stills, similar rail) with its own generation pair,
  streaming poster/headshots/stills/similar posters as data URIs through
  `movieDetailArt` events keyed by slot (`poster`, `cast:<i>`, `still:<i>`,
  `similar:<id>`). **Watch trailer** opens the TMDB trailer in an in-page
  YouTube embed portaled above the shell; a non-YouTube trailer URL falls back
  to the plain watch link.
- `vangogh.llm` (`LlmConfig`, `LlmClient`, `PromptFactory`, `Pick`,
  `TitleParser`, `Normalize`), `vangogh.recommend` (`PickResolver`,
  `RecommendationService`), `MovieResolver`, `SongResolver`, `BookResolver`,
  `GameResolver` — the AI recommendation engine (all four forms wired): one
  model request composes `title | disambiguator` picks, then TMDB, Genius, Open
  Library and TheGamesDB resolve them in parallel. Config lives in
  `~/.van-gogh/llm.conf` — the single source of truth, written by Settings and
  re-read on every AI search (no restart, no environment overrides). The AI
  toggle is opt-in, so direct search and trending are unchanged — see
  `docs/llm-engine.md`.
- `TmdbMovieService` — trending + search, genre label map, poster data-URI
  cache (bounded at 512 entries). `TmdbClient` — TMDB calls, poster proxy with
  auto failover and preference persistence.
- `GameController`, `TgdbGameService`, `TgdbClient` — TheGamesDB
  search/trending and front-boxart streaming; `requestGames` with
  `kind=recommend` routes through the LLM engine. `requestGameDetail` /
  `pollGameDetail` / `pollGameDetailArt` resolve one game for the immersive
  detail page (fanart hero, stat band, record rail, overview, screenshots,
  platforms, related-games rail), streaming boxart/fanart/screenshots/related
  boxarts as data URIs through `gameDetailArt` events keyed by slot
  (`boxart`, `hero`, `still:<i>`, `related:<id>`).
- `MusicController`, `MusicBrainzService`, `MusicBrainzClient` — the earlier
  MusicBrainz release-group slice (album cards), curated trending MBID list,
  Cover Art Archive cover streaming; MBZ requests are paced (~1/s) with a 503
  backoff-retry — see `docs/music-domain.md`. Not the page's live music form.
- `GeniusController`, `GeniusMusicService`, `GeniusClient` — Genius chart/search
  song lists; `requestGeniusMusic` with `kind=recommend` routes through the LLM
  engine. `requestSongDetail` / `pollSongDetail` resolve one song: credits
  (written/produced/featuring plus the full `custom_performances` bill), album,
  release date, pageviews, the editorial About copy, listen/watch links,
  language + translation count, artwork palette, artist/album identity,
  recording location, community stats and related songs (lyrics, duration and
  audio are dummy data in `DummyMedia` until those sources land).
- `BookController`, `OpenLibraryBookService`, `OpenLibraryClient` — Open Library
  search/weekly-trending and cover streaming (the design-system Book Card:
  poster-card layout, `year  Author · N pages` meta, own click detail);
  `requestBooks` with `kind=recommend` routes through the LLM engine.
  `requestBookDetail` / `pollBookDetail` / `pollBookDetailArt` resolve one work
  (identity, record ledger, description + subjects, editions, author card,
  similar rail) with `BookDetailMapper` folding the work/editions/ratings/author
  payloads, streaming cover/author/edition/similar artwork as data URIs through
  `bookDetailArt` events keyed by slot (`cover`, `author`, `edition:<i>`,
  `similar:<workKey>`). **Browse sample** embeds the first scanned edition
  (`ocaid` from the editions payload) in the Internet Archive BookReader as an
  in-page overlay — full pages for public-domain works, the library's preview
  for lending-restricted scans.
- `vangogh.theme.ThemeConfig` + `ThemeController` — the skin picker:
  `loadTheme` / `saveTheme` (synchronous, `~/.van-gogh/theme.conf`), reply
  `{status, theme, themes}`, so the Settings chips render from the Java registry
  (`ThemeConfig.KNOWN`) and the page carries no theme ids, labels or colours.
  A theme is CSS only: `frontend/src/theme/theme.ts` moves `html[data-theme]`
  and the `#themeSkin` href. See `docs/themes.md`.
- `vangogh.storage` — the persistence layer (data only): `Database` owns the
  SQLite file (`~/.van-gogh/vangogh.db` by default), applies the committed DDL
  once behind `PRAGMA user_version`, and serializes every read/write through one
  connection. Five repositories (`UserRepository`, `ItemRepository`,
  `SavedRepository`, `SearchRepository`, `SearchItemRepository`) are typed by
  jOOQ classes generated at build time from `src/main/resources/db/schema.sql`
  (the build runs that DDL into `target/codegen.db` and reverse-engineers it, so
  nothing generated is committed and no developer database is required). Domain
  records live in `vangogh.storage.model`; DB failures are `FetchError.Storage`.
  Design: `docs/superpowers/specs/2026-11-26-storage-schema-design.md`.
- `LibraryController` + `vangogh.library.LibraryService` — My Lists, the first
  storage-backed slice. `loadLibrary` / `saveLibraryItem(item)` /
  `removeLibraryItem(key)` are synchronous local SQLite calls; artwork streams
  through `refreshLibraryArt` / `pollLibraryArt` as `libraryArt` events keyed
  `form:sourceId`. The service maps the page's flat `LibraryItem` onto `item`
  (`source` = `<provider>:<id>`, card fields in `metadata` JSON) and `saved`
  (the queue row: favorite, status `want`/`progress`/`done`, progress, note,
  `saved_at`); a saved row *is* the My Lists membership, so Favorites is a flag
  on it. `src/main/resources/library/seed.json` seeds 18 real rows once, only
  when the queue is empty. Design and mapping: `docs/my-lists.md`.
- Profile page — presentation slice: the header avatar opens `ProfileView`
  (identity + "Member since", the "My Entertainment Universe" numbers, four
  collection tiles). It is an overlay like Settings: Back/Escape return to the
  covered browse/detail and Escape closes the inline editor first. The identity
  edit is page-local (`state.profile`; no backend or My Lists/Favorites write),
  and "View collection" stays inert until those stores exist. Fixtures:
  `frontend/src/components/profile/profileData.ts`; skin:
  `frontend/src/styles/profile.css`.
- Frontend: shared card grid with per-domain card shapes (movie/game portrait
  posters, music square covers with an artist subtitle, books the Book Card),
  search bar, artwork rendering. The content-form switcher is the collapsible
  sidebar: one `.nav-item[data-domain]` button per form (it replaced the old
  dropdown). The active form lives in `state.activeDomain` in `app/store.ts`;
  the sidebar paints the active button from it, and a click runs the trending
  load. Buttons without `data-domain` are inert shell chrome, except Settings.
  The header AI toggle (`#aiToggle`, `state.ai`) is opt-in and only changes the
  `kind` a search sends (`recommend` instead of `search`); it survives a form
  switch. The header's search bar is left out on the Settings page — the one
  destination with nothing to search — and remounts with the session's query
  when you leave; the notification + profile cluster stays put either way.

**Features pending**: the "Presentation build" items below that are not yet
wired. Loading states shipped (skeleton cards while a fetch is in flight);
retry/empty polish is backlog.

## Frontend structure

The page is a React app. Source lives in `frontend/`; `vite build` writes the
shipped page into `src/main/resources/movie-page/`, which **is committed** — the
Krema shell serves it from the classpath over `http://127.0.0.1:<port>`
(krema-core's `AssetServer`), and Maven must never need Node. `index.html` loads
the hashed module bundle.

- `frontend/src/bridge/` — the **only** place `window.krema`, command names and
  payload shapes appear: `bridge.ts` (typed `invoke`/`on`, unwraps Krema's
  `{payload, timestamp}` envelope, the "API bridge not ready yet." error),
  `types.ts` (hand-written mirrors of the Java records and replies),
  `domains.ts` (one `DomainIpc` row per form: request/data/art/event names, the
  detail request/poll/art triple, `idField`), `commands.ts` (domain → command
  switches, so each call is narrowly typed).
- `frontend/src/app/` — `store.ts` (module-level observable state +
  `useSyncExternalStore`; the sessions map *is* the store), `actions.ts` (named
  transitions; no bridge calls, so it tests in isolation), `types.ts`,
  `navigation.ts`, `App.tsx` (subscriptions + layout).
- `frontend/src/hooks/` — `useContent` (request → data drain → artwork drain),
  `useDetail` (detail request + art drain, keyed by the detail `nonce`),
  `useArtwork` (App-level event subscriptions), `useLibrary` (the library read,
  the artwork drain, the save/toggle/advance/remove writes and `useSavedItem`),
  `useEscape`, `useNarrowSidebar` (`NARROW_WIDTH = 900`).
- `frontend/src/components/` — `shell/{Sidebar,Header}`, `browse/BrowseView`
  plus `cards/` (shared `CardShell`/`CardArtwork`, portrait `PosterCard`,
  `MusicCard`, `BookCard`, `CardSaveActions` — the bookmark/star controls on
  every grid card, placeholders), `library/MyListsView` (the queue),
  `settings/SettingsView`, `profile/ProfileView` (plus its `profileData.ts`
  fixtures), and one folder per detail view: `detail/song` (incl. `player.ts`,
  the module-level player store the detail and its `PlayerBar` share),
  `detail/movie`, `detail/book`, `detail/game`.
- `frontend/src/lib/library.ts` / `libraryCard.ts` — the detail→row and
  row→card mappers the queue and the detail pages share.
- `frontend/src/styles/` — `base.css` (structure + role tokens' Starry
  defaults), `music-detail.css`, `movie-detail.css`, `book-detail.css`,
  `game-detail.css`, `library.css`, `settings.css`, `profile.css`,
  `tailwind.css`; imported once, in that order, so the bundled sheet is a
  single `<link>`.
- `frontend/public/` — `theme-starry.css`, `theme-liquidneon.css`, the
  backdrops, `posters/`. Vite copies them to the output root verbatim, so
  `#themeSkin` and the backdrop `url()`s still resolve from the page directory.
- `frontend/src/theme/theme.ts` — the only module that knows a theme exists:
  `loadTheme`/`saveTheme`, moves `html[data-theme]` and the `#themeSkin` href.
  `main.tsx` awaits it before the first render; the chip list is painted from
  the reply (`ThemeConfig.KNOWN` is the registry).

**Sessions survive navigation.** One session per content form lives in the store
(`app/types.ts` → `Session`), so leaving a form saves nothing and returning
restores everything — last query, cards, artwork, open detail and scroll
position — with no IPC. Switching to a form with no cards loads trending. Page
memory only — closing the app clears it. A form's own button is a no-op while
that form is active; Back/Escape leave a detail. Settings and Profile are
round-trips: `settingsReturn` / `profileReturn` remember whether the overlay
covered the grid or a detail, and a detail's late reply cannot unhide over
either. Leaving a loading form cancels its request and returning re-fires it;
leaving a ready form keeps the cards and only resumes the poster drain.

Rules that keep the graph acyclic: `bridge/domains.ts` is data only (no React);
cards take an `onOpen` callback, so `cards/` never imports `actions.ts`;
`BrowseView` passes `openDetail` in; the detail views paint themselves and `App`
only decides visibility. A new content form is a `DomainIpc` row, a card, a
detail view and its hook wiring — nothing else needs to know it exists.

## Presentation build — decided feature set (2026-11-10 brainstorm)

Main goal: **the course presentation**, not production. These decisions are
settled — agents follow them. Implementation details (API providers, LLM
models, prompt design) are left to each builder slice.

- **Recommendation engine core: LLM API.** The LLM *composes* the picks for a
  query; the wired content sources (TMDB, TheGamesDB, Genius, Open Library)
  *resolve* each pick into a real card. Do not build a deterministic API search
  as the result source — it would contradict the re-run behavior below.
- **One query, four content forms.** A single search can yield recommendation
  cards in Movies, Music, Books and Games; each form comes from a source slice
  (one form per slice); recommendations are lazy, only when the search bar
  toggle is on.
- **Search box accepts titles or vibes**, plus preset **tag chips** and
  fill-in **templates** (e.g. "albums that sound like ___, but for ___").
- **Re-running a search gives a fresh recommendation set** — the headline demo
  moment ("it thinks, it is not a database").
- **Favorites feed the engine.** Saved items influence later recommendations,
  across all four forms.
- **Detail view from every card**, everywhere cards appear (results, My Lists,
  My Searches, recommendations) — implemented per content form, one form at a
  time.
- **Saving model.** A card saves into **My Lists** (Watchlist + Favorites,
  across all four content forms). A whole query's saved results go into
  **My Searches** — a separate top-level area, *not* a My Lists item.
- **Storage: SQLite from day one.** Single database file under `~/.van-gogh/`
  (decided over flat files so the later database + login requirement rides on
  real tables).
- **Parked until their requirements land:** user accounts / login. Storage is
  designed so profiles slide on top without a rewrite.
- **Backlog (not in the presentation build):** trending-on-launch,
  recent-search chips, list export, "already enjoyed" marks, loading/empty
  polish. The LLM engine slice is the riskiest — schedule it early.

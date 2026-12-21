---
title: "Features — what VanGogh ships and the settled roadmap"
date: 2026-12-01
project: "[[VanGogh]]"
tags: [features, inventory, roadmap]
status: current
---

# Features — what VanGogh ships and the settled roadmap

VanGogh recommends films, music, books and games from one query: Java 25 +
Krema 0.3.2 webview, React 19 page. Agent rules are in `AGENTS.md`; this page is
the inventory and the settled roadmap. For *how* a form is wired, read the code
and `architecture.md`; for IPC names, `frontend/src/bridge/domains.ts` is the
contract.

## What ships

| Form | Source | Cards | Detail |
|---|---|---|---|
| Movies | TMDB | poster grid | cast, stills, trailer, similar |
| Music | Genius | square covers | credits, About, listen links, related |
| Books | Open Library | Book Card (`year  Author · N pages`) | editions, subjects, author, archive sample |
| Games | IGDB | boxart grid | screenshots, platforms, similar |

- **Home is the front door.** The launch screen paints four rails — Movies,
  Music, Books, Games — from a cached AI set in `~/.van-gogh/home.json`, falling
  back to the shipped `home/sample-set.json`. A silent print runs after first
  paint (three seeds drawn from My Saved, four `recommend` requests, all-or-
  nothing write); **Surprise** reveals the prepared set and starts the next
  print. A reveal replays the rails' staggered card entrance, so a new set pops
  in even when some picks repeat. The header's search box fills all four rows at
  once. A Home card opens
  its own detail, so the form tabs keep their sessions. Fetched posters are kept
  in `~/.van-gogh/home-art.json` beside the set, so a launch paints complete
  rails with no network; only a card with no cached image streams in. See
  `docs/superpowers/specs/2026-12-01-home-screen-design.md`.
- **One query, four forms.** The sidebar switches form; each form keeps its own
  session (query, cards, artwork, open detail, scroll) in `app/store.ts`, so
  leaving and returning costs no IPC. A form with no cards loads trending.
- **Trending paints from a snapshot.** Each form's last trending grid — items
  and artwork together — is kept in `~/.van-gogh/trending/<form>.json`, so a
  launch or a first visit shows cards before the network answers. Clicking the
  form that is already on screen (or submitting an empty search box) fetches
  fresh trending and replaces the snapshot; a failed refresh keeps the old grid
  and reports above it. Search and AI results never touch the snapshot.
- **A blank poster retries itself.** The backends skip an image they could not
  fetch, so a finished drain is not a finished page. Home's cached set, Home's
  search and Surprise rows, and My Saved re-arm their own artwork stream twice,
  with a doubling backoff, which re-fetches only the misses (Home, Home rows),
  serves the stored posters from the database (My Saved), or retries just the
  failed URLs (Home's content rows); a card that fails three times keeps its
  placeholder. A row's re-arm never re-runs the search or the recommendation.
  Surprise's reveal names the set it is showing, so a print that lands in the
  background cannot pull the retry onto the newer, still-unseen set. The browse
  grid's posters ride the content request, so it has no re-arm.
- **AI mode, opt-in.** The header toggle sends `kind=recommend`; a model composes
  picks and each source resolves them into ordinary cards. No cache: a re-run is
  a fresh set. See `docs/llm-engine.md`.
- **Detail page from every card**, as in-page overlays: trailer (YouTube embed)
  and book sample (Internet Archive reader).
- **My Saved** — one SQLite-backed queue across all four forms, with local
  title search and status/form/favorite filters. See `docs/my-lists.md`.
- **My Music** — a local library indexed in `local_song`. Import a folder
  (recursively, junctions followed) or add files through the native picker;
  every path is referenced where it lives, never copied into the app.
  Tags are read with music-metadata once and saved back into per-user
  artist/album/folder lookup rows referenced by the song, and covers
  are read from the file. Each row is streamed back through a
  token-gated loopback Range server (never `file://`). Search, an album
  lane, a play queue with drag-to-reorder and per-row remove
  (Clear all drops every indexed path), and the dock with seek, volume, speed,
  shuffle/repeat and a five-band equalizer. Now playing opens from the dock track
  and carries the visualizer stage: canvas spectrum, circular and particle modes,
  WaveSurfer waveform, Butterchurn MilkDrop presets and a Three.js scene, each
  lazily loaded with a canvas fallback. A song detail's primary action searches
  `local_song` by title: one match plays, several open a chooser, none reports
  "not found". Leaving My Music keeps playback alive in a floating player:
  dragged by its grip, closable, maximizable back to My Music, and toggleable
  between cover and a miniature spectrum. Settings decides whether closing it also stops the
  music and whether the spectrum is the default view. The bundled 60-track demo
  library is the empty-index fallback, not a second library. See
  `docs/prototypes/music_player/` for the review prototype.
- **My Collections** — a destination of its own: the saved rows filed into named
  collections, with many-to-many membership and local collection-name search;
  only filed rows show there, and with no collections the screen offers creating
  one or going to My Saved.
  A collection's page has the full checklist; a browse card's right-click menu
  files it in place (and can create a shelf inline), and every detail page
  carries the same menu behind a Collections action. Filing never happens on a
  lane card. See `docs/collections.md`.
- **My Games** — the local install library, separate from My Saved and from the
  IGDB catalogue. Add an install folder through the native picker, or press
  "Add to My Games" on a game detail to keep the catalogue title until the
  install is linked. The folder and the game file inside it are referenced in
  place and never copied; every row reports whether it is ready, has no folder,
  lost its folder or has no game file. Link/Re-link attaches a folder, and a
  launch-file picker lists every startable file detection found so Play starts
  the chosen one; drop a shortcut (or browse) to add another, and the extras
  survive reloads. Play starts the file recorded in the database — including a
  batch or shortcut stub, which hands off to the game's own process so the row
  stays "Now playing" until that game closes. Remove drops the row without
  touching the folder. One game runs at a time: a title reads "Now playing"
  while live, Stop ends it, and the total playtime accumulates on the row. While
  a launch is live the app drops into **hiatus mode**: the shell, backdrop and
  floating player stop painting and a flat Now playing panel takes over, with
  Stop and Show Van Gogh (one game at a time; the switch and the music choice
  live in Settings). The Zzz button beside Settings enters hiatus by hand with no game
  running, and that panel offers just Stop hiatus. The nav bar follows My
  Music's: the wordmark appears only when the sidebar is collapsed, the lanes
  filter the shelf (Installed, Playing, Needs setup) and leave an open game, and
  + carries the folder import and the account menu. See
  `architecture.md` (My Games - local installs).
- **My Books** — the local PDF library, separate from My Saved and from the
  Open Library catalogue. Add a PDF or a folder through the native picker, or
  press "Add to My Books" on a book detail to keep the catalogue title until a
  file is linked. Paths are referenced in place and never copied, and repeated
  authors and folders are shared per-user lookup rows; a folder row
  lists every PDF inside it and a dropdown chooses the one the reader opens,
  while a single-file row keeps just that file. Every row reports whether it is
  ready, has no file, lost its folder or has no PDF. Read opens the stage: the
  PDF sits in the middle column with the book's tiles in a rail beside it, page
  and zoom controls in the toolbar and settings as an inline strip (never a
  popover under the pane). The pane can take the whole column, hiding the rail,
  or fold into a slim strip that keeps the page. Page fit is one page by width,
  one whole page, or the long strip that stacks every page in one scroll; the
  pane is one page tall, so a sheet is never cut by a fixed slice of the window.
  Arrow keys turn pages. The paper keeps the skin's grade, goes dark or shows the
  PDF's original colours. Those choices persist across books.
  Page turns and closing save the page, count and percent back onto the row, and
  the shelf paints the progress. The reader fetches through a token-gated
  loopback server with byte ranges. The nav bar follows My Music's: the wordmark
  appears only when the sidebar is collapsed, the lanes filter the shelf (Shelf,
  Reading, To read) and leave an open book, and + carries the PDF/folder
  imports and the account menu. See `architecture.md` (My Books -
  local PDFs).
- **My Movies** — the local video library, separate from My Saved and from the
  TMDB catalogue. Add a video or a folder through the native picker; a TMDB film
  can also enter with its detail's Add to My Movies pill as an unlinked row whose
  video or folder is linked later. Paths are referenced in
  place and never copied; a folder import asks whether the folder is a movie or a
  TV series. A movie folder lists every video inside it and a dropdown chooses the
  one the player opens, while a single-file row keeps just that file. A series
  folder indexes its videos as episodes on a watch page: the player is open from
  the first paint, the episode rail sits beside it, and the details follow below.
  Episodes sort naturally (`Episode 2` before `Episode 10`) and each keeps its own
  resume point; drop more videos on the rail or use Add episodes, and the rail
  re-sorts and renumbers around them. The rail is exactly as tall as the video
  and its list scrolls inside that frame, so a long folder never stretches the
  page even though the series' title box continues below the player. The series'
  title, cover and actions share a panel tile like the records below, and an
  episode that ends rolls into the next one when auto-play next is on.
  The Movie / TV series toggle switches a row
  between the two layouts: turning a series into a movie asks which episode stays
  as its video, and every episode keeps its progress for a switch back.
  Every row reports whether it is ready, has no file, lost its folder or has no
  playable video. Watch opens the film stage: the film plays in the main column
  with the movie's tiles in a rail beside it, and below 1181px the rail stacks
  under the player. The film's cover, title and actions share one boxed hero
  tile: the cover is the same cached 2:3 poster as the card and stays a compact
  portrait thumbnail when the player is open. The
  player is Video.js over a token-gated loopback server with
  byte ranges, so seeking starts without fetching the whole file, and its chrome
  takes the active skin's colours. Position, duration and percent are written
  every five seconds and on close, the shelf paints the progress, and reopening
  resumes where the film stopped; a film watched to the end starts over. A skip
  strip under the player steps back and forward by a chosen 5, 10 or 30 seconds
  and sets the default volume, both remembered for every later film and episode,
  and the resume second stays frozen per file so a skip never recreates the
  running player. Arrow keys skip by the
  same step, up and down nudge the volume, and F toggles full screen. The shelf
  uses the movie catalogue's tall 2:3 poster card: each row's title is matched
  on TMDB once and the first film-or-show result with a poster is fetched and
  cached as a URL in `local_movie_poster` with the image saved under
  `~/.van-gogh/my-movie-posters`, so a re-open costs no network; an
  unmatched title keeps the monogram placeholder. Cards pack
  from 176px (140px below 720px), so more film frames fit across a wide shelf.
  Escape
  closes the film player first, then the detail. The nav bar follows My Music's:
  the wordmark appears only when the sidebar is collapsed, the lanes filter the
  shelf (Shelf, Watching, Unwatched) and leave an open movie, and + carries the
  video/folder imports and the account menu. See `architecture.md`
  (My Movies - local videos).
- **My Searches** — save an active query's result set as it stands (all four
  shelves from Home, the active shelf from a form; trending/default pages have
  no Save button) and reopen it offline: cards and artwork are frozen together,
  a card still opens its live detail page, and **Update results** re-runs the
  saved query behind a confirmation and merges fresh cards to the front of each
  shelf while keeping every saved card. The saved set page shows only the name,
  date, Update button and shelves. Names are unique; a duplicate offers Replace
  (a full overwrite from the current page) or Rename. See `docs/my-searches.md`.
- **Create and Projects** — one run sheet turns saved works, typed seeds or
  finished concepts into an original character, world, storyline, faction or
  conflict. Five fixed templates, up to five seeds, one optional angle, one
  prose language (English, or Burmese with English labels, titles and names),
  one destination; each run writes one 250–350-word concept as a Markdown
  file under `<root>/<Project>/<kind>/<slug>.md`, where the root is
  `<Documents>/VanGogh` until the Projects header points it at any other
  writable folder (one `create_root` row; the old folder keeps its files). There
  is no canon and no
  project-fed generation: concepts are standalone files, and a project is just
  the folder that holds them. Fields and prose edit in place behind one Save
  (`⌘S`), with a dirty prompt, an mtime conflict banner, in-place Adjust with no
  history, delete confirmation and a vanished-file state. Projects lists only
  folders that hold a concept; My Collections can start a run from up to five of a
  collection's works. See `docs/create.md`.
- **Six skins** - Starry Night (default), Liquid Neon, Dark Platinum and a
  vector alt of each, swapped live from Settings. The header's sun control and
  Settings' Background card tune the backdrop's brightness and blur per skin.
  See `docs/themes.md`.
- **Accounts, first-run signup and reset.** One profile per machine: name,
  email and password, confirmed by a six-digit code mailed over SMTP. A code
  lasts ten minutes, dies after five wrong guesses, and resends are paced at
  60 s and five per hour. Sign-in has **Remember me** (checked keeps the session
  across relaunches; unchecked asks again next launch) and **Forgot password?**
  mails a reset code, lets the user set a policy-checked new password without
  signing in, and returns to sign-in. Settings → Account signs out; Edit
  Profile saves the name, username, email, photo and cover banner to the
  account row; see `docs/account.md`.
- **Settings** is split into five tabs: **General** (Appearance - `theme.conf`,
  Background brightness and blur per skin (the same pair as the header's sun
  control), AI recommendations - `~/.van-gogh/llm.conf`, Account), **Movie**
  (seek step, auto-play next episode, default volume), **Song** (music volume
  and playback speed, floating player switches and position, equalizer preset
  and bands, visualizer default mode and HUD, local music library import and
  clear), **Book** (PDF page fit, paper grade and full-width pane) and **Game**
  (the hiatus switch and keeping music playing during hiatus). Player
  preferences and music controls persist locally. The Game hiatus card turns
  hiatus mode off, or lets music keep playing while it is on. **Profile** shows
  the signed-in account's name, username, photo, banner and member date from
  the stored account, live library numbers (**Saved**, **Favorites**,
  **Collections**) that open My Saved, My Saved filtered to favorites, and My
  Collections, and the newest four collections (latest-member artwork, item
  count, stored accent) opening their edit pages, with a
  `View all collections` link once a fifth exists and a `New collection` empty
  state. Edit Profile writes name, username, email, photo and cover banner to
  the account row with server-side validation and in-dialog errors; Change
  Password's verification and OTP delivery remain a clearly labelled local mock
  until slice 3. `Menu` and `Library` are shell chrome.

**Operational gotchas**: the queue lives in `~/.van-gogh/vangogh.db`. TMDB
posters depend on the `wsrv.nl` proxy failover (`~/.van-gogh/poster-proxy.conf`)
because `image.tmdb.org` is TLS-blocked from this network — see
`docs/debug-records/`. Load the page build in a browser with `node
preview/serve.js` (`docs/preview-harness.md`).

## Settled roadmap decisions (2026-11-10 brainstorm)

Course presentation is the goal; these are decisions, not options:

- **The LLM composes picks; content sources resolve them.** A deterministic API
  search as the result source would kill the re-run demo.
- **Four forms from one query**; recommendations are lazy (only when the AI
  toggle is on).
- **Search takes titles or vibes**, plus tag chips and fill-in templates.
- **A re-run gives fresh recommendations** — "it thinks, it is not a database".
- **Favorites feed the engine** across forms.
- **Detail view from every card**, one form at a time.
- **Saving**: a card saves into My Saved; a whole query's saves go into a
  separate **My Searches** area.
- **SQLite from day one**, one file under `~/.van-gogh/`, so login/profiles can
  ride on real tables later.

**Accounts:** slice 2 ships first-run signup and the stored session, and slice 3
has started with sign-in (Remember me), sign-out, profile editing and
`Forgot password?` reset; still slice 3: change-password and a file-level
`autoResume` setting. **Backlog:**
recent-search chips, list export, "already enjoyed" marks, loading/empty polish.

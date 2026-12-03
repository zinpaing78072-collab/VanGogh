# UI preview harness

The real page, in a normal browser, with a fake IPC bridge. Refresh (or let HMR
do it) to see a UI edit — no `mvn`, no native window, no API keys, no poster
proxy.

Why it exists: the app is a system-webview desktop app, so looking at a UI change
used to mean `mvn compile exec:exec` and squinting at a native window — minutes
long, unautomatable. The page is a static bundle served over loopback, so it can
run anywhere that serves it. Its one shell seam is `window.krema.invoke` and
`window.krema.on`; the harness fills that seam with fixtures. Nothing in
`src/main/java` or the app's own code is modified.

## Run it

Pick the loop by what you changed:

```sh
cd frontend && npm run dev       # → http://localhost:5173 — React source, HMR
node preview/serve.js            # → http://127.0.0.1:8788 (the built page)
PORT=9000 node preview/serve.js
VANGOGH_PAGE_DIR=frontend/dist node preview/serve.js
```

`npm run dev` is the fast loop for components, styles and page logic: Vite serves
`frontend/src` and injects `preview/fixtures.js` + `preview/mock-krema.js` before
`</head>`, exactly like `serve.js` does for the built page. Use `serve.js` to look
at what actually ships or at a staging build (`npm run build:staging`). The Zed
tasks **preview UI (browser, mock IPC)** and **check UI (headless)** do the same.
The harness has no dependencies; `npm run dev` needs one `npm install` in
`frontend/`.

`/` redirects to the app keeping `?scenario=`; `/movie-page/*` serves the
committed Vite output; `/preview/*` serves the harness. `index.html` is the only
transformed response — the two classic scripts are injected ahead of the module
bundle, so the mock is installed before the app asks for it.

## Scenarios

`?scenario=` picks a state that is hard or impossible to reproduce on demand in
the real app.

| URL | Shows |
|---|---|
| `/movie-page/index.html` | trending, ~3 drain ticks of skeletons, artwork streaming |
| `?scenario=slow` | 40 pending ticks (~4 s of skeletons) |
| `?scenario=empty` | done reply with zero items |
| `?scenario=error` | red error state |
| `?scenario=noposters` | done, artwork never arrives — every placeholder visible |

Sidebar buttons and the search box work in every scenario; each form serves its
own fixtures, and a search that matches nothing falls through to empty.

`?theme=<id>` starts the mock with that skin stored, exactly as if Settings had
saved it last session. It accepts any id in `preview/mock-krema.js` `THEMES`;
an unknown id falls back to Starry Night like `ThemeConfig.read`. You can also
switch skins live from the Settings page — the mock implements `loadTheme` /
`saveTheme`, so the chips, repaint and "reopen shows it pressed" path all work.

## What the mock implements

Real contracts, not simplified ones. `preview/mock-krema.js` mirrors every
command and event in `bridge/domains.ts`; that file is the list. Pacing stays
`pending → done`, which is why skeletons and the staggered artwork stream are
both exercised. A superseded generation answers `superseded`, so the
request-sequence guard in `hooks/useContent.ts` is exercised rather than bypassed.
An unmocked command rejects with `preview: command not mocked: <name>` and logs a
warning — add it to the mock rather than letting it fail silently.

`preview/fixtures.js` is keyed by form and holds the **real resolved-item
shapes** the controllers hand the page, so it survives the LLM engine slice (the
engine picks titles; sources still resolve them into these same card objects).
Artwork: movies reuse the real posters in `movie-page/posters/`; other forms get
SVG gradient covers coloured from an id hash, so cards are visually distinct. Each
detail fixture (`songDetail`, `movieDetail`, `bookDetail`, `gameDetail`) supplies
the extras its source adds beyond the card, and the mock composes the real detail
shape from those plus the clicked card — so the test drives the same art stream
the controller emits. One book edition and one game deliberately lack artwork, so
the placeholder path stays exercised.

Fixtures include the cases CSS breaks on first: a long title, an unbreakable
55-character word, a null rating, an empty artist, a book with no page count, and
a movie with no artwork (`The Shawshank Redemption`, id 278).

## Using it as an agent

1. Edit a component, `frontend/src/styles/base.css`, a `frontend/public/theme-*.css`
   sheet, or anything under `frontend/src/`.
2. Let Vite HMR repaint (`npm run dev`), or `npm run build` + `browser.reload`.
3. `browser.snapshot` / `browser.evaluate` for structure, `browser.screenshot` for looks.
4. `browser.console` with `level: "error"` — the mock logs every request and
   subscription with a `[preview]` prefix, so a wiring mistake is visible.

`window.__preview.stats()` reports what the page actually consumed
(`scenario`, `form`, `generation`, `dataPolls`, `delivered`, `artworkEmitted`,
`theme`, `themeLoads`, `themeSaves`). Hop across builds instantly with
`?scenario=empty|error|noposters`.

## Automated checks

```sh
node preview/check.js                          # pass/fail, exit 1 on any failure
node preview/check.js --verbose                # also prints each test's preview stats
node preview/check.js --page=frontend/dist     # a staging build instead
```

`cd frontend && npm run verify` runs typecheck, lint, Vitest, a fresh build and
then this gate against the shipped output. `preview/check.js` is the source of
truth for the exact assertion list; it covers the grid, sidebar/switcher, search
hit/miss, the AI toggle, per-form sessions, all four detail views and their
overlays, Profile, Settings (including the search bar it leaves out), themes,
the responsive ladder, the empty/error/
no-posters/slow scenarios, and the supersede guard. It exits 1 on any failure, so
it can gate a commit.

Each assertion is a `check(label, ok, detail)` in a test's `run(page)`. The
`page` helper gives `settle()`, `stats()`, `dom()`, `selectForm()`, `search()`,
`evaluate()`, and `resize(w, h)` / `resetViewport()` for the breakpoint ladder. To
pin new behaviour, add a test object to `TESTS`.

Two things worth knowing before you write assertions:

- **Page console errors fail the test automatically** — a wiring mistake shows up
  without an explicit assertion.
- **`settle()` waits on `__preview.stats()`**, not a timer: it returns when the
  data drain reported `done`/`error` *and* the artwork drain reported −1, so the
  checks are not flaky on a slow machine.

The responsive groups drive `Emulation.setDeviceMetricsOverride` and read the grid
back with `measureGrid(page, width)`; they wait for the sidebar rail to stop
animating (below 900px `useNarrowSidebar` collapses it) and check text boxes
against the card box rather than trusting `scrollWidth`.

Verify the gate still bites after editing it: point one entry in `MOVIE_ART` at a
nonexistent file and three checks should fail. If they do not, the artwork
assertions have gone dead.

## What it does not cover

The harness fakes the bridge, so it says nothing about the bridge. These still
need a real run:

- IPC threading and drain delivery (the Windows `engine.eval` constraint)
- the JVM/native shell: window creation and `-XstartOnFirstThread`
- the TMDB poster proxy and its failover, real API responses and rate limits
- anything in `src/main/java` — the JUnit suite covers that side with stubs

Rule of thumb: **layout, styling and page-side code go through the preview;
shell, IPC and network code go through the app.**

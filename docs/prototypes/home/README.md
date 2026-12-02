# Home — static prototypes

Four standalone directions for the **Home** screen described in
[`docs/superpowers/specs/2026-12-01-home-screen-design.md`](../../superpowers/specs/2026-12-01-home-screen-design.md),
drawn in the **Starry Night** skin. They exist to settle layout, density and
disclosure before the React slice is built.

- **No backend, no IPC, no build step.** Classic `<script>` tags, plain CSS and
  two prepared sets in `data.js`.
- **One slice.** Nothing here imports or changes `frontend/` or `src/main/java/`;
  the pages are review artifacts under `docs/`.
- **The real shell.** `base.css` and `theme-starry.css` are linked from
  `frontend/`, so the sidebar, sticky header, search bar, AI toggle, role tokens,
  card ladder and Starry Night backdrop are the app's, not a copy.

Start at [`index.html`](index.html) — it links all four variants, the state
demos and a feature matrix.

## Run it

```sh
cd docs/prototypes/home
node serve.cjs            # → http://127.0.0.1:8646/docs/prototypes/home/index.html
PORT=9000 node serve.cjs  # another port
```

`serve.cjs` is a zero-dependency static server rooted at the repo (the pages
link `../../frontend/…/base.css`, so the root matters). `file://` also works —
there is no `fetch`. Use a real server when checking the sidebar's narrow
behaviour and the sticky header.

## The four directions

| # | File | Thesis | What is interactive |
|---|------|--------|---------------------|
| A | `v1-rails.html` | **The spec, literally.** Four horizontal shelves in sidebar order, grid cards with save controls. | Rails loop on their own (adjacent rows run opposite ways and flip every 12 s, pausing under the pointer), per-row skeleton/empty/error/Retry, search, Surprise, save toggles, detail. |
| B | `v2-quadrants.html` | **Density first.** A 2×2 dashboard of compact rows — all four shelves on screen, no sideways scroll. | Same row states in the compact shape, save toggles, detail. |
| C | `v3-console.html` | **The set is the point.** A taste panel names the seeds, the build time and why the next print never moves the page; four cover strips sit beside it. | Page-level Surprise, seed list, source labels per strip, search swaps the panel to the query. |
| D | `v4-digest.html` | **Why, not just what.** An editorial page: one lead pick per form with the reason, an also-list, a seed colophon. | Lead pick plus also-rows, pill saves, detail, Surprise. |

All four share `home.js` (shell markup, the four renderers, rows, states,
detail, the prototype bar) and `home.css` (the candidate layout). `proto.css`
is harness chrome and would not ship.

### State demos

Append `?state=` to any variant page, or use the chips in the floating bar.

| `?state=` | Shows |
|---|---|
| `search` | The four answers of one query: two picks, an empty line, a failed source with Retry, a ready row — each title reading `<Form> · N for "cyberpunk"`. |
| `empty` | Every row with no picks: the title and one quiet line stay, the row does not disappear. |
| `print` | A print already in flight, then Surprise: four skeletons until it lands, then the prepared set. |
| `nokey` | Presses Surprise into "Surprise picks need an AI key — open Settings". The set stays. |
| `nosaves` | Presses Surprise into "Save a few things first." The set stays. |
| `fail` | Presses Surprise into a print that fails: "Couldn't make a new set — press Surprise to try again." The set stays. |

The prototype bar also has a `print idle / print in flight` dot. It is harness
only: the spec's background print is silent, and the pages never toast on
launch.

## Data and artwork

`data.js` defines **two prepared sets** (8 movies, 6 albums, 7 books, 8 games
each) and `window.HOME_SEARCH`, the fixed outcome of the `cyberpunk` search.

- **Artwork is real.** Movie posters are the app's committed
  `src/main/resources/movie-page/posters/` files; album covers, book covers and
  game boxart are the sets the earlier Favorites prototypes used. They are
  copied into `assets/` so the folder is self-contained.
- **Everything else is invented.** The seeds, pick reasons (`why`), build times,
  ratings where the source had none, and the search scenario are plausible
  sample copy, not live API data.
- **"Now" is fixed at 2026-12-01 12:00.** `home.js` sets `NOW`, so "built 4 h
  ago" stays reproducible. Change the constant to demo another day.
- **Page memory only.** Saves toggle in the tab and reset on reload; nothing is
  written to `home.json` or SQLite.

## Decisions these pages make visible

- **No hero input.** The header search box is the only input on Home; there is
  no second, larger search field in the page body.
- **No "See all".** Rows are shelves, not links to a grid.
- **A rail never sits still.** In A the shelves drift on their own: neighbours
  run in opposite directions, a 12 s timer reverses all four at once (so
  neighbours stay opposed), the pointer or keyboard pauses the row under it, and
  `prefers-reduced-motion` leaves them still. A row with fewer cards than the
  shelf is wide does not loop at all — repeating two picks across the frame
  reads as a glitch. C's strips stay manual: they are a compact side column, not
  a full-width shelf, and they carry a fixed edge fade.
- **Never four errors.** A failed row keeps its title and offers Retry for that
  row only; the other three still fill.
- **The page never moves on its own.** A landing print changes nothing until
  Surprise is pressed; the seed line and the prototype bar are the only proof it
  ran.
- **The disclosure belongs to the press.** No key, nothing saved and a failed
  print each produce one line under the seed line, never on launch.
- **Home resets.** Clicking Home during a search restores the cached set; a blank
  submit does the same; clicking Home on the cached set does nothing.
- **Detail keeps Home underneath.** Cards open a detail that returns to the same
  scroll, with the seed line and rows intact.

## What is intentionally missing

- No model call, no `home.json`, no print pipeline, no persistence.
- No real form views: the sidebar's Movies / Music / Books / Games only toast
  that they belong to the real app.
- No IPC, no `window.krema`. Every command in the spec's table is simulated in
  the page.
- No image proxy, so a broken URL falls back to the placeholder icon.

## Shipping note

These pages lay the search bar out in flow (input, AI, Surprise, Search as flex
siblings). The shipped `base.css` and theme sheets position the AI toggle and
Search button absolutely inside `.search-bar`, so adding Surprise needs the same
change in `base.css` plus **every** `theme-*.css`, and `npm run check:themes`
must pass. Treat that as its own commit, not a side effect of the Home slice.

## Open questions for review

1. **Rails or quadrants?** Full posters and sideways scroll (A), or all four
   shelves above the fold at poster-cost (B)?
2. **Does Home need page-level provenance** — seeds, build time, a Surprise CTA —
   or is the header button plus one seed line enough (A/B vs C/D)?
3. **Should pick reasons appear on Home** at all, or only in the detail view?
4. **Does the header survive four controls** (input, AI, Surprise, Search) at
   900 px, the width where the sidebar collapses?
5. **Is the seed line held back during a search?** These pages hide it, because
   the rows on screen are no longer that set.

## File map

```
docs/prototypes/home/
├── index.html          gallery, feature matrix, state links
├── home.css            the candidate Home layout (role tokens only)
├── home.js             shell + four renderers + states + prototype bar
├── proto.css           harness chrome: floating bar, chips, toast, gallery
├── data.js             two prepared sets + the fixed search scenario
├── v1-rails.html       A · four rails
├── v2-quadrants.html   B · quadrants
├── v3-console.html     C · seed console
├── v4-digest.html      D · digest
├── serve.cjs           zero-dependency static server rooted at the repo
├── package.json        `npm start` → node serve.cjs
└── assets/             movie / music / book / game artwork
```

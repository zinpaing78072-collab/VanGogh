# Home — the four-shelf front door

Status: draft for approval
Written: 2026-12-01
Slice: one branch (`feat/home-screen`), likely split into two PRs at the shelf line
Related: `docs/features.md`, `docs/my-lists.md`, `docs/collections.md`,
`docs/preview-harness.md`, `docs/llm-engine.md`, `AGENTS.md`

## Intent

VanGogh's pitch is "one query, four shelves", but the app opens on Movies only,
and the Home item in the sidebar is `inert` (`Sidebar.tsx:184`). This slice makes
Home the first screen: a personalised, four-row landing page that is instant on
launch and turns one query into four shelves at once.

The reason it needs to be a *generated* set rather than trending or saved rows:
the course demo's headline is that the app thinks. The launch screen should show
the result of that thinking without making anyone watch it think.

## Goals

- Home is the app's launch screen, and shows four rows (Movies, Music, Books,
  Games) built from a cached AI recommendation set.
- The header search box is the app's only search input. On Home it searches all
  four forms at once, normal or AI.
- A random ("Surprise") button in the search bar spends a fresh set on the next
  reveal, seeded by random saved items.
- Every row is independent: its own skeleton, error, retry and empty line.
- Cards open in place and return to Home; saving works from Home.
- The launch read, the reveal and the background print never block or move the
  page.

## Non-goals

- The setting that turns the launch print off. Later slice; the stored set must
  leave room for a flag.
- Favorites-only weighting, seed counts other than three, or a taste editor.
- A "See all" link on any Home row.
- Any My Searches UI, even though the set is search-shaped.
- Changing what the four form tabs show or remember.
- Accounts/auth (`2026-11-29-account-auth-design.md` is a separate track).

## Anti-goals

- An AI call that first paint waits on.
- The page changing under the user because a print landed.
- Two search inputs on one screen.
- Home defaulting to trending.
- Four identical error messages for one failure.
- A Home row whose absence looks like a bug.

## Approaches considered

| # | Launch rows come from | Cost | Why not |
|---|---|---|---|
| 1 | Latest saved items, four rows | Cheap, local, no key | Not recommendations; the page is a second My Lists |
| 2 | Live derivation from saves at launch (same creator/artist/author) | Four source searches, keyless | Slow first paint, thin picks, and it is not "the app thinks" |
| 3 | A fixed hand-picked set | Cheapest | Identical for everyone; personalisation only after a roll |
| 4 | **A cached AI set, refreshed by a background print** | One controller + cache file + content | **Chosen** — instant, personal, keyless on open, and explainable |

The hybrid (2 immediately, 4 replacing it when a print lands) was dropped: two
sources of truth for the same four rows, and the swap would break the "never
change under the user" rule.

## Decisions

Settled in the interview, 2026-12-01. One line each, because these are what a
later reader would otherwise "fix".

| # | Decision |
|---|---|
| 1 | Home is the launch screen. |
| 2 | No hero input: the header box is the only input. On Home it searches all four forms. |
| 3 | The four form tabs keep their own sessions; a Home search touches none of them. |
| 4 | A Home card opens its detail in place; Back/Escape returns to Home at the same scroll. |
| 5 | AI on Home means four parallel `recommend` calls, one per form. |
| 6 | Every row owns its own loading, error, retry and empty state. |
| 7 | Home cards carry the same save controls as the grid, and the same rows. |
| 8 | Home remembers its query, rows, artwork and scroll for the session. |
| 9 | Sidebar order becomes Home, Movies, Music, Books, Games; Home rows use the same order. |
| 10 | The launch set is a cached AI set. A first set ships with the sample data. |
| 11 | The set is rebuilt by a silent background print on every launch (a setting will turn it off later). |
| 12 | The print never changes the page; a new set is revealed only on the next launch or a Surprise click. |
| 13 | Surprise draws three random items from **all** saved rows (not just favorites) and mixes them into one taste profile for all four rows. |
| 14 | Surprise works from any view: it switches to Home, shows the prepared set, and starts the next print. |
| 15 | A press while a print is in flight shows the four row skeletons until it lands. |
| 16 | When the next set cannot be made — no key, nothing saved, or a failed print — the set on screen stays and one line says why. Never four errors, never an empty page, never a nag on launch. |
| 17 | The set names its seeds under the page title ("Inspired by Inception, Mitski and Piranesi"). |
| 18 | The AI toggle only affects the next submit; it never re-runs the cached set. |
| 19 | A tab click on the tab you are already sitting on resets it to trending. Home the same, to the cached set. |
| 20 | Leaving Home mid-load does not cancel its four loads. |
| 21 | No "See all" on any row. |
| 22 | A row with no picks keeps its title and a line, rather than disappearing. |
| 23 | Page title is a small "Home"; no greeting. |

## Screen behaviour

### Launch

1. If `~/.van-gogh/home.json` exists, Home paints its four rows and seed line from
   it. Otherwise the shipped `home/sample-set.json` is shown; the file is written
   on the first successful print, not on read.
2. After first paint, if a key is saved and the library has at least one saved
   row, the background print starts. It never toasts, never swaps a row, and
   saves all-or-nothing.
3. With no key or an empty library, no print runs. The page still shows its set
   and says nothing about it on launch; the disclosure belongs to the Surprise
   press, not to first paint.

### A Home search

- Submitting the header box (`Search` or Enter) fires four loads with the same
  `kind` (`ai ? "recommend" : "search"`) and the same query, one per form.
- The page title stays "Home"; each row header becomes `"<Form> · N for
  "<query>""`.
- Rows clear to skeletons immediately, per row; a row that finishes early fills
  while the others wait.
- An empty reply: title stays, one line (`No films for "cyberpunk"`). An error:
  title stays, the error line and a Retry for that row only. A superseded reply
  is not an error: the row keeps what it had and offers Retry.
- Blank submit on Home is the way back to the cached set, the same as the Home
  button. It fires nothing.

### The Surprise button

- Lives in the search bar, next to Search; always visible.
- Pressing it from any view switches to Home, then:
  - If a prepared set exists and no print is running: show it immediately, then
    start the next print.
  - If a print is in flight: show the four skeletons until it lands, show it,
    then start the next print.
- The AI toggle is untouched, and the seed line plus row titles are what say
  this was an AI run.
- No key, nothing saved, or a print that fails: the set on screen stays and one
  line under the seed line says why — "Surprise picks need an AI key — open
  Settings", "Save a few things first", "Couldn't make a new set — press
  Surprise to try again". The four rows never turn into errors, and pressing
  the button again is the retry.

### Navigation

- Clicking Home: from a detail opened on Home, close the detail (one level up);
  from a search on Home, restore the cached set; from another view, open Home.
  On Home already showing the cached set, nothing happens.
- Clicking the form you are on: on its grid, reload trending (this is new
  behaviour; today `switchDomain` returns early); from its detail, go back to
  its grid as it was; from an overlay, restore its session.
- Clicking a form from Home leaves Home and restores that form's own session.
- Back/Escape from a Home detail returns to Home, keeping the current search or
  set and the scroll. `detailReturn` grows `"home"`.

### Detail ownership

A Home detail is its own slot, not `sessions[form].detail`. Decision 3 requires
the form tabs to keep their sessions, and `openDetail` writes that slot, so
reusing it would clobber whatever the tab had open. Home's detail lives beside
its rows; `useDetail` is told whose detail it is serving; opening a Home card
leaves the tabs untouched. Coming back to Home reopens the Home detail, the same
way a tab reopens its own.

## The set, the pool and the print

**Pool.** `library.items` — every saved row, all four forms. Up to three seeds,
drawn at random, preferring distinct forms. The precondition is at least one
saved row: one or two saves mean a shorter seed line, not a blocked page. Cards
already in My Lists are not excluded from AI results — the model may legitimately
pick them, and the resolver decides what comes back.

**Profile text.** Composed on the page from the seeds: their titles, creators and
forms, as one free-text sentence handed to the existing four `recommend`
commands. No new prompt path in Java.

**Print.** After first paint on launch:
1. Read `hasApiKey` (Settings' existing reply) and the library.
2. Draw seeds, compose the profile.
3. Fire the four `recommend` requests in parallel, drain each, resolve cards as
   usual.
4. If all four rows came back (empty rows allowed, failures not), write the set
   atomically with `builtAt` and the seeds. Any failure or supersede → write
   nothing; the old set stays; the next launch tries again.

**File.** `~/.van-gogh/home.json`, atomic (same pattern as `llm.conf` and
`theme.conf`), versioned, one row array per form, each item the source's own card
shape plus its artwork URL. Fetched artwork is kept beside it in
`~/.van-gogh/home-art.json`, keyed `form:id`, as the same data URI the `homeArt`
stream emits; the set file itself stores URLs only. `loadHomeSet` returns the
cached images with the set, so a launch paints complete rails with no network,
and `refreshHomeArt` only fetches cards with no entry. The cache is pruned to
the new rows when a set is written, so it never holds a picture the current set
cannot show.

**Sample set.** `src/main/resources/home/sample-set.json`, four rows of real
cards, seeds named after the library seed rows. The library seed grows so every
form has enough saved rows to draw from (~10 per form instead of 18 total).

## IPC

| Command | Args | Reply |
|---|---|---|
| `loadHomeSet` | none | `{ set, art }` for the stored set (or the sample), or `null` |
| `refreshHomeArt` | none | arms the artwork queue for the loaded set (the library's `refreshLibraryArt` pair); −1 when every card is cached |
| `pollHomeArt` | none | pending count, emitting `homeArt` `{ id: "form:id", dataUri }` |
| `saveHomeSet` | `{ builtAt, seeds, rows }` | `{ status, error, art }`, `art` being the pruned cache the new set can still show |

`loadHomeSet` is a pure read; it does not side-effect an artwork queue. The page
arms art explicitly after painting the rows, and the cached entries it already
holds never stream again.

The print and the four-form search use the existing per-form `request*` commands;
no new content command is added. Commands are synchronous on the UI thread, as
`AGENTS.md` requires: load/save only touch a file, artwork drains on the IO pool
through `LatestResult`.

## Constraints and known conflicts

- **One generation per form controller.** A Home row load and a tab load for the
  same form cannot run at once: the newer wins and the older is `superseded`.
  Home must treat `superseded` as "keep the row, offer Retry", and the print must
  treat it as a failed round (no write).
- **`loadContent` is not reusable as-is.** It bumps page-wide `requestSeq`/
  `posterSeq`, calls `startBrowse` (which sets `activeDomain` and `view:
  "browse"`) and scrolls to top. Home needs its own actions and counters; four
  rows must not cancel each other, and leaving Home must not cancel them.
- **`setBrowseArtwork` drops art for any form that is not active.** Home rows
  need their own sink, keyed `form:id`, or the guard widened by owner.
- **The header mirrors `sessions[domain].browse.query`.** On Home it must mirror
  Home's query instead, and the uncontrolled-input trick must be kept for the
  harness.
- **One poster drain per form.** `drainPosters` guards on one module-level
  `posterSeq`, so four Home rows polling four forms would cancel each other, and
  a Home search would cancel a tab's stream for another form. Home needs per-row
  counters.
- **No form bootstrap on launch.** `useContent(domain)` fires the default form's
  trending on mount; with Home as the launch view that request would collide
  with the print's first form. The first form load happens when a tab is opened.
- **Foreground wins.** The print loses any form to a tab or Home-row load that
  starts after it. It writes nothing and is not retried until the next launch.
- **Networks are independent.** TMDB's proxy, Genius, Open Library and TheGamesDB
  fail separately; the page's per-row states exist for that reason.
- **Ships as a page.** Frontend changes require `npm run build`, the rebuilt
  `src/main/resources/movie-page/` in the same commit, `check:dist` and
  `check:themes` green, and `preview/check.js` extended.
- **Theme rule.** Home styling uses role tokens only; no new theme file, no width
  media query in a theme, no card-sized `filter`/`box-shadow` tween.
- **Rail rule.** Rows use `.rail-card` / `.rail-card-art` from `base.css`, so a
  WebKit button does not collapse an aspect-ratio poster.

## Left to the builder

- The home slice's shape in `app/store.ts` and its actions; whether rows share
  one status or carry one each.
- Whether `loadHomeSet` copies the sample into `~/.van-gogh/` on first read or
  reads the resource in place (recommendation: read in place; write only a print).
- Exact command payload types in `bridge/types.ts` and the mock's mirror.
- The profile sentence wording (the seed count and distinct-form preference are
  settled above).
- Copy for the empty/error/no-key/no-saves lines.
- The expanded seed rows and the sample set's contents.
- Whether the slice splits at "read + rows" and "search + surprise", or ships
  whole.

## Tests

- Preview harness: launch paints four rows and the seed line without a search;
  the header searches all four and the tabs' sessions are untouched; per-row
  empty/error/retry through a scenario; Surprise switches from a form view and
  shows the prepared set; skeletons while a print is in flight; the no-key,
  no-saves and failed-print lines; a Home detail round-trip and saved scroll;
  Home/tab reset clicks; sidebar order and active states.
- JUnit: the home set store (round-trip, atomic write, version guard, missing
  file, corrupt file → sample), and the art drain's shape.
- Do not weaken the existing gate: adding Home tests must not turn `settle()`
  into a timer.

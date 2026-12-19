---
title: "My Searches — frozen result sets"
date: 2026-12-09
project: "[[VanGogh]]"
tags: [my-searches, storage, navigation, ipc]
status: current
---

# My Searches — frozen result sets

My Searches keeps the result set a query produced, exactly as it appeared:
cards and artwork together, so opening one paints with no network call. It is a
Library destination of its own, listed directly under My Collections in the sidebar.
The screen comes from `docs/prototypes/my-searches/`, rebuilt as real page state
and one local JSON file.

Saving is explicit. A result set is kept only when the user presses **Save this
search** on an actual query's results; nothing is recorded in the background.
Trending and other query-less views have no Save button.

## Shape

- `searches/SavedSearch.java` is plain data: id, name, query, scope, kind,
  savedAt, `shelves` (the page's own card JSON, one array per form) and `art`
  (data URIs keyed `form:sourceId`).
- `searches/SavedSearchStore.java` owns `~/.van-gogh/searches.json`. Every write
  is the whole list, all-or-nothing, through a temp file and an atomic move. A
  missing, corrupt or older file reads as "no saved searches": none of it is
  launch state, so there is nothing to fall back to.
- `controller/SavedSearchController.java` exposes the two commands. Both are
  synchronous local file calls, so neither needs a generation or a drain.

## Scope

`scope` records where the query ran, and it decides which shelves the entry
claims:

| Scope | Shelves kept |
|---|---|
| `home` | all four (`movie`, `music`, `book`, `game`) |
| a form (`movie`, `music`, `book`, `game`) | that form's shelf only |

An empty array is a real answer ("this query found nothing here") and is
accepted, so a saved set never invents a shelf the query did not produce.
`SavedSearch.usable()` enforces the rule: a Home entry with a missing row, or a
tab entry without its own row, is refused before any I/O.

`kind` keeps `trending` / `search` / `recommend`, so **Update results** can
re-run the same query the same way. A blank query means trending.

## Page

- `components/searches/MySearchesView.tsx` — the list. One row per saved set:
  name, query, scope and per-shelf card counts, the first four saved posters, the
  day it was saved and an Open affordance. The app header carries its search box
  (no AI or Surprise) like My Saved, and there is no "new search" button: the
  only way in is a Save action on a page that has results. Pressing Search/Enter
  filters the rows by saved search name only (case-insensitive substring); typing
  alone does not filter, an empty search clears it, no matches reads
  `No saved searches match.`, and leaving/reopening resets the filter and box.
  The heading count stays the total saved count; the sidebar has no badge.
- `components/searches/SavedSearchView.tsx` — one saved set, painted from the
  entry's own shelves and `art` map. The header shows only the saved name, the
  saved date and **Update results**; each shelf is titled with just its form
  label (`Movies`, `Music`, …). Cards are the shared poster/cover/Book cards in
  rail form, so a poster keeps its 2:3 frame; a card still opens the real
  per-form detail page, which fetches live. **Update results** asks in a dialog
  before re-running.
- `components/searches/SaveSearchButton.tsx` — **Save this search**. Home mounts
  it only while `home.mode === "search"` (a real query or AI recommend query, not
  the cached default set); a form tab mounts it only when a query is active
  (`browse.kind !== "trending"` and a non-blank query). A zero-result search
  keeps the button mounted but disabled. It reads only readiness and a card
  count, then freezes the snapshot on the click, so the dialog saves exactly
  what the user saw. The name field starts from the query (`Trending now` when
  the query is blank).
- `lib/savedSearch.ts` — pure helpers: the forms a scope covers, shelf card
  counts, the `form:id` artwork key, the calendar-day saved label and
  `snapshotOf`, which builds a snapshot from the store without touching the
  bridge.
- `hooks/useSavedSearches.ts` — one list read per page load, the save/replace
  write, and the only network path: `rerunSavedSearch` asks each form in scope
  for a fresh generation, drains it, captures the posters those generations
  stream through `captureSavedSearchArt` (called from `useArtwork`), merges the
  new cards to the front of each shelf, and writes the same id back. A newer
  update supersedes an older one, and a failed form leaves the saved set
  untouched rather than inventing an empty shelf.

## Saving, duplicates, updating

- A save freezes the current result set. The button only appears on real search
  results (never on trending/default pages) and is disabled until every shelf in
  scope has answered and at least one card exists.
- Names are unique, compared trimmed and case-insensitively. A save whose name
  is already taken answers `duplicate` and **writes nothing**; the dialog then
  offers Replace (resend with `replace: true`) or Rename. Replace is a full
  overwrite from the current page: its shelves and artwork replace the old
  entry's. It keeps the entry's `id` and `savedAt`.
- **Update results** is separate from Replace. It re-runs the saved entry's own
  query and scope, then **merges**: cards the entry does not already hold
  (`form:id`) go to the front of each shelf with their fresh artwork, every
  saved card stays after them in its existing order, nothing is removed and
  there is no cap. A saved card and its artwork are never changed, even if the
  same item comes back from the fresh run with new metadata or a new poster;
  a fresh capture is used only for genuinely new cards. The entry's `id` and
  `savedAt` do not change. The dialog says
  `Any cards that come back new are added to the front of each shelf; its N
  saved cards are kept.` and the primary button reads `Update results`; on
  success the notice reads `Added N new cards.` (singular `card`) or
  `No new cards this time.`
- A successful save shows a small toast with an **Open** action instead of
  navigating away from the results.

## Navigation

- `ViewKind` gained `"searches"` and `"searchset"`; `searches.openId` names the
  open entry and `searchesScroll` / `searchSetScroll` keep both pages' scroll.
- `detailReturn` gained `"searchset"`, so Back/Escape from a card's detail
  returns to the saved set at its scroll rather than the browse grid.
- Escape is staged on the set page: the update dialog takes the key first, then
  the page. The App therefore does not register Escape for `"searchset"`.

## IPC

| Command | Args | Reply |
|---|---|---|
| `loadSavedSearches` | `{}` | `{ status, error, entries }` |
| `saveSavedSearch` | `Draft` | `{ status, error, entries }`, or `status: "duplicate"` |

`Draft` is `{ id, name, query, scope, kind, shelves, art, replace }`. Every reply
carries the whole list, the way `LibraryReply` does, so one write repaints the
list.

## Artwork

Art is stored inline per entry (`form:sourceId` → data URI) and sanitized on
read and write: a `form:` key and a `data:image/…` URI under 1 MB. Opening a set
therefore fetches nothing. A poster that was never fetched is simply absent and
the card keeps its placeholder.

## Tests

`SavedSearchStoreTest` (round-trip, version guard, atomic refusal of an unusable
entry, art sanitization, duplicate ids), `SavedSearchControllerTest` (save,
duplicate, replace keeps id/day, update, blank name, missing shelves), and
`node preview/check.js` — the "my searches" case: Save hidden on trending and
shown on search results (Home and form tabs), sidebar order with no count badge,
saved-name filtering from the header (submit/Enter only, empty clears, no-match
message, reset on reopen), list rows and thumbnails, a frozen set painted with
only its name/date/shelves, rail shape invariants, detail round-trip, duplicate
→ Replace (full overwrite), a second save, and Update merging new cards to the
front while keeping saved cards and frozen artwork.

The preview mock implements both commands over `fixtures.savedSearches` and
exposes `searchesLoads`, `searchesSaves`, `searchesReplaces`,
`searchesDuplicates` and `savedSearches` through `window.__preview.stats()`.
Unlike the Java store it accepts the preview's relative poster paths as well as
data URIs.

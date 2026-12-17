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
search**; nothing is recorded in the background.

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
  only way in is a Save action on a page that has results.
- `components/searches/SavedSearchView.tsx` — one saved set, painted from the
  entry's own shelves and `art` map. Cards are the shared poster/cover/Book
  cards in rail form, so a poster keeps its 2:3 frame; a card still opens the
  real per-form detail page, which fetches live. **Update results** asks in a
  dialog before re-running.
- `components/searches/SaveSearchButton.tsx` — **Save this search**, mounted on
  Home's header row and on a form's grid header. It reads only readiness and a
  card count, then freezes the snapshot on the click, so the dialog saves exactly
  what the user saw. The name field starts from the query (`Trending now` when
  the query is blank).
- `lib/savedSearch.ts` — pure helpers: the forms a scope covers, shelf card
  counts, the `form:id` artwork key, the calendar-day saved label and
  `snapshotOf`, which builds a snapshot from the store without touching the
  bridge.
- `hooks/useSavedSearches.ts` — one list read per page load, the save/replace
  write, and the only network path: `rerunSavedSearch` asks each form in scope
  for a fresh generation, drains it, captures the posters those generations
  stream through `captureSavedSearchArt` (called from `useArtwork`), then writes
  the same id back. A newer update supersedes an older one, and a failed form
  leaves the saved set untouched rather than inventing an empty shelf.

## Saving, duplicates, updating

- A save freezes the current result set. The button is disabled until every shelf
  in scope has answered and at least one card exists.
- Names are unique, compared trimmed and case-insensitively. A save whose name
  is already taken answers `duplicate` and **writes nothing**; the dialog then
  offers Replace (resend with `replace: true`) or Rename.
- Replacing keeps the entry's `id` and `savedAt`; only the shelves and artwork
  move. **Update results** is the same write with the same id: the entry stays
  where it is in the list and the saved day does not change.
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
list and the sidebar count.

## Artwork

Art is stored inline per entry (`form:sourceId` → data URI) and sanitized on
read and write: a `form:` key and a `data:image/…` URI under 1 MB. Opening a set
therefore fetches nothing. A poster that was never fetched is simply absent and
the card keeps its placeholder.

## Tests

`SavedSearchStoreTest` (round-trip, version guard, atomic refusal of an unusable
entry, art sanitization, duplicate ids), `SavedSearchControllerTest` (save,
duplicate, replace keeps id/day, update, blank name, missing shelves), and
`node preview/check.js` — the "my searches" case: sidebar order and count, list
rows and thumbnails, a frozen set painting with no request, rail shape
invariants, detail round-trip, duplicate → Replace, a second save, and Update
re-running and refreezing in place.

The preview mock implements both commands over `fixtures.savedSearches` and
exposes `searchesLoads`, `searchesSaves`, `searchesReplaces`,
`searchesDuplicates` and `savedSearches` through `window.__preview.stats()`.
Unlike the Java store it accepts the preview's relative poster paths as well as
data URIs.

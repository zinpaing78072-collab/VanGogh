---
title: "My Lists — the queue, its IPC, and its storage mapping"
date: 2026-11-29
project: "[[VanGogh]]"
tags: [my-lists, storage, sqlite, favorites, queue]
status: current
---

# My Lists — the queue, its IPC, and its storage mapping

My Lists is the first slice that writes to the shared SQLite database
(`vangogh.storage`). The page shows one queue across the four content forms;
this note records the parts a future slice would otherwise have to rediscover.

## Shape

- `LibraryController` (`vangogh.controller`) is the IPC surface. Reads and
  writes are synchronous on the UI thread (the Krema/Windows constraint); only
  artwork is asynchronous and drains through `pollLibraryArt`.
- `LibraryService` (`vangogh.library`) is the adapter between the page's flat
  `LibraryItem` and the storage tables.
- `LibraryItem` is the page contract: `id`, `form`, `title`, `creator`, `year`,
  `meta`, `rating`, `artUrl`, `overview`, `watchlist`, `favorite`, `status`,
  `progress`, `note`, `savedAt`. The page keys rows by `form:id`.

Commands: `loadLibrary`, `saveLibraryItem(item)`, `removeLibraryItem(key)`,
`refreshLibraryArt`, `pollLibraryArt`; the `libraryArt` event carries
`{id, dataUri}` with `id = form:sourceId`.

## Storage mapping

| Page | Storage |
|---|---|
| `form:id` | `item.source` = `<provider>:<id>` (`tmdb`, `genius`, `openlibrary`, `thegamesdb`) |
| `title` | `item.title` |
| `creator`, `year`, `meta`, `rating`, `overview`, `artUrl` | `item.metadata` JSON (`poster_url` holds `artUrl`) |
| list membership | the `saved` row itself |
| `favorite` | `saved.favorite` + `saved.favorited_at` (the schema's CHECK moves them together) |
| `status`, `progress`, `note` | `saved.status` (`want`/`progress`/`done`), `saved.progress`, `saved.note` |
| `savedAt` | `saved.saved_at` |

Notes:

- **`watchlist` is always true for a stored row.** The schema has no separate
  watchlist flag: a `saved` row *is* the My Lists membership, and Favorites is
  a flag on it. So turning the bookmark off removes the row (even when it is
  favorited), while clearing the star keeps the row. `Favorites` in the sidebar
  is the same queue with the favorites filter on.
- `saved_at` and `fetched_at` are **epoch seconds**, not millis: jOOQ maps
  SQLite `INTEGER` to Java `int`, and epoch millis do not fit.
- An existing row keeps its `saved_at` (`saveOrGet` is `ON CONFLICT DO
  NOTHING`), so a status or favorite toggle never reorders the queue.
- Poster bytes (`item.poster`) and detail JSON (`item.extra`) have their own
  writers; the queue only needs the metadata card. The artwork stream still
  fetches through `LibraryArtFetcher` and does not write BLOBs yet.

## Sample data

`src/main/resources/library/seed.json` ships 18 real rows (six movies, five
songs, four books, three games) with real source ids and artwork URLs. The
service seeds them only when the queue is empty, so a first run has content and
a second run never resurrects a row the user removed. The preview harness
(`preview/fixtures.js`) carries a smaller seven-row fixture of the same shape.

## Page

- `components/library/MyListsView.tsx` — the v5 queue: status dropdown
  (All saved / Want to / In progress / Finished), form chips, Favorites-only
  toggle, two horizontal cards per row on wide screens (one below 1180px).
- Artwork keeps its natural shape: 2:3 for films, books and games, 1:1 for
  albums.
- Actions per row: favorite, advance (want → progress → done → want) and
  remove. Clicking the row opens that form's detail view; `detailReturn` makes
  Back/Escape return to the queue.
- The "already on this form" no-op applies only to Browse and Detail: the form
  button for the form *under* My Lists still leaves the queue on the first
  click (`switchDomain` / `activateDomain` exclude `view === "lists"`), and
  leaving the queue does not overwrite the covered form's saved scroll.
- Detail pages share `useSavedItem` (`hooks/useLibrary.ts`), so their
  bookmark/star buttons read and write the same rows the queue paints.
- The browse grid's cards carry the same two controls in their top-right
  corner (`components/cards/CardSaveActions.tsx`): the bookmark adds/removes
  the row, the star flags Favorite, and both stop the click so the card's
  detail does not open underneath. Their drafts come from the card record
  (`movieCardDraft` / `gameCardDraft` / `songCardDraft` / `bookCardDraft` in
  `lib/library.ts`), so a grid save carries only what the card knows — no
  director, developer or album is invented. Starring an unsaved card also puts
  it in the queue, because a `saved` row is the membership.
- A write paints its row before the IPC round-trip (`upsertLibraryItem` /
  `dropLibraryItem`, then the reply replaces the list). The bridge call is not
  instant, so waiting for it made a click look dead and let an older reply land
  after a newer one; `writeSeq` in `hooks/useLibrary.ts` keeps the newest write
  the only one allowed to apply its reply.
- `styles/library.css` uses role tokens only — a theme decorates it, never
  reflows it.

## Tests

`LibraryServiceTest` (round-trip, ordering, toggle keeps `savedAt`, seed-once)
and `LibraryControllerTest` (reply shapes, artwork drain, skipped artwork).
`node preview/check.js` drives the whole page: filters, counts, actions,
detail round-trip and the artwork slots.

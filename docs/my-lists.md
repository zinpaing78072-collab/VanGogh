---
title: "My Saved — the queue, its IPC, and its storage mapping"
date: 2026-11-30
project: "[[VanGogh]]"
tags: [my-lists, storage, sqlite, favorites, queue]
status: current
---

# My Saved — the queue, its IPC, and its storage mapping

My Saved is the first slice that writes to the shared SQLite database
(`vangogh.storage`). The page shows one queue across the four content forms; this
note records the parts a future slice would otherwise have to rediscover.

## Shape

- `LibraryController` (`vangogh.controller`) is the IPC surface: reads and writes
  are synchronous on the UI thread (the Krema/Windows constraint); only artwork is
  asynchronous, draining through `pollLibraryArt`.
- `LibraryService` (`vangogh.library`) maps the page's flat `LibraryItem` onto the
  storage tables. The page keys rows by `form:id`; the `libraryArt` event carries
  `{id, dataUri}` with `id = form:sourceId`.
- Commands: `loadLibrary`, `saveLibraryItem(item)`, `removeLibraryItem(key)`,
  `refreshLibraryArt`, `pollLibraryArt`. The exact shapes are in
  `frontend/src/bridge/types.ts`.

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

- **`watchlist` is always true for a stored row.** A `saved` row *is* the My Saved
  membership, and Favorites is a flag on it. Turning the bookmark off removes the
  row (even when favorited); clearing the star keeps the row and its collection
  memberships. My Collections itself is now a separate screen — see
  `docs/collections.md`.
- `saved_at` and `fetched_at` are **epoch seconds**, not millis: jOOQ maps SQLite
  `INTEGER` to Java `int`, and epoch millis do not fit.
- An existing row keeps its `saved_at` (`saveOrGet` is `ON CONFLICT DO NOTHING`),
  so a status or favorite toggle never reorders the queue.
- Poster bytes (`item.poster`) and detail JSON (`item.extra`) have their own
  writers; the queue only needs the metadata card. The artwork stream is now
  read-through: a cached poster is served straight from SQLite, a miss fetches
  and caches the bytes, and Remove clears the poster again. Cached posters are
  capped at 512 KB; the page contract stays the same data URI. Because the cache
  is keyed by `item.source`, a changed artwork URL keeps serving the old image
  until the poster is cleared.

## Sample data

`src/main/resources/library/seed.json` ships real sample rows for every form; 18
of them carry artwork URLs. The service seeds them only when the queue is empty,
so a first run has content and a second never resurrects a removed row.

The 18 art-bearing rows also ship a card poster under
`src/main/resources/library/seed-posters/<provider>-<id>.jpg`; the seeder writes
those bytes into `item.poster`, so the first My Saved open paints them from SQLite
without a network call. A row without a bundled file stays on the artwork stream.
`preview/fixtures.js` carries a smaller seven-row fixture of the same shape.

## Page

- `components/library/MyListsView.tsx` — status dropdown, form chips,
  Favorites only toggle, two horizontal cards per row above 1180px. Artwork keeps
  its natural shape (2:3 films/books/games, 1:1 albums). Per row: favorite,
  advance (want → progress → done → want), remove; the row click opens that form's
  detail, and `detailReturn` brings Back/Escape back to the queue.
- The shared header search box on My Saved filters the local queue by saved-title
  substring (trimmed, case-insensitive) only when submitted with Search or Enter;
  typing alone does nothing. An empty submit clears the filter, a miss shows
  `No saved items match.`, and leaving or reopening My Saved clears both the
  filter and the box. The filter never requests content or reloads the library;
  the state lives in `LibraryState.itemFilter`.
- The "already on this form" no-op applies only to Browse and Detail: the form
  button under My Saved still leaves the queue on the first click, and leaving
  does not overwrite the covered form's saved scroll.
- Detail pages share `useSavedItem` (`hooks/useLibrary.ts`), so their
  Save/Favorite/Collections controls read and write the same rows the queue
  paints. Every form labels the bookmark **+ Save** / **✓ Saved**; the song
  detail's Save is a real My Saved bookmark (its old local-only "Add to
  playlist" is gone). The browse grid's `CardSaveActions.tsx` carries the same
  two save controls; a grid save uses only what the card knows
  (`movieCardDraft` etc.), and starring an unsaved card also queues it, because
  a `saved` row is the membership.
- A write paints its row before the IPC round-trip (`upsertLibraryItem` /
  `dropLibraryItem`, then the reply replaces the list). Waiting for the bridge made
  a click look dead and let an older reply land after a newer one; `writeSeq` in
  `hooks/useLibrary.ts` keeps only the newest write allowed to apply its reply.
- `styles/library.css` uses role tokens only — a theme decorates it, never
  reflows it.

## Tests

`LibraryServiceTest` (round-trip, ordering, toggle keeps `savedAt`, seed-once),
`LibraryControllerTest` (reply shapes, artwork drain), `MyListsView.test.tsx`,
`lib/library.test.ts` (local filters), and `node preview/check.js`
(filters, counts, actions, search, detail round-trip, artwork slots).

---
title: "My Collections — collections over My Saved"
date: 2026-11-30
project: "[[VanGogh]]"
tags: [favorites, collections, storage, sqlite, navigation]
status: current
---

# My Collections — collections over My Saved

My Collections is its own destination, not a filter on My Saved. Saved rows are filed
into named **collections**; one row may hang in several collections. The star is an
independent flag: a shelf holds a save, not a favorite, so an unstarred My Saved row
can be filed too. Only filed rows appear on My Collections: a starred row that
belongs to no shelf stays in My Saved until it is filed. The screen comes from
`docs/prototypes/favorites/v2-constellation.html`, rebuilt as real page state and
real SQLite rows.

## Shape

- `storage/model/Collection.java` is plain data: id, user, name, accent, blurb,
  position, createdAt and the member saved-row ids gathered by the repository.
- `storage/CollectionRepository.java` owns the two tables. Reads join
  `collection_item` once and hand each collection its members in add order;
  `create`/`update` validate the name and the four allowed accents and turn a
  duplicate name into `FetchError.BadInput` so the page can show it inline.
- `LibraryService` exposes `saveCollection(CollectionDraft)`,
  `deleteCollection(id)` and `setCollectionMember(collectionId, key, member)`.
  Every mutating command answers with a `LibrarySnapshot`: the queue plus the
  shelves, because one write changes both.
- `LibraryController` adds those three `@KremaCommand`s. They are synchronous
  local SQLite writes, like the rest of the library surface; artwork still streams
  through `pollLibraryArt`.

## Storage

Two tables join a saved row to the shelves that hold it
(`src/main/resources/db/migration/V1__baseline.sql`):

| Table | Purpose |
|---|---|
| `collection` | one named shelf: `name` (unique per user), `accent`, `blurb`, `position`, `created_at` |
| `collection_item` | membership: `collection_id` + `saved_id`, unique together, cascades from both parents |

- **Nothing changes on `saved` or `item`.** Membership is over a saved row, not
  over the star: un-starring keeps the row in its collections, while removing
  the bookmark (which drops the `saved` row) cascades the memberships away.
  Deleting a collection leaves the `saved` rows alone; members that end up in
  no shelf remain in My Saved and disappear from My Collections until filed
  again.
- `accent` stores a **theme role name** (`pink`, `violet`, `cyan`, `lime`), never
  a hex value. `base.css` declares `--collection-*`; a theme may repaint the four
  names without touching a row.
- Flyway owns the schema: `V1__baseline.sql` is the pre-Flyway tables and
  `V2__account.sql` adds the account columns, `password_reset` and `session`. A
  file written before Flyway has no `flyway_schema_history`: a v4 file is
  baselined at V1 and the rest applies on top, so it is upgraded in place and
  never replaced or renamed. A v1-v3 file is not V1's schema, so it is refused
  with a message naming it rather than upgraded into a broken one.

`src/main/resources/library/collections.json` seeds four shelves (`Neon Noir`,
`Late-Night Reads`, `Focus Loop`, `Long Haul`) with members from the sample
library, only on an empty queue, and only once.

## Page

- `components/library/FavoritesView.tsx` — the lanes screen. `My Collections` in the
  sidebar opens it. Only filed rows appear: a lane shows every member of its
  collection (starred or not), while a starred row that belongs to no shelf
  stays in My Saved. Lanes render in creation order, each with an Edit button,
  and the index carries `All collections` (counted over filed rows) plus the
  `+ New collection` entry. With no collections at all, the screen shows the
  "No collections yet" empty state with `New collection` and `Go to My Saved`,
  whether or not starred rows exist. The shared header search box filters the
  collections by name substring (trimmed, case-insensitive) only on Search or
  Enter; an empty submit clears it, no match shows `No collections match.`, and
  opening a collection or leaving/reopening My Collections clears the filter and
  box. Filtering is local (`LibraryState.collectionFilter`) and never requests
  content. Lanes stay read-only: no per-card filing controls and no drag-and-drop.
- `components/library/CollectionView.tsx` — one shelf's page. Name, colour and
  description save behind one explicit button; a brand-new draft has to be named
  and saved before the membership checklist unlocks. The checklist lists the
  whole queue, not just the starred rows. Each tick writes immediately
  (optimistic, like the star), the checklist searches saved items, and Delete asks
  inline, promising that items stay saved in My Saved.
- Navigation retraces: My Collections → collection page → item detail. Back/Escape
  restores the scroll of the page it returns to. The My Collections sidebar entry stays
  lit on a collection page; switching form still leaves the last page on the first
  click.
- Profile links into the same shelves: its Collections stat opens My Collections,
  and its newest-four tiles open each collection's edit page with
  `collectionReturn = "profile"`. From there Back/Escape returns to Profile at
  Profile's previous scroll and the Back button reads `Profile`; a shelf opened
  through My Collections keeps `My Collections` as its Back label.
- `detailReturn` grew `"favorites"` and `"collection"`; `collectionReturn` is
  where Escape goes from a collection page (`"favorites"` or `"profile"`).
  `openFavorites`, `openCollection`, `closeCollection` and `focusCollection` live
  in `app/actions.ts`; `LibraryItem.savedId` exposes the `saved` row id so
  Profile can match `Collection.memberIds` (add order) to its latest member.
- `styles/library.css` has the two screens (`.fav-*`, `.coll-*`) using role
  tokens only. Cards keep their natural shape: 2:3 posters, square covers, and a
  `display: flex; flex-direction: column; align-items: stretch` card so WebKit
  does not collapse the artwork.

## Card and detail menus

Right-clicking any browse card — or any card on a Home rail (or `⋯` in its
top-right corner) opens a menu at the pointer listing every collection with a
tick, plus **New collection**. The menu is `components/cards/CardMenu.tsx`,
portalled to `<body>` and fixed, so a grid card never clips it. A Home rail
paints its first set plus decorative copies for the loop; the copies keep their
controls out of the tab order (`tabIndex={-1}`) but still take a click or
right-click, so any card the reader can see opens the menu.

- A tick writes immediately through `toggleCardCollection` in
  `hooks/useLibrary.ts`; an existing row only changes shelves.
- An **unsaved** card is saved to My Saved first (`favorite: false`), then
  filed, so a card can join a shelf without being starred.
- **New collection** saves the shelf through `createCollectionWith`, which
  folds the accent by shelf count and files the card into the id the reply
  added. A refused duplicate name stays inline in the menu.
- `⋯` is the keyboard/discoverable path (Shift+F10 opens the same menu at the
  card); Escape or an outside pointerdown closes it. The card never opens its
  detail from a right-click.
- Every detail page carries the same menu behind a **Collections** action after
  Favorite (`components/detail/CollectionMenuButton.tsx`). It is lit while the
  item sits in a shelf and never hidden; an unsaved item is saved on the first
  tick, so the action also files a plain save. Detail pages have no right-click
  entry.

## IPC

| Command | Args | Reply |
|---|---|---|
| `saveCollection` | `{ id, name, accent, blurb }` — blank `id` creates | whole page |
| `deleteCollection` | `{ id }` | whole page |
| `setCollectionMember` | `{ collectionId, key, member }` | whole page |

`LibraryReply` gained `collections`; `LibraryItem` gained `collectionIds`, which
is how the page knows an item's shelves without walking the join itself, plus
`savedId`, the `saved` row id `Collection.memberIds` refers to.

## Tests

`CollectionRepositoryTest` (many-to-many, duplicate names, cascades, user scope),
`LibraryServiceTest` (filing a starred or unstarred save, un-star keeps
memberships, seed-once, delete keeps items), `DatabaseTest` (bootstrap and seed,
pragmas, pre-Flyway file baselined at V1), `FavoritesView.test.tsx` (no Unfiled
lane or index chip, starred rows hidden until filed, empty state with no
collections), and `node preview/check.js` (lanes, index jump, rename/recolour,
duplicate inline, draft lock, delete confirmation, filing an unstarred save,
unfiling hides a starred row from the lanes while keeping it saved, the
right-click card menu on the grid and on a Home rail, the detail Collections
action in all four forms, both detail round-trips).

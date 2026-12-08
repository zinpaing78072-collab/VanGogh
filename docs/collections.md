---
title: "Favorites — collections over the starred queue"
date: 2026-11-30
project: "[[VanGogh]]"
tags: [favorites, collections, storage, sqlite, navigation]
status: current
---

# Favorites — collections over the starred queue

Favorites is its own destination, not a filter on My Lists. The starred rows are
filed into named **collections**; one favorite may hang in several collections,
and **Unfiled** means "in none of them". The screen comes from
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

Two tables join a favorite to the shelves that hold it
(`src/main/resources/db/migration/V1__baseline.sql`):

| Table | Purpose |
|---|---|
| `collection` | one named shelf: `name` (unique per user), `accent`, `blurb`, `position`, `created_at` |
| `collection_item` | membership: `collection_id` + `saved_id`, unique together, cascades from both parents |

- **Nothing changes on `saved` or `item`.** A collection files favorites; the star
  is still the door. Un-starring a favorite clears all of its memberships in the
  same save path, and deleting a collection leaves the `saved` rows alone.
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

- `components/library/FavoritesView.tsx` — the lanes screen. `Favorites` in the
  sidebar opens it. The title counts distinct favorites; lanes render in creation
  order with Unfiled last; each collection lane has an Edit button and the index
  carries the `+ New collection` entry. Lanes stay read-only: no per-card filing
  controls, no drag-and-drop, no filters or search there.
- `components/library/CollectionView.tsx` — one shelf's page. Name, colour and
  description save behind one explicit button; a brand-new draft has to be named
  and saved before the membership checklist unlocks. Each tick writes
  immediately (optimistic, like the star), the checklist searches the favorites,
  and Delete asks inline, promising that items stay in My Lists and return to
  Unfiled.
- Navigation retraces: Favorites → collection page → item detail. Back/Escape
  restores the scroll of the page it returns to. The Favorites sidebar entry stays
  lit on a collection page; switching form still leaves the last page on the first
  click.
- `detailReturn` grew `"favorites"` and `"collection"`; `collectionReturn` is
  where Escape goes from a collection page (Favorites). `openFavorites`,
  `openCollection`, `closeCollection` and `focusCollection` live in
  `app/actions.ts`.
- `styles/library.css` has the two screens (`.fav-*`, `.coll-*`) using role
  tokens only. Cards keep their natural shape: 2:3 posters, square covers, and a
  `display: flex; flex-direction: column; align-items: stretch` card so WebKit
  does not collapse the artwork.

## IPC

| Command | Args | Reply |
|---|---|---|
| `saveCollection` | `{ id, name, accent, blurb }` — blank `id` creates | whole page |
| `deleteCollection` | `{ id }` | whole page |
| `setCollectionMember` | `{ collectionId, key, member }` | whole page |

`LibraryReply` gained `collections`; `LibraryItem` gained `collectionIds`, which
is how the page knows an item's shelves without walking the join itself.

## Tests

`CollectionRepositoryTest` (many-to-many, duplicate names, cascades, user scope),
`LibraryServiceTest` (filing, un-star clears memberships, seed-once, delete keeps
items), `DatabaseTest` (bootstrap and seed, pragmas, pre-Flyway file baselined at
V1), and
`node preview/check.js` (lanes, index jump, rename/recolour, duplicate inline,
draft lock, delete confirmation, both detail round-trips).

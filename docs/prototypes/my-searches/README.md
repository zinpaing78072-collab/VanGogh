# My Searches — prototype

A standalone review artifact for **saving a search's result set** so it can be
opened later without fetching anything. It is the design agreed in the grilling
round, made clickable before any `frontend/` or `src/main/java/` code changes.

- **No backend, no IPC, no build step.** Plain `<script>` tags, one stylesheet,
  sample data in `data.js`.
- **One feature slice.** Nothing here imports or changes the real app.
- **Same shell as the app.** 240px collapsible rail (collapses at 900px), sticky
  search header, horizontal rails, role tokens from Liquid Neon.

Open [`index.html`](index.html).

## Run it

```sh
# from the repo root
python -m http.server 8642
# then open http://127.0.0.1:8642/docs/prototypes/my-searches/index.html
```

`file://` also works — there is no `fetch`, so no CORS setup is needed.

## Decisions this prototype implements

| # | Decision | What the page does |
|---|---|---|
| 1 | A saved search keeps **every shelf the query produced** | Home searches save four shelves; a Movies-tab search saves one. The active sidebar tab decides the scope, as in the app. |
| 2 | The entry lives in the **sidebar's Library group, under Favorites** | `My Searches` row between Favorites and Settings; the sidebar has no count badge. The page heading keeps the total count. |
| 3 | Saving is **explicit**, never automatic | `Save this search` opens a naming dialog prefilled with the query. Nothing is written by searching. |
| 4 | Opening paints the **frozen shelves**, offline | The detail view renders stored cards with no fetch; its header is only the saved name, date, Update results and the shelves. |
| 5 | Cards open their **normal live detail page** | Clicking a card opens a full detail page (a stand-in here), not a drawer. It states that the real per-form page loads live and that Back returns to the saved set. |
| 6 | Only **search results** can be saved | `Save this search` appears after a query runs. Trending and For you shelves have no Save button; a blank search returns to trending. |
| 7 | A tab search saves **only the shelf that existed** | Selecting Movies in the sidebar gives a one-shelf result set; saving keeps those cards, not a fabricated four-shelf set. |
| 8 | **Artwork is frozen with the set** | Cards and images come from local files, so "opens without network" is literal. The real slice uses the Home 1 MB-per-image cap and prunes art on replace. |
| 9 | **Update results** re-runs and **merges** | The confirm adds only cards the saved set did not have to the front of each shelf. Saved cards and their artwork stay completely frozen; the notice says how many were added. |
| 10 | Names are **unique** | Saving a duplicate name flips the dialog to Replace; editing the name saves a second entry instead. |
| 11 | No rename or delete **for now** | Deliberately absent; noted under open questions. |
| 12 | The header search **filters saved names** | On My Searches, pressing Search/Enter filters the saved list by search name. Typing alone does not filter; an empty search clears it, no matches reads `No saved searches match.`, and leaving/reopening starts with the full list and an empty box. |

## What is mocked

- **The search itself.** Submitting the header form rotates each shelf to cards
  the previous run did not show, but only for the form you are on: Home reruns
  all four, a Movies tab reruns Movies alone. On My Searches the same box
  filters the saved list by search name instead of running a search. There is
  no model and no API.
- **Navigation.** Home and the four form rows switch which result set is shown;
  My Lists, My Music and Favorites stay inert. The header search bar stays on
  My Searches as the saved-name filter.
- **Update results.** The same deterministic fresh cards go to the front of each
  shelf (up to three per form); old cards and their artwork are never removed or
  replaced, and the saved date stays. Once a pool is exhausted the notice reads
  "No new cards this time."
- **Details.** Clicking a card swaps the content area for a full-page stand-in:
  artwork, title, facts and a note naming the real per-form detail page. Back
  restores the origin view and scroll. The real app navigates to the existing
  detail view instead.
- **Persistence.** In-memory only. A reload restores `data.js`, including the
  four seeded entries and one single-shelf entry (`blade runner blues`) saved
  from the Movies tab.
- **Artwork licensing.** Posters are the same local copies the Favorites
  prototype uses.

## Data shape

```js
{
  id, name, query, scope: "home" | "movie",
  savedAt,                    // ISO string
  shelves: { movie: [card], music: [...], book: [...], game: [...] }
}
```

`scope` records where the query ran, which explains why a tab entry has one
shelf. `shelves` holds the card objects and their artwork path, the same shape
`home.json` would use for rows.

## Open questions for review

1. Does an entry saved from a tab show a "1 shelf" chip in the list, or is the
   asymmetry hidden until it is opened?
2. When Update replaces results, should the confirm mention the query, or just
   the entry name?
3. Rename and delete were deferred. If they return, do they live on the list
   row (menu) or in the detail header?

## File map

```
docs/prototypes/my-searches/
├── index.html          shell, four views, dialogs, toast
├── my-searches.css     Liquid Neon tokens, rails, list rows, dialogs
├── my-searches.js      state, rendering, save/update flows
├── data.js             card pools, live set, four seeded saves
├── assets/             backdrop + movie/music/book/game artwork
└── README.md
```

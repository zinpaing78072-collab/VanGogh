# Create — prototype

A standalone review artifact for **turning saved works into original concepts**
and filing them in projects. It implements
[`docs/superpowers/specs/2026-12-09-create-feature-design.md`](../../superpowers/specs/2026-12-09-create-feature-design.md)
in the **Dark Platinum** skin, made clickable before any `frontend/` or
`src/main/java/` change.

- **No backend, no IPC, no build step.** Plain `<script>` tags, sample data in
  `data.js`, one feature stylesheet.
- **One feature slice.** Nothing here imports or changes the real app.
- **Same shell as the app.** The real `frontend/src/styles/base.css` and
  `frontend/public/theme-darkplatinum.css`, so the rail, header and role tokens
  are the shipped ones. Sidebar collapses at 900px like the app.

Open [`index.html`](index.html).

## Run it

```sh
# from the repo root
python3 -m http.server 8642
# then open http://127.0.0.1:8642/docs/prototypes/create/index.html
```

`file://` works for reading, but the theme's backdrop image resolves relative to
`frontend/public/`, which needs the server path above.

## Screens

The fixed jump bar at the bottom reaches every screen and edge state:

| Chip | Shows |
|---|---|
| Create | Seeds, template, angle, destination, run sheet |
| Artifact | One concept as a document with provenance, file path, editable fields and explicit save |
| Project | Title, total count, kind filter and the five fixed-kind shelf sections |
| Projects | Newest-first list of folders that contain at least one concept |
| First run | The empty Projects state: the first creation makes a folder |
| Partial artifact | Some labels recognised; the rest are editable empty slots |
| Raw artifact | No labels recognised; the body is editable Markdown |
| Disk conflict | The mtime guard's banner with Reload and Overwrite |
| Failed run | An inline generation failure that keeps the inputs and offers Retry |
| File vanished | A file deleted or moved outside the app |
| Favorites bridge | A 9-work collection with "create from this" |

Create and the project views hide the app's search header; the sidebar stays.
Those two screens keep a slim top bar with notifications and profile only — no
search field, no AI / Surprise / Search buttons. Every other screen keeps the
shell header. Create shows *Back to <origin>* when it was opened from a
collection, a project or an artifact. The artifact and project views carry a
Back button beside their breadcrumb.

## Flow the prototype implements

1. **Seeds.** Toggle saved films, records, books and games from the chip grid, or
   type a seed. Selecting stops at **five**: a sixth click is refused with a
   one-line limit note instead of silently replacing a seed. Typed seeds are
   removable chips. Seeds are cleared or added through the **Favorites bridge**:
   up to five tick automatically, and a larger collection leaves the picker open
   with "N more in this collection". A saved-work seed carries its title, year,
   genres and overview; music has no overview in the form.
2. **Template.** Five fixed shapes — Character, World, Storyline, Faction,
   Conflict. Each shows the fields its reply will be parsed into. Storyline
   labels are `Premise`, `Beat 1` … `Beat 5`, `Turn`.
3. **Angle.** Optional, one line. It overrides tone or point of view and never
   changes the shape. The run sheet mirrors it as you type.
4. **Destination.** Defaults to the last project written to. The picker lists
   every project that has at least one concept. **New project…** takes a name
   but creates nothing yet: the destination shows the pending name and the
   first concept writes the folder. A name that already exists creates a
   sibling folder, `Field Notes (2)`, and the list shows the folder name.
5. **Generate.** The run sheet disables until there is at least one seed and a
   template. One press shows an **artifact skeleton**, then writes **one
   concept** to the destination and lands on the artifact. A failure stays
   inline on the run sheet, keeps seeds, template, angle and destination, and
   offers **Retry**.
6. **Artifact.** Breadcrumb, kind tag, title, seeds/angle/created provenance,
   the path relative to the VanGogh root with **Copy path** and **Reveal in
   Finder**, editable fields and prose, an **Adjust** box, and actions: use as a
   seed, new creation, delete with confirmation. One explicit **Save** button
   or ⌘S writes the whole artifact; leaving with unsaved changes asks first.
   Rereading the file on focus and comparing mtime produces the **Disk
   conflict** banner instead of a silent overwrite. Adjust keeps the document
   visible and dimmed while it runs.
7. **Project.** Title and total concept count above the filter bar, no
   Shelf / Read-through switch. Shelf order fixed as world → faction →
   character → storyline → conflict. Empty kinds show a slot that starts a
   creation with that template preselected.
8. **Projects.** Newest-first list of folders with at least one concept, each
   with its count and last modified. The empty state explains that the first
   creation makes one and opens Create with a pending project name.

## Decisions this prototype implements

| # | Decision | What the page does |
|---|---|---|
| 1 | **Markdown is the truth** | Concepts are files under `<root>/<Project>/<kind-folder>/<slug>.md`; the artifact shows the relative path and offers Copy path and Reveal in Finder. |
| 2 | **A project is a folder** | The project screen reads concepts; there is no separate database and no project metadata file. |
| 3 | **No canon** | No fixture concept shares a setting, character or event with another. The only continuity is "use as a seed". |
| 4 | **A project exists when its first concept lands** | Naming a project is pending state; Generate creates the folder. Empty folders are not listed and are never deleted by the app. |
| 5 | **Five seeds, never silent** | A sixth pick shows "Five seeds maximum." and leaves the selection intact. The collection bridge says how many works it left behind. |
| 6 | **Saved works donate tone, not plots** | The artifact provenance lists seeds as influences rather than sources. |
| 7 | **Typed seed is text only** | It appears in the seed grid, the run sheet and provenance with no artwork or domain metadata. |
| 8 | **One concept per run** | Generate returns exactly one artifact; there is no batch or queue. |
| 9 | **Whole-artifact save** | One dirty flag, one Save button, one ⌘S. Navigating away with unsaved edits asks before discarding. |
| 10 | **Adjust overwrites in place** | No history is kept; the input is labelled "Overwrites the file · no history" and the result is a one-line "Saved". |
| 11 | **Duplicate titles keep the work, change the label** | A colliding title becomes `The Ledger Coast (2)` and the filename follows. The suffix is a duplicate marker, not a sequel. |
| 12 | **Tolerant labels, exact field set** | Partial and raw states demonstrate the fallback; the parser contract is in the spec. |
| 13 | **Partial files are repairable** | Recognised fields render, missing labels render as editable empty slots, prose is kept, and Adjust stays available. |
| 14 | **Raw prose is a fallback, not an error** | A reply with no labels but a non-empty body opens as editable Markdown. Only no-field-and-no-body is an error. |
| 15 | **Fixed shelf order** | World, faction, character, storyline, conflict. |
| 16 | **Kind filter is a view, not a project mode** | Choosing a kind filters the shelf; there is no read-through. |
| 17 | **Never overwrite a hand edit silently** | Reread on focus, compare mtime on save, and show Reload / Overwrite on conflict. |
| 18 | **Never show stale text for a vanished file** | The *File vanished* state replaces the document with the path and two exits. |
| 19 | **Delete needs confirmation** | The modal names the concept and the project and states there is no undo. Deleting the last concept removes the folder from the list but not from disk. |
| 20 | **Concepts can seed later creations** | "Use as a seed" adds the concept (title + fields) and preselects its project as the destination, respecting the five-seed limit. |

## What is mocked

- **The model.** Generate and Adjust wait ~1.3–1.4 s and return prepared text
  from `data.js` (`CREATE_DATA.generated`, keyed by template). No network, no
  key, no prompt is sent.
- **Generation uniqueness.** Prepared titles that collide with a fixture get
  ` (2)`, ` (3)`; the concept id is slugged from the final title.
- **Storage.** Everything is in memory. A reload restores the fixtures. Edits
  mutate the in-memory concept and mark the artifact dirty; Save clears the flag.
- **Project creation.** Generate adds a project object when the first concept is
  written. The Projects screen names a project and opens Create; no folder is
  made until Generate succeeds.
- **Write safety.** mtime is a demo flag: the *Disk conflict* chip sets it for
  one render. Reload restores the loaded baseline; Overwrite saves the draft.
- **Timestamps.** Frozen at 2026-12-10 20:50 so relative labels stay stable.
- **Favorites.** The collection is sample data; the real Favorites page owns
  collections. The bridge only demonstrates the load-up-to-five contract.
- **Artwork.** Seed thumbnails reuse the local copies under
  `docs/prototypes/favorites/assets/`; the collection grid uses the same files.
  No new binaries were added.

## Edge states worth reviewing

- **Sixth seed** — click any sixth chip; the limit notice appears, the first five
  stay selected.
- **Collection larger than five** — Favorites → *Create from this*; five tick,
  and the notice names the four left behind with *Choose different seeds*.
- **No template / no seed** — Generate stays disabled and the run sheet says
  which input is missing.
- **New project pending** — destination → *New project…*; enter a name. The
  destination shows the pending name and *created with the first concept*. No
  project appears in Projects until Generate finishes.
- **Duplicate project name** — name a new project `Field Notes`; Generate makes
  `Field Notes (2)` and the Projects list shows the suffix.
- **Empty kind slot** — a kind with no concepts shows a dashed slot; it opens
  Create with that template and destination already set.
- **Skeleton** — press Generate with a seed and template; the stack becomes the
  artifact skeleton while the run sheet stays put.
- **Partial file** — two of five labels recognised; the other three are dashed
  editable slots, and Adjust stays enabled.
- **Raw file** — no labels; the whole body is an editable Markdown block.
- **Unsaved edits** — type in a field, then click Projects; the discard dialog
  appears. Save first to keep the change.
- **Disk conflict** — the jump bar chip; Reload restores the baseline,
  Overwrite saves the draft.
- **Failed generation** — the jump bar chip; the run sheet shows the error and
  Retry, with every input intact.
- **Adjust lock** — fields dim and inputs disable while the fake request runs.
- **Delete** — modal, cancel by button or Escape, confirm removes the concept
  and returns to the project. Deleting the last concept returns to Projects and
  the folder is no longer listed.
- **Vanished file** — the document is replaced by *Back to project* and *New
  creation*. Demo states are one-shot: following a link to the same route shows
  the real file, not the demo again.
- **First run** — the Projects list, toolbar and footer give way to one action.

## Files

| File | Role |
|---|---|
| `index.html` | App shell, sidebar, slim top bar (notifications, profile), search header, view root, toast, modal root, jump bar |
| `data.js` | Templates, saved works, collection, three projects, ten standalone concepts, prepared generations |
| `create.css` | Every `.cg-` surface: workspace, seeds, templates, run sheet, artifact, skeleton, project, projects, favorites, modal, toast, responsive ladder |
| `proto.css` | Harness-only jump bar |
| `create.js` | Hash routing, rendering, seed/template/destination state, pending projects, simulated generate and adjust, explicit save and discard, conflict banner, delete, scenarios |

## Scope boundary

This is a review artifact. Shipping the feature means new `@KremaCommand`
endpoints, an IO-pool generation job parked through `LatestResult`, a Markdown
writer with front-matter for seeds and angle, filesystem reads for the shelf,
mtime-guarded writes, and the Favorites bridge wired to real collections — none
of which live here.

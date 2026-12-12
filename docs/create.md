# Create and Projects

Create turns saved works and typed ideas into original concepts — characters,
worlds, storylines, factions, conflicts. Markdown is the truth: every concept is
a file under the user's Documents folder, not a row in the app database. The
feature contract is
`docs/superpowers/specs/2026-12-09-create-feature-design.md`; the approved UI
reference is `docs/prototypes/create/`.

## Where files live

```
<Documents>/VanGogh/<Project>/<kind-folder>/<slug>.md
```

| Kind | Folder |
|---|---|
| World | `worlds` |
| Faction | `factions` |
| Character | `characters` |
| Storyline | `storylines` |
| Conflict | `conflicts` |

- The project is the folder name. There is no project metadata file.
- A project is listed only while it holds at least one concept. Deleting the
  last concept leaves the folder in place; the app never deletes a project
  folder, and an empty one simply stops being listed.
- File names are a slug of the title. A duplicate title becomes `Title (2)` and
  the file name follows (`the-breach-registry-2.md`).
- A new project name that already exists creates a sibling folder with a `(2)`
  suffix.

The storage root resolves to the OS Documents folder (`CreateStore.documents`):
`~/Documents` on macOS/Linux, the registry's `Personal` shell folder on Windows
(OneDrive redirection included), with `-Dvangogh.documents=<path>` as the test
seam.

## Concept files

```markdown
---
type: character
seeds: [Dune, "The 48 Laws of Power"]
angle: "Keep it dry"
created: 2026-12-09T14:32:00Z
---

# Mira Voss, the Water Auditor

- **Role** — Keeper of the city's ration ledger.
- **Want** — To keep the numbers honest.
- **Need** — To admit the ledger is a lie.
- **Wound** — Her mother's name was struck from it.
- **Voice** — Precise, dry, apologises for arithmetic.

Mira has spent nineteen years checking a river against a book.

She keeps her mother's page folded inside the cover.
```

`ConceptParser` is tolerant about label form — case-insensitive, `—`, `–`, `:`
or a line break, any order — but strict about the field set. Unknown labels are
ignored. A reply with no recognised label but a non-empty body becomes editable
raw Markdown. Only a file with neither a recognised field nor a body is an
error. A duplicate title is suffixed at creation time; saves keep the file path.

## Templates

| Template | Fields |
|---|---|
| Character | Role, Want, Need, Wound, Voice |
| World | Rule one, Rule two, Rule three, Tension, Key place |
| Storyline | Premise, Beat 1–5, Turn |
| Faction | Creed, Method, Leverage, Weakness |
| Conflict | Sides, Stakes, Flashpoint |

`ConceptKind` carries the ids, labels, plural names, folder names and ordered
field labels. The frontend's `lib/create.ts` mirrors it; the two must stay in
step.

## IPC

`vangogh.controller.CreateController` registers these `@KremaCommand`s. The
request commands are synchronous on the UI thread and kick off IO-pool work;
the page drains the result.

| Command | Reply |
|---|---|
| `loadProjects` | `{ status, error, root, projects }` |
| `requestCreate(draft)` | generation |
| `pollCreate(generation)` | `{ generation, status, error, concept }` |
| `requestAdjust(draft)` | generation |
| `pollAdjust(generation)` | `{ generation, status, error, concept }` |
| `loadConcept(path)` | `{ status, error, concept }` |
| `saveConcept(draft)` | `{ status, error, concept }` |
| `deleteConcept(path)` | `{ status, error, path }` |
| `revealConcept(path)` | `{ status, error, path }` |

`pollCreate`/`pollAdjust` answer `pending`, `done`, `error` or `superseded`. Both
one-slot handoffs use `LatestResult`; a newer request supersedes the older
drain.

## The run sheet

- Up to five seeds: saved works from My Lists, typed seeds, or finished
  concepts. A concept seed preselects its project; it donates its title and
  fields. Saved works donate title, year, metadata and overview where present.
- Five fixed templates. One optional angle. One destination: an existing
  project or a new name that becomes a folder with the first concept.
- Generate is enabled with at least one seed and a template. One model request
  returns one concept of 250–350 words; the screen paints an artifact skeleton
  while it runs. A failure stays inline with the inputs intact and a Retry.
- The prompt carries the originality rules: no seed proper nouns, settings or
  plot; seeds donate tone, mechanisms and tensions. The angle overrides tone or
  point of view but never the template's shape.

## The artifact

- Fields and prose edit in place; the title is fixed. One Save button or `⌘S`
  writes the whole file.
- A dirty artifact asks before it is left; the one prompt covers the sidebar,
  breadcrumbs and in-app links.
- Save compares the loaded mtime with the file's. A mismatch shows a conflict
  banner with **Reload from disk** and **Overwrite anyway**; a deleted file
  shows a vanished state instead of stale content.
- The artifact is reread when the view gains focus. A dirty editor is not
  reloaded underneath the user.
- Adjust sends the current concept and a note; the model rewrites the whole
  file. It overwrites in place, keeps no history, and locks the fields while it
  runs. Origin provenance (seeds, angle, created) survives.
- Delete confirms first, removes the file, and returns to the project. There is
  no project-level delete.
- Actions: use as a seed, new creation, copy path, reveal in Finder.

## Projects

The project list is read when a Create screen opens, not at app launch: the
read folds over the user's Documents folder, so a session that never opens
Create pays nothing for it. The view is mounted only while it is on screen, and
the store keeps the seeds, template, angle and destination across navigation.

The Projects screen lists folders newest first with their concept count and
last-modified time, plus New project. Opening one shows a kind filter and the
shelf in fixed order — worlds, factions, characters, storylines, conflicts —
with an empty slot in each section that starts a creation with that template.

Favorites has a **Create from this** action on a collection: the first five
members are ticked as seeds and the rest are named in a notice, so the picker
stays open for swaps and nothing is dropped silently.

## Tests

- `vangogh.create.ConceptParserTest` — tolerance, raw fallback, partial blocks,
  the no-field-and-no-body error.
- `vangogh.create.CreateStoreTest` — folder/file naming, duplicate titles and
  projects, listing, mtime conflict, delete, path escapes.
- `vangogh.controller.CreateControllerTest` — generation drain writes before
  `done`, failures keep inputs, adjust keeps provenance.
- `frontend/src/lib/create.test.ts` — template order, seed meta, dates, the raw
  fallback and the save unit's empty-field filtering.
- `frontend/src/app/actions.test.ts` — the unsaved-changes guard: a clean
  artifact leaves, a dirty one asks, cancel keeps the edits, confirm runs the
  held navigation once.
- `ControllerDrainContractTest` — the controller uses `LatestResult`, not its own
  `AtomicReference` slot.
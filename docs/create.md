# Create and Projects

Create turns saved works and typed ideas into original concepts — characters,
worlds, storylines, factions, conflicts. Markdown is the truth: every concept is
a file in your concept folder — `Documents/VanGogh` unless you choose another —
and never a row in the app database. The feature contract is
`docs/superpowers/specs/2026-12-09-create-feature-design.md`; the approved UI
reference is `docs/prototypes/create/`.

## Where files live

```
<root>/<Project>/<kind-folder>/<slug>.md      # <root> defaults to <Documents>/VanGogh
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

### Choosing the folder

The default root is the `VanGogh` folder under Documents. The folder control in
the Projects header points concepts anywhere else on disk: the picked folder
*becomes* the root, so concepts land at
`<picked>/<Project>/<kind-folder>/<slug>.md`. Nothing under the old root is
moved, deleted or rewritten — it simply stops being listed, and picking it again
brings it back.

- Only an existing, writable folder is accepted. The check writes and deletes a
  probe file, so a read-only network share is refused before the first Save. The
  app never creates the folder; any parent folder works, since concepts are
  grouped into project folders underneath.
- The choice is one row in `create_root` (`V7__create_root.sql`): `user_id`,
  `root`, `updated_at`. No row means the default, so "use the default" is a
  delete. Concepts themselves never enter the database.
- The folder is read per command, never captured at launch: a change applies to
  the next read, save or list.
- A chosen folder that is gone (deleted, renamed, drive unmounted) is its own
  state on Projects, showing the full path — never an empty project list, which
  would look like every concept vanished. There is no silent fallback; the
  header's Change and Use the default are the way out.
- Switching folders closes the open concept (a dirty one asks first): its path is
  relative to the folder it was opened under, so it cannot survive the switch.

The default root resolves to the OS Documents folder (`CreateStore.documents`):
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

## Language

A run writes in English unless the run sheet's Language control says Burmese
(`မြန်မာ`). The choice is per run and lives in Create only; the rest of the app
stays English.

The labels, the title and the proper nouns stay English whatever the language.
`ConceptParser` matches the labels and `ConceptMarkdown.slug` keeps only
`[a-z0-9]`, so a Burmese title would save as `untitled.md` and a Burmese label
would silently drop the field. Only field values and prose change language.

`CreatePrompts` therefore has a separate Burmese prompt, not a translated
suffix: it asks for modern written Burmese prose, keeps every name in Latin
script, and states the length as a character count because Burmese has no
spaces to count words by. A Burmese file records `lang: my` in its
frontmatter; Adjust reads it back and rewrites in the same language. English
files carry no `lang` — it is the default, so concepts written before the key
read as English.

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
| `loadProjects` | `{ status, error, root, defaultRoot, projects }` |
| `chooseConceptRoot(path)` | `{ status, error, root, defaultRoot }` |
| `useDefaultConceptRoot()` | `{ status, error, root, defaultRoot }` |
| `requestCreate(draft)` | generation |
| `pollCreate(generation)` | `{ generation, status, error, concept }` |
| `requestAdjust(draft)` | generation |
| `pollAdjust(generation)` | `{ generation, status, error, concept }` |
| `loadConcept(path)` | `{ status, error, concept }` |
| `saveConcept(draft)` | `{ status, error, concept }` |
| `deleteConcept(path)` | `{ status, error, path }` |
| `revealConcept(path)` | `{ status, error, path }` |

`loadProjects` answers `ok`, `unavailable` (the folder is not on disk) or
`error`; `chooseConceptRoot` adds `invalid` for a pick that cannot hold
concepts. `pollCreate`/`pollAdjust` answer `pending`, `done`, `error` or
`superseded`. Both
one-slot handoffs use `LatestResult`; a newer request supersedes the older
drain.

## The run sheet

- Up to five seeds: saved works from My Saved, typed seeds, or finished
  concepts. A concept seed preselects its project; it donates its title and
  fields. Saved works donate title, year, metadata and overview where present.
- A seed chip is a toggle: clicking a picked seed deselects it. The square
  checkbox on the card shows the pick; the run-sheet rail and typed chips carry
  their own `×`. **Deselect all** at the run sheet's top-right clears every
  seed at once and shows only while at least one is picked.
- The run sheet and the Projects button beneath it share one sticky right
  column, so both stay on screen while the left stack scrolls; below 1040px
  the column returns to normal flow.
- The saved-works picker runs three columns at desktop width (four once the
  sidebar collapses) and shows six 60px rows (~400px) before it scrolls in
  place. Fewer items leave the panel at its natural height; the concept-seed
  list above never scrolls. While Create is on screen neither the page's own
  scrollbar nor the picker's is painted (CreateView puts `create-view-open` on
  `<html>` and `create.css` hides them); wheel, touchpad and keyboard scrolling
  still work, and every other view keeps its bars.
- Five fixed templates. One optional angle. One language (English or Burmese
  prose). One destination: an existing project or a new name that becomes a
  folder with the first concept. The template grid is one column until its
  panel is at least 600px wide (container query), then three columns, so
  Storyline and Conflict share a row; Conflict never spans the full row.
- Generate is enabled with at least one seed and a template. One model request
  returns one concept of 250–350 words; the screen paints an artifact skeleton
  that fills the left workspace column at the final document's width and
  padding. A failure stays inline with the inputs intact and a Retry.
- The prompt carries the originality rules: no seed proper nouns, settings or
  plot; seeds donate tone, mechanisms and tensions. The angle overrides tone or
  point of view but never the template's shape.

## The artifact

- The document fills the Create page content width with the page's side padding
  as its margin; the Back/breadcrumb row lines up with its edges. Every
  ArtifactView uses this width.
- The field grid is three columns when the document's content box is at least
  900px (container query), two columns on medium widths and one below 768px.
  Prose is capped at 72ch and left-aligned with the document padding.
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
read folds over the concept folder, so a session that never opens Create pays
nothing for it. The view is mounted only while it is on screen, and the store
keeps the seeds, template, angle and destination across navigation.

The header carries the folder: its name, with the full path in the tooltip, and
Change opens the native picker. The pick is confirmed in an app dialog that says
the old folder keeps its files. Create repeats the folder in a "Saving to …"
caption under the destination, so a wrong folder is visible before a run.

The Projects screen lists folders newest first with their concept count and
last-modified time, plus New project. Opening one shows a kind filter and the
shelf in fixed order — worlds, factions, characters, storylines, conflicts —
with an empty slot in each section that starts a creation with that template.

My Collections has a **Create from this** action on a collection: the first five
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
- `frontend/src/app/actions.test.ts` — the unsaved-changes guard (a clean
  artifact leaves, a dirty one asks, cancel keeps the edits, confirm runs the
  held navigation once) and the seed picker toggle/limit.
- `frontend/src/components/create/CreateView.test.tsx` — chip select/deselect,
  Deselect all, the scrollable saved grid vs the plain concept grid, the
  Projects button under the run sheet, and template order.
- `ControllerDrainContractTest` — the controller uses `LatestResult`, not its own
  `AtomicReference` slot.
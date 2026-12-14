# Create — from saved works to original concepts

Status: approved for build after prototype review (2026-12-11)
Written: 2026-12-09
Slice: one branch (`feat/create`), likely split at the project screen
Related: `docs/features.md`, `docs/llm-engine.md`, `docs/collections.md`,
`architecture.md`, `AGENTS.md`

## Intent

VanGogh is one-directional today: a query goes in, finished works come out,
you save them and consume them. Create turns the same library the other way.
Saved works supply tone, mechanisms and tensions; the app generates original
concepts — characters, worlds, storylines, factions, conflicts — that the user
keeps, edits and builds on.

The product sentence: **discover, save, then make something from what you
love.** Saving stops being a queue of things to consume and becomes stocking a
pantry.

Creations are deliberately standalone. A creation never reads another creation
or its project; there is no canon and no consistency check. Coherence comes
from the user's seeds and angle, and from pointing at a finished concept when
they want the next one to build on it.

## Goals

- **Create is a peer destination** in the sidebar, at the same level as Movies,
  Music, Books and Games. Discovery is otherwise unchanged.
- **A Favorites collection gets "create from this"** — it loads the collection's
  works as seeds and opens Create.
- **Seeds** are saved catalog works plus anything the user types. Saved works
  contribute their title and the app's metadata (overview, genres, year).
- **Five fixed templates** — Character, World, Storyline, Faction, Conflict —
  each producing a different structured artifact. No template editor in v1.
- **One optional angle line** per run. No other prompt surface.
- **One concept per run**, roughly 250–350 words: a handful of fields plus short
  prose.
- **Inspired by, never a retelling.** Names, places and plots come out original.
- **Markdown is the truth.** Every concept is written to a file the moment it is
  generated, under the project the user chose. Projects organize files; they
  never feed generation.
- **Adjust in place** with a note; the file is overwritten and no history is
  kept.
- **A finished concept can seed the next one** by explicit "use as a seed".
- **A project screen** shows its concepts grouped by kind.

## Non-goals

- Canon, continuity checks, or generation context from a project.
- A guided order or a spine that forces premise → cast → world → plot.
- Long-form drafts, scene writing, or chapters.
- Retellings, fan fiction, or name-swapped versions of a seed.
- Accounts, collaboration, share links, or a server.
- Editable or user-authored templates.
- Batch generation of several concepts per run.
- A read-through or combined project document.
- Project-level deletion in the app.
- PDF export or layout work.

## Anti-goals

- A chat window with cards as decoration.
- A prompt box with a movie database bolted on.
- A demo that reads as IP laundering ("Harry Potter 8, names changed").
- Three seeds averaging into mush.
- A slot machine: reroll until something looks good, learn nothing.
- Two products in two tabs with no loop between them.

## Constraints

- **IPC.** Krema drops `engine.eval` off the UI thread, so every page-facing
  request command is synchronous on the UI thread and must not block on the
  network; work runs on the IO pool and results arrive through drains. Follow
  the existing controller and `LatestResult` pattern; do not add a second drain
  mechanism.
- **LLM.** One OpenAI-compatible request per run, 30 s timeout, one retry,
  free-tier latency of 1–3 s. JSON mode stays off, so the reply is plain text
  the backend parses. Creation needs a larger completion budget than the
  ten-line recommendation prompt.
- **Metadata.** The seed's substance is whatever the app already stores for a
  movie, song, book or game; no new upstream calls beyond what exists.
- **Local, single user.** Desktop app, no network account system. App state
  stays under `~/.van-gogh/` (config, database, caches). Creations are the one
  exception: they live in a concept folder that defaults to
  `<Documents>/VanGogh`, resolved through the OS (so a redirected or
  OneDrive-managed Documents folder still works). The user can point that root at
  any existing writable folder from the Projects view; the choice is a
  `create_root` row, and nothing in the old folder is moved or deleted. Tests
  point it at a temporary folder.
- **Reading surface.** A 250–350-word artifact fits one detail view without
  scrolling past the point where the user loses the shape of it.

## Approaches considered

**1. A compounding work with canon vs one-off creations.** A project could
remember names, facts and a protagonist, and every generation could be checked
against them. Rejected: consistency machinery is the expensive half of the
feature, it fights freeform, and the settled experience is one concept at a
time. Projects exist, but only as organization.

**2. Guided spine vs flat shelf vs freeform.** A sequence (premise → cast →
world → plot) would make a nervous beginner finish a story in one sitting.
Rejected in favour of freeform: generate what you want, in any order. The
structure that remains is the project shelf, which groups after the fact.

**3. Markdown as export vs Markdown as truth.** Export-only keeps SQLite
authoritative and makes every file a stale snapshot. Chosen: Markdown is the
truth — a project is a folder of files the user can open, edit, back up or put
in git. The app reads what it finds there. The cost is tolerating hand edits
and malformed files.

**4. Creation-first vs equal standing.** Opening directly into Create makes the
library a pantry but demotes a working discovery app and produces a prompt box
with themes. Chosen: equal standing, with the collection bridge as the loop
between the halves.

**5. Pitches vs story substance.** Film/album/game concept pitches belong to a
medium and read like a deck; characters and worlds survive a medium change.
Chosen: substance, with the target medium living in the angle rather than in
the artifact type.

**6. Structured entry vs prose.** Chosen: both, fields first. The fields make a
concept usable as context and editable; the prose makes it pleasant to read.
Pure prose degrades into a word processor, pure fields into a form.

## The loop

1. The user saves works as they already do, or types a seed.
2. They open **Create**, or hit **create from this** on a Favorites collection.
3. They pick seeds (up to five), a template, optionally an angle, and a
   destination project.
4. One concept comes back: fields plus prose.
5. They adjust it in place with a note, or leave it.
6. It is already a file in the chosen project, grouped under its kind.
7. Later they can point at a finished concept to seed the next one, and open the
   project shelf.

## Screens

**Create.** Seeds as toggleable chips drawn from saved works, plus a text field
that adds a typed seed. The five templates as cards. One angle input. A
destination picker defaulting to the last-used project, with "new project"
inline. Generate is enabled only with at least one seed and a template; while it
runs, the screen shows an artifact skeleton. A generation failure stays inline
on the run sheet with the inputs intact and a Retry action.

**Artifact.** Breadcrumb to its project, kind tag, title, the file path relative
to the VanGogh root with **Copy path** and **Reveal in Finder**, the seeds and
angle it came from, the fields as labelled blocks, the prose, an adjust input
and button, and actions: use as a seed, back to project, new creation, delete.
Fields and prose edit in place; one explicit Save button or ⌘S writes the whole
artifact. Generate shows an artifact skeleton; Adjust keeps the current document
visible and dimmed while it rewrites the file. Delete removes the file after a
confirmation and returns to the project. There is no project-level delete: a
project whose last concept is deleted becomes an empty folder and stops being
listed.

**Projects.** A list of project folders, newest first, each with its concept
count and last-modified time, plus a way to start a creation in a new project.
This is the entry point for opening an existing project. The list reads the
Documents folder and shows only folders that contain at least one concept; an
empty state explains that the first creation makes one. A new project name that
already exists creates a sibling folder with a `(2)` suffix, and the list shows
the folder name.

**Project.** Title, total concept count, a kind filter (all, worlds, factions,
characters, storylines, conflicts), and the shelf. Shelf sections in fixed
order: worlds, factions, characters, storylines, conflicts; each section shows
its concepts as cards, with an empty slot inviting the first one. Kind filtering
applies to the shelf.

**Favorites.** Unchanged except for a **create from this** action on a
collection, which opens Create with up to five of its works ticked as seeds. A
collection with more than five shows "N more in this collection" and leaves the
picker open so the user can swap; nothing is dropped silently.

**Sidebar.** Create sits beside the four forms, not inside search and not under
a menu. Projects is a destination too, so an existing project is always two
clicks away. Cross-project search over creation text is a follow-up; v1 filters
by kind inside a project.

## File formats

One file per concept, grouped by kind under a project folder:

```
<root>/<Project>/            # <root> defaults to ~/Documents/VanGogh
  characters/mira-voss-the-water-auditor.md
  worlds/the-breach-registry.md
  storylines/six-weeks-of-winter.md
  factions/the-hush-service.md
  conflicts/the-second-signature.md
```

A concept file:

```markdown
---
type: character
seeds: [Dune, The 48 Laws of Power]
angle: ""
created: 2026-12-09T14:32:00Z
---

# Mira Voss, the Water Auditor

- **Role** — Keeper of the city's ration ledger.
- **Want** — To keep the numbers honest, whatever it costs her.
- **Need** — To admit the ledger is a lie she inherited.
- **Wound** — Her mother's name was struck from it.
- **Voice** — Precise, dry, apologises for arithmetic.

Mira has spent nineteen years checking a river against a book. ...

She keeps her mother's page — the struck-through line — folded inside the
cover. ...
```

- The kind folder is the concept's type; frontmatter repeats it for robustness.
- File names are a slug of the title. A duplicate title becomes `Title (2)` and
  the file name follows, e.g. `the-breach-registry-2.md`.
- A partially recognised field block still opens: parsed fields appear, missing
  labels appear as empty editable slots, and the prose is kept. If no label is
  recognised but the body is non-empty, the body appears as editable raw
  Markdown. Only a file with neither a recognised field nor a body is an error.
- The project is the folder name; no project metadata file is required. An empty
  project folder is not listed, and the app never deletes the folder itself.

## Templates

| Template | Fields | Shape of the prose |
|---|---|---|
| Character | Role, Want, Need, Wound, Voice | Two short paragraphs: who they are, and the pressure they are under. |
| World | Rule one, Rule two, Rule three, Tension, Key place | Two paragraphs: how the place works, and why it is unstable. |
| Storyline | Premise, Beat 1, Beat 2, Beat 3, Beat 4, Beat 5, Turn | Two paragraphs: the shape of the story and what it costs. |
| Faction | Creed, Method, Leverage, Weakness | Two paragraphs: the group from outside, then from inside. |
| Conflict | Sides, Stakes, Flashpoint | Two paragraphs: the standoff and what makes it unresolvable. |

The field labels are the contract: the backend parses the reply into exactly
these fields. Field sets are tuned during implementation if a prompt proves
unreliable, but the five templates stay fixed for v1.

The parser is tolerant about label form — case-insensitive, `—`, `–`, `:` or a
line break, any order — but strict about the field set. Unknown labels are
ignored. A reply with no recognised label but a non-empty body falls back to
editable raw prose.

## Rules the prompt must carry

- Original names, places and plots; do not reuse the seeds' proper nouns or
  story events. The seeds donate tone, mechanisms and tensions only.
- Produce exactly the template's fields, in order, then the prose.
- One concept, 250–350 words total.
- Stay inside the template's kind: a character is a person, not a plot.
- The angle, when present, overrides tone or point of view but never the shape.

## Seeds

- Tick up to five saved works. Each contributes the fields the app already
  stores: title, year, genres, and an overview where that form has one. Movies
  and games carry genre; books and songs currently store less (a book's `meta`
  carries the page count, a song's folds type and genre together), so their
  seeds are thinner. Accepted for v1: no new upstream call per seed; a typed
  seed and the angle are the equaliser.
- Seed metadata comes from the existing saved-row records (`LibraryItem`); no
  per-seed network round trip.
- A typed seed contributes only its text. It is per-run: it is not saved as a
  reusable note or library entry.
- Seeds are recorded in the concept's frontmatter for provenance, so a file
  says what fed it.
- A finished concept can be added as a seed with one action; it contributes its
  title and its fields. Using it preselects its project as the destination, and
  the picker can change it.

## Decisions already made

- One concept per run; no batch of alternatives.
- Five seeds maximum.
- Fields and prose are edited inline. One explicit Save button or ⌘S writes the
  whole artifact; navigating away with unsaved changes asks first.
- Adjust overwrites the file and keeps no history. The UI says so. The current
  document stays visible and dimmed while the request runs; Generate shows an
  artifact skeleton.
- The destination picker defaults to the last-used project; "new project"
  creates one with the first generation and needs no separate confirmation. A
  name that already exists creates a sibling folder with a `(2)` suffix, shown
  as the project name.
- A saved-work seed carries title, year, genres and an overview where the form
  has one. A concept seed carries its title and fields.
- Within a project, concepts filter by kind. Cross-project search is a
  follow-up, not v1.
- A concept can seed a concept; bulk project seeding does not exist.
- A duplicate title becomes `Title (2)`, and the filename follows the title.
- A concept can be deleted with a confirmation. There is no project-level
  delete; deleting the last concept leaves an empty folder that is no longer
  listed, and the user removes the folder in Finder.
- Files moved or deleted outside the app are tolerated: the shelf lists what
  exists, and an open artifact whose file vanished says so instead of showing
  stale content.
- Files are reread when the artifact gains focus. Before saving, the app
  compares the file's mtime with the loaded value; a mismatch shows "Reload from
  disk" and "Overwrite anyway" instead of overwriting a hand edit silently.
- Output is English; the page has no i18n layer.
- Generation is one model request. A failure appears inline on the run sheet,
  keeps the form's inputs, and offers Retry; no key and throttling errors reuse
  the existing `FetchError`/`uiMessage` surface.

## Resolved in the prototype review

The four questions from the draft are settled and implemented by the prototype:

1. **Parsing.** Tolerant label matching, strict field set, editable raw-prose
   fallback when no label is recognised but the body is non-empty.
2. **Write safety.** Reread on focus, compare mtime before saving, and show a
   conflict banner with "Reload from disk" and "Overwrite anyway" on mismatch.
3. **Off-shape threshold.** Any recognised field or non-empty body is usable;
   the artifact is editable either way. Only a file with neither is an error.
4. **Inline editing mechanics.** Every field and the prose are editable. One
   explicit whole-artifact save, a dirty flag, and a navigation prompt. Fields
   lock while an Adjust request is in flight.

The single-item detail-page bridge is deferred beyond v1; output is English.

## What is left to the builder

The prompt wording and parser, the IPC commands and drains, the file writer and
reader, the project and artifact UI, and the error/empty states. No canon, no
project context, no template editor, no read-through, no project-level delete,
and no long-form mode.

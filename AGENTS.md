# AGENTS.md — VanGogh

Desktop app recommending films, music, books and games from one query: Java 25 +
Krema 0.3.2 system webview, React 19 + TS + Tailwind v4 in a committed page.

## Commands

| Task | Command |
|---|---|
| Run (macOS) | `JAVA_HOME=/Library/Java/JavaVirtualMachines/jdk-25.jdk/Contents/Home mvn compile exec:exec` |
| Compile / test | `mvn -q clean compile` · `mvn test` |
| Frontend verify | `cd frontend && npm run verify` |
| Theme sheet guard | `cd frontend && npm run check:themes` |
| Rebuild shipped page | `cd frontend && npm run build` |
| UI in browser | `node preview/serve.js` · `cd frontend && npm run dev` (HMR) |
| Headless UI check | `node preview/check.js` |

- Never `mvn exec:java` or a bare `javac`: both drop the pom's flags/deps, so no
  window appears. `-XstartOnFirstThread` must be the first JVM argument.
- `Unresolved compilation problems` at startup is a stale IDE stub in
  `target/classes`, not a source error: `mvn clean compile` (the `clean` matters).

## IPC rules

- `engine.eval` is silently dropped off the UI thread, so every page-facing
  `@KremaCommand` is synchronous on the UI thread and never blocks on network
  I/O. `<parameters>true</parameters>` in maven-compiler-plugin is required for
  argument binding by name.
- Request commands kick off IO-pool work and return a generation; data and
  artwork arrive through `poll*` drains. Command/event names per form:
  `frontend/src/bridge/domains.ts`.
- Every one-slot drain parks through `LatestResult` (`vangogh.controller`). Never
  reintroduce "check the generation, then set the slot": a stale completion can
  park itself after a newer request cleared the slot.

## Vavr

`io.vavr:vavr:1.0.1`; reference source in `repos/vavr`.

- `Option` over `Optional`, `Try` for fallible parsing/network, `Future` on the
  IO pool, persistent `List`/`Seq`/`Map` in transformations, `ConcurrentHashMap`
  for mutable caches, records stay plain data carriers.
- Verify semantics against the vendored source: `takeUntil` excludes the matching
  element (use `find`); `Try` treats `InterruptedException` as fatal.

## Frontend rules

- `frontend/src/bridge/` is the only place `window.krema`, command names and
  payload shapes appear. Cards take an `onOpen` callback, so `cards/` never
  imports `actions.ts`.
- A source edit without `npm run build` ships a stale page. Commit the rebuilt
  `src/main/resources/movie-page/` with the source change; the pre-commit hook
  (`npm run check:dist`) rejects a mismatch.
- CSS is layered: structure and role tokens in `base.css`, the active
  `theme-<id>.css` last. A theme decorates, never reflows, and eases no
  `filter`/`box-shadow` on card-sized artwork — `npm run check:themes` fails
  both before a commit.
- The grid ladder lives only in `base.css`; its 900px step must match
  `NARROW_WIDTH = 900` in `hooks/useNarrowSidebar.ts`.
- A rail card is a `<button>` with stacked children: use `.rail-card` (and
  `.rail-card-art` on the artwork) from `base.css`. WebKit's UA sheet gives
  buttons `align-items: flex-start`, which collapses an aspect-ratio poster to
  2×3px. `preview/check.js` scans every aspect-ratio frame in each detail view,
  so a new rail is covered without a new test entry.
- The concept folder is the `create_root` row (`V7`), default
  `<Documents>/VanGogh`, resolved per command through `ConceptRoots`. Never
  hardcode a Documents path in a new command, and a folder that is gone is its
  own state — not an empty project list.
- Streamed artwork is session state (the `art` map), never DOM surgery; a missing
  image keeps its placeholder. Sessions survive navigation: one per form in
  `app/store.ts`, restoring query, cards, artwork, open detail and scroll.

## Scope and git

- One slice per branch and PR: one content form, one detail view, one library
  view. If a slice needs changes outside its scope, say so in the PR; never
  expand silently.
- `main` is protected. Branch `feat/<name>` or `fix/<name>`, sync with `main`
  first, open a PR. Commit messages: short, imperative, lowercase first word
  (`add theme css file`).
- Never commit `target/`, `.class`, `.log`, `.DS_Store`.

## Enforcement

Rules below fail without a human. The rest are review calls, but they are still
rules.

| Rule | Fails when | Guard |
|---|---|---|
| The shipped page matches `frontend/` | a build is stale | `check:dist`, pre-commit |
| A theme never reflows or tweens card artwork | a width media query or a card-sized `filter`/`box-shadow` tween appears | `check:themes`, pre-commit + `verify` |
| Every skin hovers like Starry Night | a skin animates another property set | `preview/check.js`, one test per `theme-*.css` |
| Rail artwork keeps its shape | an aspect-ratio frame renders under 24px | `.rail-card`; `preview/check.js` |
| Controllers use the one drain mechanism | a controller declares `AtomicReference` | `ControllerDrainContractTest` |
| Frontend compiles, lints, tests and builds | any step fails | `npm run verify` |

## External references

| Need | File |
|---|---|
| Run steps, layout, features | `README.md` |
| Feature inventory, roadmap decisions | `docs/features.md` |
| Wiring a content domain | `architecture.md` |
| LLM engine config and errors | `docs/llm-engine.md` |
| Account signup, mail setup, OTP rules | `docs/account.md` |
| Themes, role tokens, adding a skin | `docs/themes.md` |
| Top-bar components per screen | `docs/top-bar.md` |
| Preview harness and its checks | `docs/preview-harness.md` |
| My Saved queue and storage mapping | `docs/my-lists.md` |
| My Collections shelves and their storage | `docs/collections.md` |
| My Searches: frozen sets and their storage | `docs/my-searches.md` |
| Create, projects and concept Markdown | `docs/create.md` |
| MusicBrainz pacing | `docs/music-domain.md` |
| IGDB auth, rate limits, multiquery | `docs/igdb-domain.md` |
| IGDB transport: dead DNS edges, OkHttp timeouts | `docs/igdb-transport.md` |
| Storage schema design | `docs/superpowers/specs/2026-11-26-storage-schema-design.md` |
| Failure stories | `docs/debug-records/` |
| Krema and Vavr source | `repos/` — read-only, never edit or import |

Add vendored source with `git subtree add --prefix=repos/<name> <url> <branch> --squash`.

## Project management

- Team vault: a `team-obsidian-vault` folder under the Google Drive sync folder;
  follow `00 Meta/conventions.md`. One person per note at a time.
- Keep the vault's `10 Projects/VanGogh/description.md` in sync with
  `docs/features.md`.

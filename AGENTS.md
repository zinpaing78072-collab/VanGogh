# AGENTS.md — VanGogh

Desktop app recommending films, music, books and games from one query: Java 25 +
Krema 0.3.2 system webview, React 19 + TS + Tailwind v4 in a committed page.

## Commands

| Task | Command |
|---|---|
| Run (macOS) | `JAVA_HOME=/Library/Java/JavaVirtualMachines/jdk-25.jdk/Contents/Home mvn compile exec:exec` |
| Compile / test | `mvn -q clean compile` · `mvn test` |
| Frontend verify | `cd frontend && npm run verify` |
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
  `theme-<id>.css` last. A theme decorates, never reflows.
- The grid ladder lives only in `base.css`; its 900px step must match
  `NARROW_WIDTH = 900` in `hooks/useNarrowSidebar.ts`.
- A flex-column card that is a `<button>` needs `align-items: stretch`, or
  WebKit collapses `aspect-ratio` posters to 2×3px. `preview/check.js` asserts
  the 2:3 shape — add the fix to every new detail rail.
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

## External references

| Need | File |
|---|---|
| Run steps, layout, features | `README.md` |
| Feature inventory, roadmap decisions | `docs/features.md` |
| Wiring a content domain | `architecture.md` |
| LLM engine config and errors | `docs/llm-engine.md` |
| Themes, role tokens, adding a skin | `docs/themes.md` |
| Preview harness and its checks | `docs/preview-harness.md` |
| My Lists queue and storage mapping | `docs/my-lists.md` |
| Favorites shelves and their storage | `docs/collections.md` |
| MusicBrainz pacing | `docs/music-domain.md` |
| Storage schema design | `docs/superpowers/specs/2026-11-26-storage-schema-design.md` |
| Failure stories | `docs/debug-records/` |
| Krema and Vavr source | `repos/` — read-only, never edit or import |

Add vendored source with `git subtree add --prefix=repos/<name> <url> <branch> --squash`.

## Project management

- Team vault: a `team-obsidian-vault` folder under the Google Drive sync folder;
  follow `00 Meta/conventions.md`. One person per note at a time.
- Keep the vault's `10 Projects/VanGogh/description.md` in sync with
  `docs/features.md`.

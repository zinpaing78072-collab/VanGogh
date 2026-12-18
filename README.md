# Van Gogh

**One query, four shelves.** A desktop app that recommends entertainment —
films, music, books and games — from a single search, and paints each result as
a poster-first card you can open.

Built as a course project: Java 25 and [Krema](https://github.com/krema-build/krema)
(a system-webview shell) on the back, React 19 + TypeScript + Tailwind v4 on the
front.

## What it does

- **Four content forms, one search box.** Films come from TMDB, songs from
  Genius, books from Open Library, games from IGDB. The sidebar switches
  form; each form keeps its own session, so leaving and returning restores the
  cards, artwork, scroll position and open detail.
- **AI mode, opt-in.** Flip the **AI** toggle and a model composes the picks for
  the query; the content source then resolves each pick into a real card.
  Re-running a search gives a fresh set, not a cache replay.
- **A detail page for every card.** Films: cast, stills, trailer. Songs: credits,
  About copy, listen links, related tracks. Books: editions, subjects, author
  card, and an Internet Archive sample. Games: screenshots, platforms, related
  games.
- **My Saved, backed by SQLite.** Save anything into one queue, favorite it,
  advance it from want to in progress to done, and filter by form or status.
  Rows are kept in `~/.van-gogh/vangogh.db`.
- **Three skins.** Starry Night (default), Liquid Neon and Dark Platinum, swapped
  live from Settings.

## Run it

You need a **JDK 25+** install and Maven. Node 22+ is only needed when changing
the front end.

```sh
JAVA_HOME=/Library/Java/JavaVirtualMachines/jdk-25.jdk/Contents/Home \
  mvn compile exec:exec
```

Use `exec:exec`, never `exec:java`: it forks a JVM, so the pom's flags apply. On
macOS the pom's `macos` profile adds `-XstartOnFirstThread`, which must be the
first JVM argument — without it the process runs but no window appears.

Browsing needs no keys. Each source ships with a course-demo key, and
`TMDB_API_KEY`, `IGDB_CLIENT_ID` / `IGDB_CLIENT_SECRET` and `GENIUS_ACCESS_TOKEN`
override them. Open Library is keyless.

```sh
mvn test        # JUnit 5, network stubbed
```

## AI recommendations

Off until you add a key. Open **Settings → AI recommendations**, paste a key
from any OpenAI-compatible provider, and save; the next AI search picks it up
without a restart. The default is Groq's free tier (`llama-3.3-70b-versatile`),
the fastest option that costs nothing. Headless setup: `scripts/setup-llm.sh` on
macOS/Linux, `scripts\setup-llm.ps1` on Windows.

The config lives in `~/.van-gogh/llm.conf` and is never committed. Defaults,
clamps, error text and the request contract: [docs/llm-engine.md](docs/llm-engine.md).

## Accounts

First run creates the one profile on this machine: name, email and password,
confirmed by a six-digit code mailed over SMTP. The mail settings live in
`~/.van-gogh/mail.conf` and are never committed; without a server the signup
form still opens but its send fails with `email is not configured; see
docs/account.md`. Headless setup: `scripts/setup-mail.sh` on macOS/Linux,
`scripts\setup-mail.ps1` on Windows; `node scripts/check-smtp.mjs` checks the
login without sending mail. Setup, the code rules and troubleshooting:
[docs/account.md](docs/account.md).

## Layout

| Path | Holds |
|---|---|
| `src/main/java/vangogh/` | App shell, controllers (IPC), one package per content form, the LLM recommendation engine, SQLite library, themes |
| `src/test/java/vangogh/` | Unit tests, with stubbed clients and emitters |
| `frontend/` | React + TypeScript source: bridge, store, hooks, views, styles |
| `src/main/resources/movie-page/` | The committed Vite build served by Krema; never edit by hand |
| `preview/` | Browser harness that drives the real page against a mock IPC bridge |
| `docs/` | Design notes, feature docs and debug records |
| `repos/` | Vendored, read-only source for Krema and Vavr |

## Docs

| Doc | Covers |
|---|---|
| [AGENTS.md](AGENTS.md) | Agent rules: commands, IPC constraints, frontend invariants, git workflow |
| [docs/features.md](docs/features.md) | What ships and the settled roadmap |
| [architecture.md](architecture.md) | How a content domain is wired, end to end, and how to add one |
| [docs/llm-engine.md](docs/llm-engine.md) | AI configuration, prompts, resolution, errors |
| [docs/account.md](docs/account.md) | Mail setup, the signup code rules, and where account state lives |
| [docs/themes.md](docs/themes.md) | Theme layers, the role-token contract, and how to add a skin |
| [docs/preview-harness.md](docs/preview-harness.md) | The browser harness, its scenarios and its headless checks |
| [docs/music-domain.md](docs/music-domain.md) | The MusicBrainz album slice and its pacing rules |
| [docs/debug-records/](docs/debug-records/) | Failure stories with symptoms, causes and fixes |

## Development

The page is built, not served from source. After a frontend change, rebuild and
commit the output with the source:

```sh
cd frontend
npm install
npm run verify     # typecheck, lint, Vitest, build, headless UI check
npm run build      # writes src/main/resources/movie-page/
```

For UI work, skip the native window: `node preview/serve.js` serves the built
page with fixtures at `http://127.0.0.1:8788`, and `npm run dev` gives the React
source with HMR. `?scenario=slow|empty|error|noposters` reproduces states that
are hard to trigger in the app.

A pre-commit hook refuses a commit whose committed page build does not match
`frontend/`; `npm install` installs it.

## Contributing

`main` is protected. Work on a branch (`feat/<name>`, `fix/<name>`), keep the
build green, and open a pull request. Commit messages are short, imperative and
lowercase (`add theme css file`). Read [AGENTS.md](AGENTS.md) before changing
IPC, controllers or build rules.

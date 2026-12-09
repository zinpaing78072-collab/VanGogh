---
title: "LLM recommendation engine — configuration and operation"
date: 2026-11-30
project: "[[VanGogh]]"
tags: [recommendation, llm, configuration, ai]
status: current
---

# LLM recommendation engine — configuration and operation

The **AI** button in the search bar switches the box from a catalog lookup to a
recommendation. The model *composes* the picks for the query; each pick is then
*resolved* against the content source the active form already uses (TMDB, Genius,
Open Library, IGDB). Re-running a search gives a fresh set — there is no
reply cache.

## Quick start

Paste a key into **Settings → AI recommendations** and save; the next AI search
picks it up with no restart. The shipped default is **Groq** — the fastest free
tier — with `llama-3.3-70b-versatile`, a non-reasoning model chosen because the
prompt asks for ten lines and thinking first only adds seconds. A key from any
OpenAI-compatible provider works; the preset chip only fills in the base URL.

Headless: `scripts/setup-llm.sh` (macOS/Linux) or `scripts\setup-llm.ps1`
(Windows). Both hide input; for scripted setup pass the key as the first argument
(`sh`) or `-Key` (`ps1`). Manual setup copies `scripts/llm.conf.example` (the only
tracked copy) to the config path.

Without a key nothing breaks: direct search and trending still work, and an AI
search reports `llm: no API key: add apiKey to ~/.van-gogh/llm.conf or save one
in Settings`.

## Config file — the only source of truth

`LlmConfig` reads `~/.van-gogh/llm.conf` (`%USERPROFILE%\.van-gogh\llm.conf` on
Windows) and falls back to the defaults. The file is `key=value` with `#`/`;`
comments; it tolerates CRLF and a UTF-8 BOM (Notepad writes both). **Environment
variables are not consulted** — a key typed into Settings is always the key the
engine uses. Writes are atomic (temp file + `ATOMIC_MOVE`) and re-apply owner-only
permissions, so a crash mid-save cannot truncate the file.

| File key | Default | Meaning |
|---|---|---|
| `baseUrl` | `https://api.groq.com/openai/v1` | OpenAI-compatible API root |
| `apiKey` | — | Required; never logged (`toString` prints `***`) and never returned to the page |
| `model` | `llama-3.3-70b-versatile` | Chat model id |
| `timeoutSeconds` | `30` | Per-request timeout, clamped 10–300 |
| `titles` | `10` | Titles asked of the model, clamped 1–50 |
| `temperature` | `0.7` | Model temperature, clamped 0.0–2.0 |

Transport is the official `com.openai:openai-java` SDK pointed at `baseUrl`, so
there is no provider lock-in and no hand-rolled HTTP. JSON mode / structured
outputs stay off: the contract is plain text and many compatible servers lack
them.

`SettingsController` is the page backend: two synchronous `@KremaCommand`s
(`loadLlmSettings`, `saveLlmSettings`), no drains. The stored key never crosses
the bridge — load replies with `hasApiKey` only — and a blank `apiKey` on save
keeps the stored secret, which is what makes "change the model, keep the key"
work. The reply shapes are in `frontend/src/bridge/types.ts`.

## The three request kinds

The page sends one `kind` to the form's existing request command; there are no new
IPC commands, events or payload shapes.

| UI action | `kind` | Backend path |
|---|---|---|
| sidebar click | `trending` | existing source trending |
| search, AI off | `search` | existing direct source search |
| search, AI on, non-empty query | `recommend` | LLM → parser → per-pick resolution |
| search, AI on, empty box | `trending` | no model request, no error |

AI mode is opt-in and page-local (`state.ai`), and it survives a form switch. A
failed AI search never silently falls back to a direct search — the error names
the cause.

## Pipeline

```
request<Form>(kind="recommend", query)        UI thread, returns generation at once
  └─ RecommendationService.recommend(...)     IO pool
       ├─ LlmClient.complete(...)             exactly one model request
       ├─ TitleParser.parse(reply, titles)    title | disambiguator, violations counted
       └─ Future.traverse(picks → resolver)   one catalog search per pick, in parallel
            └─ Either<FetchError, List<T>>    unresolved picks dropped
  └─ pendingData → poll<Form>Data → page      existing drain, skeleton cards meanwhile
```

Classes: `vangogh.llm` (config, client, prompts, parser), `vangogh.recommend`
(`PickResolver`, `RecommendationService`), and one resolver per form
(`MovieResolver`, `SongResolver`, `BookResolver`, `GameResolver`). `LlmClient`
owns the wire: one cached `OpenAIClient` per (baseUrl, key, timeout),
`maxRetries(1)`, and the SDK's typed errors mapped onto `FetchError`. One retry,
not four: the SDK honours `Retry-After`, so a four-retry ladder on a throttled
free tier holds the skeleton grid for half a minute before the error card
appears — a second 429 means "come back in a minute", and saying so is the
honest answer.

The prompt is pinned by `PromptFactoryTest` — format rules in the system message,
then `List <N> <noun> someone who likes <query> should <verb>:`, with the noun and
verb per form (`movies … should watch`, `songs … should listen to`, `books …
should read`, `video games … should play`). The music noun is **songs**, not
albums. For `gpt-oss` models the client pins `reasoning_effort=low`
(`LlmClient.wantsLowReasoningEffort`): Groq's default high effort can spend the
whole completion budget thinking and return an empty answer (`LLM payload
unreadable`). Other models keep the provider default — on Groq's Qwen, `low`
would enable reasoning that is off by default.

## Resolution rules (the non-obvious parts)

Cards are built by each source's existing row mapper (`toMovie`, `toSong`,
`toBook`, `toGame`), so a recommended card is identical to a trending card.

- **Movie**: exact normalized title among the top 5; the release year must match
  when the model supplied one; highest `vote_count` wins; under 10 votes is
  rejected.
- **Song**: exact normalized title among the top 5 **song** hits (Genius' mixed
  list also carries albums/artists); the artist must match when present; first
  relevance-order hit wins. Presentation suffixes ("(feat. …)", "[Remastered]")
  are ignored, so clean and featured versions resolve alike.
- **Book**: a structured `title=` (+ `author=`) search first, highest
  `edition_count`; if that misses, a free-text `q=` fallback accepts a candidate
  title *contained in* the model's title only when the candidate has ≥6 chars or
  ≥2 words — "Dune" must not swallow "Dune Messiah".
- **Game**: exact normalized `game_title`; year must match when supplied;
  duplicate ids collapse; first match wins. No popularity data, so no vote floor.

## Errors and quota

Every failure is a `FetchError` rendered by `FetchError.uiMessage`, so the page
shows one readable line, never a stack trace:

| Situation | Text |
|---|---|
| No key / config | `llm: no API key: …` |
| Final 429 after backoff | `AI recommendations: rate-limited — try again in a minute` |
| Other HTTP status | `LLM failed: HTTP <status> <body excerpt>` |
| Transport / timeout | `LLM request failed: <cause>` |
| No usable titles in reply | `LLM payload unreadable (reply contained no titles)` |
| Every pick failed | the first catalog error (e.g. `TMDB search failed: …`) |

A reply with some unresolvable titles is still a success: those picks are
dropped, and fewer than 10 cards is normal. The request errors only when the model
call fails, or when zero picks resolved *and* at least one lookup errored.

- **One model request per AI search**; nothing calls the model in the background,
  and an empty box never spends quota.
- Free providers throttle hard. The SDK retries 429/5xx once, honouring
  `Retry-After`, then the friendly rate-limit line is shown. Tests inject a
  no-wait `Sleeper`, so the suite never sleeps.
- Expected Groq latency: 1–3 s for the model plus ~1 s for 10 parallel catalog
  searches. Skeleton cards cover the wait. A reasoning model or a shared free
  queue is what turns this into 10–20 s, which is why the default is a fast
  instruct model on a direct provider.

## Tests and extending

`mvn -q test` is fully offline: the model and every catalog are stubbed. The
suite pins prompt text, config clamping/saving, each resolver's match rules, the
service's one-call/partial-failure behavior, and each controller's `recommend`
path end to end.

The engine is generic over `PickResolver<T>`: a new form is one resolver class
plus its controller branch. Reuse the service's row mapper, and delete any
`recommend` rejection block that form still has.

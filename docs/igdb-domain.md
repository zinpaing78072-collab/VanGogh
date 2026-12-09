---
title: "Games domain — IGDB upstream constraints"
date: 2026-12-07
project: "[[VanGogh]]"
tags: [games, igdb, twitch-oauth, rate-limiting, multiquery]
status: current
---

# Games domain — IGDB upstream constraints

> **Status:** the game form's live source is IGDB (`IgdbGameService` /
> `IgdbClient`). TheGamesDB code (`TgdbGameService`, `TgdbClient`,
> `GameResolver`, `GameDetailMapper`) stays in the repo behind the shared
> `GameService` / `PickResolver` contracts and is no longer wired in production.

The form's architecture is unchanged: `requestGames` kicks off IO-pool work and
returns a generation; cards and artwork arrive through the `poll*` drains. This
note records only what is *non-obvious* about IGDB v4.

## Authentication

IGDB is Twitch's product, so it uses **Twitch OAuth client credentials**, not an
API key:

- Create an app at `dev.twitch.tv/console/apps`; the client id/secret are the
  `Client-ID` / `Authorization: Bearer` headers.
- `IgdbClient` fetches a token from `https://id.twitch.tv/oauth2/token`
  (`grant_type=client_credentials`), caches it, and refreshes it 60 s before
  `expires_in`; a 401 invalidates and retries once.
- Credentials come from `IGDB_CLIENT_ID` / `IGDB_CLIENT_SECRET`
  (`vangogh.net.ApiKeys`), with the baked-in demo values as the fallback. With
  neither set, `IgdbClient.configured()` is false and the form reports
  "IGDB … failed: IGDB credentials are not configured" instead of hanging.

## Rate budget

The API allows **4 requests per second** and **8 requests open at once**. Both
limits are process-wide, so the gate lives in the one `IgdbClient`:

- a rolling one-second window (`awaitPermit`) caps starts at 4/s;
- a `Semaphore(8)` caps concurrent requests;
- a 429 waits `Retry-After` (capped at 5 s) and retries twice;
- a transport failure (`IOException`: connect timeout, refused connection, a DNS
  answer that points at a retired CloudFront edge) retries once after 400 ms.
  Reads are idempotent, so the duplicate costs nothing; an interrupt or a
  malformed body is not retried.

Token calls do not count against the API budget; image downloads do not either.

## Query shape

IGDB queries are **Apicalypse bodies sent with POST**, not URL parameters:

```
fields name,first_release_date,summary,genres.name,cover.image_id,
       total_rating,total_rating_count;
where version_parent = null & cover != null;
sort total_rating_count desc;
limit 20;
```

- `search "..."` is fuzzy and ranked; exact-title filtering happens client-side
  in `IgdbGameResolver` (`Normalize.key` + the model's year + highest
  `total_rating_count`). It is only valid on a normal endpoint, never inside a
  multiquery (see below).
- Editions are excluded with `version_parent = null`.
- Trending has no curated list; "most rated" is the honest equivalent.
- One detail request expands every relation the page needs
  (`platforms.name`, `involved_companies.company.name`, `screenshots.image_id`,
  `similar_games.*`), so there is no per-image or dictionary call.

## Multiquery for AI picks

`POST /v4/multiquery` accepts **at most ten labeled sub-queries** and answers
with `[{name, result}]`. `IgdbGameResolver` groups picks ten at a time, so six
suggestions cost one unit of the 4/s budget instead of six. Labels restart at
`pick_0` inside each request; the resolver maps rows back by label, not by
position.

> **Trap: multiquery silently rejects `search`.** A sub-query that uses
> `search "..."` is dropped and the entire reply is `[]` with HTTP 200 — no
> error, no partial results (verified 2026-12-07). Picks therefore use the
> case-insensitive infix matcher and sort by popularity:
>
> ```
> query games "pick_0" {
>   fields name,first_release_date,summary,genres.name,cover.image_id,
>          total_rating,total_rating_count;
>   where name ~ *"Halo"* & version_parent = null;
>   sort total_rating_count desc;
>   limit 10;
> };
> ```
>
> Bare `~ "..."` is case-insensitive equality; the `*` wildcards make it a
> substring match. Sorting keeps the intended game inside the small window.

`PickResolver.batchesPicks()` / `resolveAll(...)` is the seam: IGDB overrides
both, every other form keeps the parallel per-pick default.

## Images

Image ids (`cover.image_id`, `screenshots.image_id`) become
`https://images.igdb.com/igdb/image/upload/<size>/<id>.jpg`:
`t_cover_big` for cards, `t_cover_big_2x` for detail boxart, `t_1080p` for the
hero, `t_720p` for stills. They stream as data URIs through the same
`wsrv.nl` failover and `~/.van-gogh/poster-proxy.conf` marker as TMDB.

## Stale snapshots

`TrendingCache.VERSION` is bumped to 2 when the game source changes, so a
TGDB-era `game.json` snapshot (different ids, different poster URLs) reads as a
miss instead of painting the old grid.

## When the route is bad

This network gets four `api.igdb.com` addresses and two of them never connect. The
JDK HTTP client dialed the first address only, so half of the requests paid a
timeout and failed; no resolver change fixes a correctly resolved answer with
dead edges.

The client rides on OkHttp, which walks the list and abandons a dead edge after
2 s. See `docs/igdb-transport.md` for the measurements and the timeouts.

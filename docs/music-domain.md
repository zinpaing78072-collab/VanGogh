---
title: "Music domain — upstream constraints and design decisions"
date: 2026-12-01
project: "[[VanGogh]]"
tags: [music, musicbrainz, covers, rate-limiting]
status: current
---

# Music domain — upstream constraints and design decisions

> **Status:** the page's live music form is Genius (`GeniusController` /
> `GeniusMusicService`, songs). This note records the earlier MusicBrainz
> release-group slice's upstream constraints; it still documents
> `MusicController` / `MusicBrainzClient` but is not the active music path. AI
> music recommendations also resolve through Genius — see `docs/llm-engine.md`.

`MusicController` follows the movie/game architecture exactly: `requestMusic`
kicks off the IO-pool fetch and returns a generation, `pollMusicData` drains the
cards and `pollMusicPosters` drains covers as `"musicPoster"` events. This note
records only what is *non-obvious* about MusicBrainz WS2 + Cover Art Archive.

## Genius trending access

The music form's cards are Genius songs, but **the Genius website is not
reachable from the desktop app**: `genius.com` (including
`/api/songs/chart`) answers a Cloudflare challenge — `HTTP 403`,
`cf-mitigated: challenge`, a full HTML page — to any client that is not a real
browser, whatever `User-Agent` it sends. The documented API's `/charts/songs`
also answers `403 {"meta":{"status":403,"message":"Action forbidden for current
scope"}}` for ordinary client tokens, including the bundled demo token.

Trending therefore reads the chart from **Deezer**
(`https://api.deezer.com/chart/0/tracks?limit=20`, keyless) through
`vangogh.net.DeezerChartClient`, and `GeniusMusicService.fetchTrending()`
resolves each row to a real Genius song with one `api.genius.com/search` call
for `"<title> <artist>"`. Matching is strict — the same title (presentation-only
suffixes stripped by `SongResolver.matchKey`) and the chart artist among the
hit's artists (`Normalize.key`); an exact title beats a bracket-stripped one. A
row with no match is dropped, never guessed, so every card opens the normal
Genius detail page with its id, artwork and fields.

The 20 searches run concurrently on virtual threads inside the service (one
search takes about a second, so a sequential pass would stall trending), and a
failed row is skipped. Only when the chart source fails or resolves nothing does
the client fall back to the old Genius chart route — kept for networks where
Cloudflare does not challenge. If both paths fail, the page shows the chart
source's error; `FetchError.uiMessage` renders an HTML error body as
`(HTML response)` instead of dumping markup into the grid.

`GENIUS_ACCESS_TOKEN` still overrides the bundled demo token for search/detail.

## MusicBrainz WS2

**No popularity data exists.** MusicBrainz has no trending, play counts or
ratings in search results. "Trending Music" is therefore a *curated showcase*:
`MusicBrainzService.TRENDING_RGIDS` is a hand-picked list of canonical album
release-group MBIDs fetched through one search query (`rgid:<id> OR …`), the same
approach the games slice uses. The parsed results are re-sorted to seed order (the
rgid query returns arbitrary relevance order). To change the showcase, edit the
seed list; every MBID must be a real release-group MBID.

**A User-Agent is mandatory.** Requests without one are answered 503. The client
sends `VanGogh/0.1 (<repo url>)` on every call — keep the header if refactored.

**Rate limiting: ~1 request/second average.** Bursts answer 503. The app can
legitimately fire faster (rapid filter toggles / search clicks), so
`MusicBrainzClient` serializes requests through a pace gate
(`MIN_REQUEST_INTERVAL_MS`, slightly over 1 s) and on a 503 backs off once
(`THROTTLE_RETRY_BACKOFF_MS`) and retries before surfacing the error. Both waits
run on IO-pool threads; the UI thread is never blocked. Any new MusicBrainz call
site must go through `send()` to keep this. Cover fetches bypass the gate — they
hit Cover Art Archive, not MusicBrainz.

**Search responses are huge.** Each release-group row carries the artist's full
alias list (dozens of KB). The client requests `limit=12` and parses only
id/title/primary-type/first-release-date/artist-credit[0]/tags — do not widen the
parsed fields casually.

**Granularity: release-groups, not recordings.** A recording search returns the
same track once per release; release-groups (albums/EPs/singles) map 1:1 to a
card. The `Album` record's `id` is the release-group MBID (a String — unlike
movie/game ids, which are ints).

## Covers — Cover Art Archive

**The cover endpoint redirects.**
`coverartarchive.org/release-group/<mbid>/front-250` answers 307 to
`archive.org/download/...` (which serves the JPEG out of a .zip path —
legitimately). `MusicBrainzClient` therefore builds its `HttpClient` with
`followRedirects(ALWAYS)`. A shared HttpClient built without redirects silently
breaks every cover (the plain `TmdbClient`/`TgdbClient` never needed it).

**Failover shares the machine-wide proxy preference.** On this network
`image.tmdb.org` is TLS-blocked while its API host works; archive.org is not
blocked, but the condition can change per network. The music client reuses the
same `~/.van-gogh/poster-proxy.conf` as TMDB/TheGamesDB, with the `wsrv.nl` proxy
as failover source — see "Debug Record — TMDB posters blocked" in the vault.

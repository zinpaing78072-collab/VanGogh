---
title: "Debug Record — Book covers stay blank (Java HttpClient never follows the cover redirect)"
date: 2026-12-08
project: "[[VanGogh]]"
tags: [debug-record, posters, open-library, http, redirects]
status: fixed
---

# Debug Record — Book covers stay blank (Java HttpClient never follows the cover redirect)

## Symptom

A Home search (e.g. "good will hunting") painted most book covers, but two or
three cards — "A Beautiful Mind", "Ordinary People" — kept the placeholder on
every load. No error in the console, no failed request in the page: the backend
simply never delivered a `bookCover` event for them, so the card had nothing to
render. Re-running the search made no difference.

## Root cause

Every Open Library cover is a redirect:

```
GET https://covers.openlibrary.org/b/id/480024-L.jpg
  → 302 Location: https://archive.org/download/olcovers48/olcovers48-L.zip/480024-L.jpg
  → 200 image/jpeg (30 KB)
```

`OpenLibraryClient` built its client with `HttpClient.newHttpClient()`, whose
default redirect policy is `NEVER`. The Java client therefore saw status 302
with an empty body, and `fetchAsUri` threw `cover source returned HTTP 302`.
The only remaining source was the `wsrv.nl` proxy, which returns **404** for
this particular cover (it cannot pull some archive.org zip entries). Both
sources failed → `coverSkipped` → no event → blank card forever.

The page was telling the truth: the poster was never fetched, so nothing was
there to "re-render."

## Why only some covers

`wsrv.nl` succeeds for most Open Library covers, so the proxy-first chain hides
the bug. Only covers the proxy cannot reach go blank, which is why a handful of
cards in one row failed while their neighbours loaded.

## Fix

- `OpenLibraryClient` now builds its client with
  `HttpClient.Redirect.NORMAL`, the same policy Deezer, LRCLIB and MusicBrainz
  already use. The direct source resolves the 302 to the archive.org image, so a
  proxy miss is rescued.
- The client no longer **clears** the machine-wide `poster-proxy.conf` marker on
  a direct success. Covers now load directly, so that success says nothing about
  whether this network needs the proxy for TMDB, whose image host is TLS-blocked
  here; clearing it would have pushed TMDB to a direct-first attempt it always
  loses. Only a proxy hit writes the marker now.

## Verification

- `OpenLibraryClientTest` starts a loopback `HttpServer` that 302s to an image
  and pins both outcomes: the redirect resolves to a data URI, a 404 still
  throws. 544 backend tests green.
- Live probe against the exact failing cover:
  `loadCoverDataUri(".../480024-L.jpg")` → defined, 40,635-char data URI;
  the control cover (9273490) still loads; `poster-proxy.conf` still says
  `proxy` afterwards.

## Lessons / conventions

- **A status-code check is not enough for image hosts.** `!= 200` plus Java's
  `NEVER` policy turns every redirecting CDN into "no artwork". If a poster host
  can redirect, the client must follow.
- When only *some* posters of one form fail, suspect the failover's second
  source, not the render path. The drain's `-1` hides skipped images.
- The first retry attempt and the failure look identical from the page: a blank
  card. That is why the retry (`feat/poster-retry`) is useful but is not a
  substitute for fixing the fetch.

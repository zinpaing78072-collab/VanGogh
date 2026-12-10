# IGDB transport: surviving an answer with dead edges

## The symptom

Game queries sometimes took about five seconds and then failed, on a network
where every other host behaved. `api.igdb.com` answered with four CloudFront
addresses, and two of them never accepted a connection from here:

| Address | Result |
|---|---|
| 108.156.144.129 | connects in 0.05 s |
| 108.156.144.44 | connects in 0.04 s |
| 108.156.144.46 | never connects |
| 108.156.144.50 | never connects |

The answer is stable across lookups and identical from public resolvers, so no
resolver change helps: half of what the name returns is unreachable, and the
question is only who picks the address.

## The root cause

`java.net.http.HttpClient`, which the client used, dials **one** address per
connection. It takes the first one the resolver hands over and never tries the
second when that one stalls. With two dead edges in a four-address answer, half
the requests paid a full timeout and then failed.

Measured on 2026-12-09, five lookups of the same URL through the JDK client:
zero succeeded.

## The fix

The client now rides on OkHttp, which walks the whole address list for a name
and moves on when an edge stalls. Three settings matter:

| Setting | Value | Why |
|---|---|---|
| connect timeout | 2 s | a dead edge is abandoned quickly instead of eating the budget |
| read timeout | 10 s | unchanged from the previous request budget |
| call timeout | 12 s | the ceiling for one attempt, including the address walk |

Measured after the swap, one `trending` query through the real client:

| Route | Cold | Warm |
|---|---|---|
| `api.igdb.com` | 1.7 – 2.4 s | 0.5 – 0.75 s |

Cold still pays up to two seconds for the dead edge it tries first; every later
request reuses the connection and stays under a second. The alternative is
failing half the time.

Images go through a second OkHttp client with the same address walk and a 5 s
budget, so a dead edge costs the poster, not the grid.

## Why there is no proxy in front

A hosted relay was built first — a Cloudflare Worker, then a Netlify Function —
on the theory that one well-peered address would sidestep the dead edges. Three
findings killed it:

1. This network filters Cloudflare's free hostnames by SNI:

   | Same IP, same port | SNI | Result |
   |---|---|---|
   | 104.18.13.15:443 | `discord.com` | handshake OK, `CN=discord.com` |
   | 104.18.13.15:443 | `workers.dev` | connection reset |
   | 104.18.13.15:443 | `anything.workers.dev` | connection reset |

   `*.pages.dev` is blocked the same way, on home Wi-Fi and on a hotspot. No
   account setting lifts it.

2. The Netlify replacement had a dead edge of its own, and it failed *late*: the
   bad address accepted the TCP connection and then stalled inside the TLS
   handshake, which the 2 s connect timeout does not cover. A cold relayed
   request measured 11 s against 2 s direct.

3. Once the client walks addresses, a relay solves nothing: the app reaches
   `api.igdb.com` on its own. Infrastructure that only exists to work around a
   client bug is infrastructure to delete, so the relay is gone.

The Twitch credentials live in `ApiKeys`, overridable by `IGDB_CLIENT_ID` and
`IGDB_CLIENT_SECRET`, exactly as the other content domains do it.

## Failure behaviour

| Failure | What the app sees |
|---|---|
| every edge dead | `FetchError.Transport` after the address walk and one retry |
| IGDB rate limit | passed through, the client backs off as before |
| credentials rejected | `IllegalStateException` naming the HTTP status and body |

## Tradeoffs

- OkHttp is a dependency (about 1 MB with its Kotlin runtime). In exchange the
  app no longer fails on a partly dead DNS answer, and it keeps one pooled
  connection instead of one per request.
- A cold start can still spend two seconds on a dead edge before finding a live
  one.
- The Twitch secret ships in the build, as the TMDB key already did. Rotating it
  means an env var, not a redeploy of anything.

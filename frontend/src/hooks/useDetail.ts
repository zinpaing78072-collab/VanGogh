import { useEffect } from "react";
import { bridgeReady } from "../bridge/bridge";
import { pollDetail, pollDetailArt, pollDetailLyrics, requestDetail } from "../bridge/commands";
import { DOMAINS, itemId } from "../bridge/domains";
import {
  failDetail,
  finishDetail,
  setDetailArt,
  setDetailLyrics,
  type DetailOwner,
} from "../app/actions";
import { useStore, getState } from "../app/store";
import type { DomainKey } from "../app/types";
import { messageOf } from "../lib/format";

/**
 * Detail request lifecycle. Its own sequence, so opening a detail never
 * supersedes the browse grid (or its poster stream) and vice versa.
 *
 * The hook is mounted for the active form. It fires the request whenever the
 * visible detail is not ready — including a detail that was still loading when
 * the user left the form, which is re-requested on return — and resumes the
 * artwork drain once the detail is ready. The drains are idempotent: a
 * completed stream answers −1 at once.
 */

const DETAIL_POLL_MS = 100;
const DETAIL_ART_POLL_MS = 150;
const DETAIL_LYRICS_POLL_MS = 150;
const DETAIL_LYRICS_DEADLINE_MS = 20000;

let detailSeq = 0;
let lyricsSeq = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function cancelDetailRequests(): void {
  detailSeq += 1;
  lyricsSeq += 1;
}

async function runDetail(
  domain: DomainKey,
  item: unknown,
  seq: number,
  owner: DetailOwner
): Promise<void> {
  const info = DOMAINS[domain];
  const current = () => seq === detailSeq;

  if (!bridgeReady()) {
    failDetail(domain, "API bridge not ready yet. Please wait a moment and try again.", owner);
    return;
  }

  try {
    const generation = await requestDetail(domain, item);
    if (!current()) return;

    let reply;
    while (current()) {
      try {
        reply = await pollDetail(domain, generation);
      } catch (error) {
        if (current()) {
          failDetail(
            domain,
            "Failed to load " + info.detailNoun + " details: " + messageOf(error),
            owner
          );
        }
        return;
      }
      if (!reply || reply.status === "done") break;
      if (reply.status === "error") {
        if (current()) {
          failDetail(domain, reply.error || `Failed to load ${info.detailNoun} details.`, owner);
        }
        return;
      }
      if (reply.status === "superseded") return;
      await sleep(DETAIL_POLL_MS);
    }
    if (!current()) return;
    if (!reply || !reply.detail) {
      failDetail(domain, `Failed to load ${info.detailNoun} details.`, owner);
      return;
    }

    // Every form streams its detail artwork through the detail-art drain.
    finishDetail(domain, reply.detail, undefined, owner);
  } catch (error) {
    if (!current()) return;
    failDetail(domain, "Failed to load " + info.detailNoun + " details: " + messageOf(error), owner);
  }
}

async function runDetailArt(domain: DomainKey, seq: number): Promise<void> {
  const current = () => seq === detailSeq;

  while (current() && bridgeReady()) {
    let pending;
    try {
      pending = await pollDetailArt(domain);
    } catch {
      return;
    }
    if (pending == null || pending < 0) return;
    await sleep(DETAIL_ART_POLL_MS);
  }
}

/**
 * The lyrics drain is its own loop with its own sequence: it must not bump
 * `detailSeq`, or it would cancel the artwork stream running alongside it.
 *
 * The backend answers `found`/`notfound`/`instrumental` (or `error`) once and
 * keeps the answer readable, so a late poller never loses the lyrics. A
 * `pending` answer means the LRCLIB call is still in flight.
 */
async function runDetailLyrics(
  domain: DomainKey,
  seq: number,
  owner: DetailOwner
): Promise<void> {
  const current = () => seq === lyricsSeq;
  const deadline = Date.now() + DETAIL_LYRICS_DEADLINE_MS;

  while (current() && bridgeReady()) {
    let reply;
    try {
      reply = await pollDetailLyrics(domain);
    } catch {
      return;
    }
    if (!current() || !reply) return;
    if (reply.status !== "pending") {
      setDetailLyrics(domain, reply, owner);
      return;
    }
    if (Date.now() > deadline) {
      setDetailLyrics(
        domain,
        { status: "error", error: "The lyrics lookup timed out.", lines: [], timed: false },
        owner
      );
      return;
    }
    await sleep(DETAIL_LYRICS_POLL_MS);
  }
}

export function useDetail(domain: DomainKey): void {
  const view = useStore((state) => state.view);
  const owner: DetailOwner = useStore((state) =>
    state.view === "detail" && state.detailReturn === "home" ? "home" : "form"
  );
  const detail = useStore((state) =>
    state.view === "detail" && state.detailReturn === "home"
      ? state.home.detail
      : state.sessions[domain].detail
  );
  const identity = detail ? itemId(DOMAINS[domain], detail.item) : null;
  const nonce = detail?.nonce ?? 0;
  const status = detail?.status ?? "idle";

  useEffect(() => {
    if (view !== "detail" || !detail || detail.status === "ready") return;
    const seq = ++detailSeq;
    void runDetail(domain, detail.item, seq, owner);
    return () => {
      if (seq === detailSeq) detailSeq += 1;
    };
    // `detail.status` is deliberately not a dependency: a failed detail must
    // not retry itself in a loop, and a ready one is handled by the art effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain, view, identity, nonce, owner]);

  useEffect(() => {
    if (view !== "detail" || !detail || detail.status !== "ready") return;
    const seq = ++detailSeq;
    void runDetailArt(domain, seq);
    return () => {
      if (seq === detailSeq) detailSeq += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain, view, identity, status, owner]);

  const lyricsStatus = detail?.lyrics?.status ?? null;

  useEffect(() => {
    if (domain !== "music" || view !== "detail" || !detail || detail.status !== "ready") {
      return;
    }
    // A finished answer survives navigation; only `null` (never polled) and a
    // still-pending reply need the drain.
    if (lyricsStatus && lyricsStatus !== "pending") return;
    const seq = ++lyricsSeq;
    void runDetailLyrics(domain, seq, owner);
    return () => {
      if (seq === lyricsSeq) lyricsSeq += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain, view, identity, status, owner, lyricsStatus]);
}

/** Route one detail-art event into the right slot of the right owner. */
export function recordDetailArt(
  domain: DomainKey,
  slot: string,
  dataUri: string
): void {
  const state = getState();
  const owner: DetailOwner =
    state.view === "detail" &&
    state.detailReturn === "home" &&
    state.home.detailForm === domain
      ? "home"
      : "form";
  setDetailArt(domain, slot, dataUri, owner);
}

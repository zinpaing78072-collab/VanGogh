/**
 * One poster stream with automatic re-arms.
 *
 * A finished drain is not a finished page: the backend skips an image it could
 * not fetch, so that card keeps its placeholder with no error anywhere. The
 * retry re-arms the same stream after a backoff — `refreshHomeArt` fetches only
 * the cache misses, and `refreshLibraryArt` serves the stored posters from the
 * database — so the second attempt pays only for what failed. Two extra
 * attempts is the whole budget: a poster that fails three times stays blank
 * instead of hammering the network.
 */

/** Extra re-arms after a stream finishes with cards still blank. */
export const ART_RETRY_LIMIT = 2;

/** The wait before the first retry; every later retry doubles it. */
export const ART_RETRY_DELAY_MS = 800;

export function artRetryDelay(attempt: number, base = ART_RETRY_DELAY_MS): number {
  return base * 2 ** attempt;
}

export interface ArtStreamOptions {
  /** Arm the stream. A negative count means there is nothing left to fetch. */
  arm: () => Promise<number>;
  /** One drain step. A negative count means the stream finished. */
  poll: () => Promise<number>;
  /** A newer stream (or a hidden page) owns this surface: stop silently. */
  stale: () => boolean;
  /** How long to wait between two drain steps. */
  pollMs: number;
  /**
   * Whether a card is still blank. Omitted means "trust the arm": the next arm
   * already answers it, because a miss is exactly what makes it positive.
   */
  missing?: () => boolean;
  /** Extra re-arms; defaults to {@link ART_RETRY_LIMIT}. */
  retries?: number;
  /** Injected by tests, so the backoff needs no fake timers. */
  wait?: (attempt: number) => Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Drain a poster stream, re-arming it while cards stay blank. */
export async function streamArt(options: ArtStreamOptions): Promise<void> {
  const { arm, poll, stale, pollMs } = options;
  const retries = options.retries ?? ART_RETRY_LIMIT;
  const wait = options.wait ?? ((attempt: number) => sleep(artRetryDelay(attempt)));

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      if ((await arm()) < 0) return;
      while (!stale()) {
        if ((await poll()) < 0) break;
        await sleep(pollMs);
      }
    } catch {
      // No bridge or a dead stream: the cards keep their placeholders.
      return;
    }
    if (stale()) return;
    if (options.missing && !options.missing()) return;
    if (attempt === retries) return;
    await wait(attempt);
    if (stale()) return;
  }
}

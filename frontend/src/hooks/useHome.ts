import { useEffect } from "react";
import { bridgeReady } from "../bridge/bridge";
import {
  loadHomeSet,
  loadLlmSettings,
  pollArt,
  pollBrowse,
  pollHomeArt,
  refreshArt,
  refreshHomeArt,
  requestBrowse,
  saveHomeSet,
} from "../bridge/commands";
import {
  closeHomeDetail,
  failHomeRow,
  failHomeSet,
  finishHomeRow,
  finishHomeSet,
  setHomeBusy,
  setHomeNotice,
  startHomeLoad,
  startHomeRow,
  startHomeSearch,
  staleHomeRow,
} from "../app/actions";
import { switchHome } from "../app/navigation";
import { getState, useStore } from "../app/store";
import type { DomainKey, HomeSeed, QueryKind } from "../app/types";
import type { HomeSet, HomeSnapshot } from "../bridge/types";
import { DOMAINS, itemId } from "../bridge/domains";
import { messageOf } from "../lib/format";
import { streamArt } from "../lib/artStream";

/**
 * Home lifecycle: the cached set on launch, four independent row loads, and
 * the silent background print.
 *
 * Home never reuses `loadContent`: that bumps the page-wide `requestSeq` /
 * `posterSeq`, sets `activeDomain` and `view: "browse"`, and scrolls to top.
 * Four Home rows must not cancel each other, and leaving Home must not cancel
 * them, so every row owns its own counters here.
 */

const DATA_POLL_MS = 100;
const ART_POLL_MS = 150;

const ORDER: DomainKey[] = ["movie", "music", "book", "game"];

let setLoaded = false;
let homeArtSeq = 0;
const rowSeq: Record<DomainKey, number> = { movie: 0, music: 0, book: 0, game: 0 };
const rowArtSeq: Record<DomainKey, number> = { movie: 0, music: 0, book: 0, game: 0 };

let printing = false;
let printSeq = 0;
let launchPrintTried = false;
let surpriseQueued = false;
let lastPrint: HomeSnapshot | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Read the cached set once and stream its artwork. */
export async function loadHome(): Promise<void> {
  if (setLoaded) return;
  setLoaded = true;
  startHomeLoad();

  if (!bridgeReady()) {
    failHomeSet("The app bridge is not ready yet. Please try again.");
    return;
  }

  try {
    const snapshot = await loadHomeSet();
    if (!snapshot) {
      failHomeSet("No Home set is available.");
      return;
    }
    // The cached images ride with the set, so the first paint is complete;
    // only cards with no entry stream in afterwards.
    finishHomeSet(snapshot.set, snapshot.art);
    void drainHomeArt();
  } catch (error) {
    failHomeSet("Could not load Home: " + messageOf(error));
  }
}

/** Retry the set read after a failed launch read. */
export function retryHomeLoad(): void {
  setLoaded = false;
  void loadHome();
}

async function drainHomeArt(): Promise<void> {
  const seq = ++homeArtSeq;
  // A completed stream can still leave cards blank: the backend skips the
  // images it could not fetch, so re-arm it and fetch only those misses. The
  // arm names the set on screen: a Surprise print may save the next one
  // while this drain is still running.
  await streamArt({
    arm: () => refreshHomeArt(getState().home.builtAt),
    poll: pollHomeArt,
    stale: () => seq !== homeArtSeq,
    pollMs: ART_POLL_MS,
  });
}

// ------------------------------------------------------------------ a search

/** The header's Home submit: four loads with one query and kind. */
export function homeSearch(query: string, kind: QueryKind): void {
  printSeq += 1;
  surpriseQueued = false;
  if (typeof window !== "undefined") window.scrollTo(0, 0);
  startHomeSearch(query, kind);
  ORDER.forEach((form) => void loadHomeRow(form));
}

export async function loadHomeRow(form: DomainKey): Promise<void> {
  const seq = ++rowSeq[form];
  // Start the artwork drain over: a stream that is still retrying must not
  // poll the posters of this request.
  rowArtSeq[form] += 1;
  startHomeRow(form);

  if (!bridgeReady()) {
    failHomeRow(form, "The app bridge is not ready yet. Please try again.");
    return;
  }

  const { home } = getState();
  const current = () => seq === rowSeq[form];

  try {
    const generation = await requestBrowse(form, home.kind, home.query, false);
    if (!current()) return;

    let reply;
    while (current()) {
      try {
        reply = await pollBrowse(form, generation);
      } catch (error) {
        if (current()) failHomeRow(form, "Could not load " + DOMAINS[form].label + ": " + messageOf(error));
        return;
      }
      if (!reply || reply.status === "done") break;
      if (reply.status === "error") {
        if (current()) failHomeRow(form, reply.error || "Could not load " + DOMAINS[form].label + ".");
        return;
      }
      if (reply.status === "superseded") {
        // A newer request for this form won. Keep the row, offer Retry.
        if (current()) staleHomeRow(form);
        return;
      }
      await sleep(DATA_POLL_MS);
    }
    if (!current() || !reply) return;

    finishHomeRow(form, reply.items ?? []);
    void drainRowArt(form);
  } catch (error) {
    if (current()) failHomeRow(form, "Could not load " + DOMAINS[form].label + ": " + messageOf(error));
  }
}

/** Retry one row with the query and kind the row was last asked for. */
export function retryHomeRow(form: DomainKey): void {
  void loadHomeRow(form);
}

/**
 * Home rows stream the form's own poster drain. Each row has its own counter,
 * so four rows polling four forms cannot cancel each other (the browse grid's
 * single `posterSeq` is why it cannot be reused).
 *
 * A row's posters ride the content request, so a finished drain can still leave
 * a card blank. `refreshArt` re-arms only that request's failed images — never
 * the search or the recommendation — and the store's own rows decide whether
 * anything is still missing.
 */
async function drainRowArt(form: DomainKey): Promise<void> {
  const seq = ++rowArtSeq[form];
  await streamArt({
    arm: () => refreshArt(form),
    poll: () => pollArt(form),
    stale: () => seq !== rowArtSeq[form] || !bridgeReady(),
    pollMs: ART_POLL_MS,
    missing: () => rowArtMissing(form),
  });
}

/** A shown card with a real poster URL but no artwork yet: a retry's reason. */
export function rowArtMissing(form: DomainKey): boolean {
  const { home } = getState();
  const row = home.rows[form];
  if (row.status !== "ready") return false;
  const domain = DOMAINS[form];
  return row.items.some((item) => {
    const record = item as Record<string, unknown>;
    const id = itemId(domain, item);
    const url = String(record.posterUrl ?? record.coverUrl ?? "");
    return id !== "" && url !== "" && !home.art[`${form}:${id}`];
  });
}

// -------------------------------------------------------------------- print

function shuffle<T>(items: T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const swap = copy[i] as T;
    copy[i] = copy[j] as T;
    copy[j] = swap;
  }
  return copy;
}

/** Up to three seeds, preferring distinct forms; one or two saves are fine. */
function drawSeeds(): HomeSeed[] {
  const pool = shuffle(getState().library.items);
  const seeds: HomeSeed[] = [];
  const usedForms = new Set<string>();
  for (const item of pool) {
    if (seeds.length >= 3) break;
    if (usedForms.has(item.form)) continue;
    usedForms.add(item.form);
    seeds.push({ form: item.form, title: item.title, sub: item.creator });
  }
  for (const item of pool) {
    if (seeds.length >= 3) break;
    if (seeds.some((seed) => seed.title === item.title)) continue;
    seeds.push({ form: item.form, title: item.title, sub: item.creator });
  }
  return seeds;
}

/**
 * The query the four `recommend` requests carry. The prompt already frames it
 * ("… someone who likes <query> should watch"), so this is just the seeds:
 * title, creator and form, nothing else.
 */
function profileText(seeds: HomeSeed[]): string {
  return seeds
    .map((seed) => {
      const label = DOMAINS[seed.form].label;
      return seed.sub ? `${seed.title} by ${seed.sub} (${label})` : `${seed.title} (${label})`;
    })
    .join("; ");
}

async function waitForLibrary(): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const status = getState().library.status;
    if (status === "ready" || status === "error") return;
    await sleep(50);
  }
}

async function printRow(
  form: DomainKey,
  profile: string,
  token: number
): Promise<unknown[] | null> {
  if (token !== printSeq) return null;
  // Foreground wins: a form that is already loading keeps its request.
  if (getState().sessions[form].browse.status === "loading") return null;

  try {
    const generation = await requestBrowse(form, "recommend", profile, false);
    if (token !== printSeq) return null;

    let reply;
    while (token === printSeq) {
      reply = await pollBrowse(form, generation);
      if (!reply || reply.status === "done") break;
      if (reply.status === "error" || reply.status === "superseded") return null;
      await sleep(DATA_POLL_MS);
    }
    if (token !== printSeq || !reply || reply.status !== "done") return null;
    return reply.items ?? [];
  } catch {
    return null;
  }
}

async function runPrint(source: "launch" | "surprise"): Promise<void> {
  if (printing) return;
  printing = true;
  const token = ++printSeq;
  let next: HomeSnapshot | null = null;

  try {
    await waitForLibrary();
    const settings = await loadLlmSettings();
    if (token !== printSeq) return;

    if (!settings.hasApiKey) {
      if (source === "surprise") {
        setHomeNotice("Surprise picks need an AI key — open Settings");
      }
      return;
    }

    const items = getState().library.items;
    if (items.length === 0) {
      if (source === "surprise") setHomeNotice("Save a few things first.");
      return;
    }

    const seeds = drawSeeds();
    const profile = profileText(seeds);
    const results = await Promise.all(ORDER.map((form) => printRow(form, profile, token)));
    if (token !== printSeq) return;

    // All four rows or nothing: a failed or superseded round writes no set.
    if (results.some((row) => row === null)) {
      if (source === "surprise") {
        setHomeNotice("Couldn't make a new set — press Surprise to try again.");
      }
      return;
    }

    const set: HomeSet = {
      version: 1,
      builtAt: new Date().toISOString(),
      seeds,
      rows: {
        movie: results[0] ?? [],
        music: results[1] ?? [],
        book: results[2] ?? [],
        game: results[3] ?? [],
      },
    };

    const reply = await saveHomeSet(set);
    if (token !== printSeq) return;
    if (reply.status !== "ok") {
      if (source === "surprise") {
        setHomeNotice(reply.error || "Couldn't make a new set — press Surprise to try again.");
      }
      return;
    }
    lastPrint = { set, art: reply.art ?? {} };
    if (surpriseQueued) next = lastPrint;
  } catch {
    if (source === "surprise") {
      setHomeNotice("Couldn't make a new set — press Surprise to try again.");
    }
  } finally {
    printing = false;
    if (surpriseQueued && !next) {
      // A press that arrived after a failed round still gets its line, not a
      // permanently busy page.
      surpriseQueued = false;
      setHomeBusy(false);
    }
  }

  // The print that the press was waiting for landed: show it, then start the
  // next one. Starting here (after `printing` is false) is what makes the
  // second print actually run.
  if (next) {
    surpriseQueued = false;
    setHomeBusy(false);
    revealSet(next);
    void runPrint("surprise");
  }
}

function revealSet(snapshot: HomeSnapshot): void {
  finishHomeSet(snapshot.set, snapshot.art);
  void drainHomeArt();
}

/** Surprise: reveal the prepared set, then start the next print. */
export async function surprise(): Promise<void> {
  switchHome();
  if (getState().view === "detail") closeHomeDetail();

  if (printing) {
    // A press while a print is in flight: four skeletons until it lands.
    surpriseQueued = true;
    setHomeBusy(true);
    return;
  }

  setHomeNotice("");

  // A prepared set exists (the last successful print, or the stored file).
  const prepared = lastPrint ?? (await loadHomeSet());
  if (prepared) revealSet(prepared);

  await runPrint("surprise");
}

/**
 * Launch bootstrap: read the set after first paint, then start one silent
 * print once the library is known. No key or no saves means no print and no
 * disclosure — the Surprise press owns the explanation.
 */
export function useHome(): void {
  useEffect(() => {
    void loadHome();
  }, []);

  const homeStatus = useStore((state) => state.home.status);
  const libraryStatus = useStore((state) => state.library.status);

  useEffect(() => {
    if (launchPrintTried) return;
    if (homeStatus !== "ready" || libraryStatus !== "ready") return;
    launchPrintTried = true;
    void runPrint("launch");
  }, [homeStatus, libraryStatus]);
}

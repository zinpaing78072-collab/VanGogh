import { useEffect } from "react";
import { bridgeReady } from "../bridge/bridge";
import {
  loadSavedSearches,
  pollArt,
  pollBrowse,
  requestBrowse,
  saveSavedSearch,
} from "../bridge/commands";
import {
  failSearches,
  finishSearches,
  replaceSavedSearches,
  setSearchesNotice,
  setSearchesUpdating,
  startSearchesLoad,
} from "../app/actions";
import type { DomainKey, QueryKind, SavedSearch } from "../app/types";
import type { SavedSearchDraft, SearchScope } from "../bridge/types";
import { DOMAINS } from "../bridge/domains";
import { cardKey, formsForScope, shelfCards } from "../lib/savedSearch";
import { messageOf } from "../lib/format";

/**
 * My Searches: one list read at launch, the save/replace write, and the
 * re-run that refreshes a saved set in place.
 *
 * Saving freezes what the page already shows — no query runs. Updating is the
 * only path that goes back to the network: it asks each form in scope for a
 * fresh generation and captures the posters those generations stream, without
 * touching the grid or Home sessions that are still parked behind the page.
 */

const DATA_POLL_MS = 100;
const ART_POLL_MS = 150;

/**
 * Poster capture for a re-run. The artwork events arrive on the page's four
 * form subscriptions; while this map is non-null every event is recorded under
 * its saved key, then the update merges the captures with the entry's old art.
 */
let capture: Record<string, string> | null = null;

/** The newest re-run owns the capture map; a newer one supersedes it. */
let updateSeq = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Called from the page's poster subscriptions while an update is running. */
export function captureSavedSearchArt(form: DomainKey, id: string, dataUri: string): void {
  if (!capture || !dataUri) return;
  capture[`${form}:${id}`] = dataUri;
}

/** Read the saved list once per page load. */
export function useSavedSearches(): void {
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      startSearchesLoad();
      try {
        const reply = await loadSavedSearches();
        if (cancelled) return;
        if (reply.status === "ok") finishSearches(reply.entries ?? []);
        else failSearches(reply.error || "Could not load saved searches.");
      } catch (error) {
        if (!cancelled) failSearches("Could not load saved searches: " + messageOf(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}

/** What the Save dialog sends, and what an update re-freezes. */
export interface SaveSearchInput {
  id?: string | null;
  name: string;
  query: string;
  scope: SearchScope;
  kind: QueryKind;
  shelves: Record<string, unknown[]>;
  art: Record<string, string>;
  /** The duplicate dialog's Replace answer. */
  replace?: boolean;
}

export type SaveSearchOutcome =
  | { status: "ok"; entry: SavedSearch }
  | { status: "duplicate" }
  | { status: "error"; error: string };

function entryFor(entries: SavedSearch[], input: SaveSearchInput): SavedSearch | null {
  if (input.id) {
    const byId = entries.find((entry) => entry.id === input.id);
    if (byId) return byId;
  }
  const name = input.name.trim().toLowerCase();
  return entries.find((entry) => entry.name.trim().toLowerCase() === name) ?? null;
}

/** One write: the reply carries the whole list, exactly like the library's. */
export async function saveSearchEntry(input: SaveSearchInput): Promise<SaveSearchOutcome> {
  const draft: SavedSearchDraft = {
    id: input.id ?? null,
    name: input.name,
    query: input.query,
    scope: input.scope,
    kind: input.kind,
    shelves: input.shelves,
    art: input.art,
    replace: input.replace ?? false,
  };

  try {
    const reply = await saveSavedSearch(draft);
    if (reply.status === "ok") {
      const entries = reply.entries ?? [];
      replaceSavedSearches(entries);
      const entry = entryFor(entries, input);
      return entry
        ? { status: "ok", entry }
        : { status: "error", error: "Saved, but the list did not come back." };
    }
    if (reply.status === "duplicate") return { status: "duplicate" };
    return { status: "error", error: reply.error || "Could not save this search." };
  } catch (error) {
    return { status: "error", error: messageOf(error) };
  }
}

/** One form's fresh generation, drained to its cards. */
async function rerunForm(
  form: DomainKey,
  kind: QueryKind,
  query: string,
  seq: number
): Promise<unknown[]> {
  const generation = await requestBrowse(form, kind, query, false);
  if (seq !== updateSeq) return [];

  let items: unknown[];
  for (;;) {
    if (seq !== updateSeq) return [];
    let reply;
    try {
      reply = await pollBrowse(form, generation);
    } catch (error) {
      throw new Error(`${DOMAINS[form].label}: ${messageOf(error)}`, { cause: error });
    }
    if (!reply || reply.status === "done") {
      items = reply?.items ?? [];
      break;
    }
    if (reply.status === "error") {
      throw new Error(reply.error || `Could not load ${DOMAINS[form].label}.`);
    }
    if (reply.status === "superseded") {
      throw new Error(`${DOMAINS[form].label} was superseded by another load.`);
    }
    await sleep(DATA_POLL_MS);
  }

  // The poster drain runs to completion so every capture is in the map before
  // the entry is written. A stale update leaves the loop and writes nothing.
  while (seq === updateSeq && bridgeReady()) {
    let pending;
    try {
      pending = await pollArt(form);
    } catch {
      break;
    }
    if (pending == null || pending < 0) break;
    await sleep(ART_POLL_MS);
  }

  return items;
}

/**
 * Re-run an entry's query and merge fresh cards in front of the saved shelves.
 *
 * Cards the entry already holds are never removed: each form's brand-new
 * results go to the front, then the saved cards follow in their existing
 * order. The entry's id and savedAt stay. All forms in scope must answer: a
 * partial round would silently invent an empty shelf, so a failure leaves the
 * saved set exactly as it was and reports above the page.
 */
export async function rerunSavedSearch(entry: SavedSearch): Promise<SaveSearchOutcome> {
  if (!bridgeReady()) {
    setSearchesNotice("The app bridge is not ready yet. Please try again.");
    return { status: "error", error: "The app bridge is not ready yet." };
  }

  const seq = ++updateSeq;
  capture = {};
  setSearchesUpdating(true);
  setSearchesNotice("");

  try {
    const forms = formsForScope(entry.scope);
    const results = await Promise.all(
      forms.map((form) => rerunForm(form, entry.kind, entry.query, seq))
    );
    if (seq !== updateSeq) return { status: "error", error: "Update superseded." };

    const shelves: Record<string, unknown[]> = {};
    let added = 0;
    forms.forEach((form, index) => {
      const existing = shelfCards(entry.shelves, form);
      const seen = new Set(existing.map((item) => cardKey(form, item)));
      const fresh: unknown[] = [];
      for (const item of results[index] ?? []) {
        const key = cardKey(form, item);
        if (seen.has(key)) continue;
        seen.add(key);
        fresh.push(item);
      }
      added += fresh.length;
      shelves[form] = [...fresh, ...existing];
    });

    // Keep an old poster for a card that came back without a fresh one: the
    // same item is still in the set, and a frozen image beats a placeholder.
    const art: Record<string, string> = {};
    const fresh = capture ?? {};
    forms.forEach((form) => {
      for (const item of shelves[form] ?? []) {
        const key = cardKey(form, item);
        const uri = fresh[key] ?? entry.art[key];
        if (uri) art[key] = uri;
      }
    });

    const outcome = await saveSearchEntry({
      id: entry.id,
      name: entry.name,
      query: entry.query,
      scope: entry.scope,
      kind: entry.kind,
      shelves,
      art,
      replace: true,
    });

    if (outcome.status === "ok") {
      const cards = `${added} new ${added === 1 ? "card" : "cards"}.`;
      setSearchesNotice(added === 0 ? "No new cards this time." : `Added ${cards}`);
    } else if (outcome.status === "duplicate") {
      setSearchesNotice("A saved search already uses this name.");
    } else {
      setSearchesNotice(outcome.error);
    }
    return outcome;
  } catch (error) {
    const message = "Could not update results: " + messageOf(error);
    setSearchesNotice(message);
    return { status: "error", error: message };
  } finally {
    if (seq === updateSeq) {
      capture = null;
      setSearchesUpdating(false);
    }
  }
}

/** Test seam: forget the loaded flag and the in-flight capture. */
export function resetSavedSearchArtCapture(): void {
  capture = null;
  updateSeq += 1;
}

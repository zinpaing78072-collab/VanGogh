import type { AppState, DomainKey, QueryKind, SavedSearch } from "../app/types";
import type { SearchScope } from "../bridge/types";
import { DOMAINS, itemId } from "../bridge/domains";

/**
 * Helpers for My Searches: the forms a scope covers, the cards and art a
 * snapshot carries, and the human labels both views print.
 *
 * A saved set is frozen page JSON: the same card objects the grid or rail
 * painted, one array per form, plus the images keyed `form:sourceId`. Nothing
 * here fetches; these are pure reads over the store and one entry.
 */

export const ALL_FORMS: DomainKey[] = ["movie", "music", "book", "game"];

export function formsForScope(scope: SearchScope): DomainKey[] {
  return scope === "home" ? ALL_FORMS : [scope];
}

/** "Home · four shelves" / "Movies tab · one shelf". */
export function scopeLabel(scope: SearchScope): string {
  return scope === "home" ? "Home · four shelves" : `${DOMAINS[scope].label} tab · one shelf`;
}

/** "4 shelves" / "1 shelf", for the list row's chips. */
export function scopeShort(scope: SearchScope): string {
  return scope === "home" ? "4 shelves" : "1 shelf";
}

/** Trimmed, case-insensitive substring match on saved search names. */
export function filterSavedSearches(entries: SavedSearch[], nameFilter: string): SavedSearch[] {
  const needle = nameFilter.trim().toLowerCase();
  if (needle === "") return entries;
  return entries.filter((entry) => entry.name.trim().toLowerCase().includes(needle));
}

/** The artwork key: the backend stores posters by `form:sourceId`. */
export function cardKey(form: DomainKey, item: unknown): string {
  return `${form}:${itemId(DOMAINS[form], item)}`;
}

/** One shelf's cards, tolerating a stored array that a hand edit broke. */
export function shelfCards(shelves: Record<string, unknown[]>, form: DomainKey): unknown[] {
  const cards = shelves[form];
  return Array.isArray(cards) ? cards : [];
}

/** The forms that actually carry cards: a saved shelf may be a real empty answer. */
export function shownForms(shelves: Record<string, unknown[]>): DomainKey[] {
  return ALL_FORMS.filter((form) => shelfCards(shelves, form).length > 0);
}

export function cardCount(shelves: Record<string, unknown[]>): number {
  return ALL_FORMS.reduce((sum, form) => sum + shelfCards(shelves, form).length, 0);
}

/** The first card of each non-empty shelf, for the list row's thumbnails. */
export function firstCards(entry: SavedSearch): { form: DomainKey; item: unknown; art?: string }[] {
  return shownForms(entry.shelves).map((form) => {
    const item = shelfCards(entry.shelves, form)[0];
    return { form, item, art: entry.art[cardKey(form, item)] };
  });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * "Saved today" is a calendar-day answer, not an hours answer: a save at 11pm
 * still reads "yesterday" the next morning.
 */
export function savedLabel(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (!iso || Number.isNaN(then.getTime())) return "";
  const days = Math.max(0, Math.round((startOfDay(now) - startOfDay(then)) / 86400000));
  if (days === 0) return "Saved today";
  if (days === 1) return "Saved yesterday";
  if (days < 7) return `Saved ${days} days ago`;
  return `Saved ${then.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

/** What one Update run writes back: merged shelves, frozen art + new captures. */
export interface SavedSearchMerge {
  shelves: Record<string, unknown[]>;
  art: Record<string, string>;
  added: number;
}

/**
 * Merge a fresh re-run into a saved entry. Cards already in the set are kept
 * exactly as saved, including their order, metadata and artwork; genuinely new
 * cards go to the front in returned order with the artwork they streamed.
 */
export function mergeSavedSearchRun(
  entry: Pick<SavedSearch, "shelves" | "art">,
  forms: DomainKey[],
  results: unknown[][],
  capturedArt: Record<string, string>
): SavedSearchMerge {
  const shelves: Record<string, unknown[]> = {};
  const art: Record<string, string> = { ...entry.art };
  let added = 0;

  forms.forEach((form, index) => {
    const existing = shelfCards(entry.shelves, form);
    const seen = new Set(existing.map((item) => cardKey(form, item)));
    const fresh: unknown[] = [];
    const freshKeys: string[] = [];
    for (const item of results[index] ?? []) {
      const key = cardKey(form, item);
      if (seen.has(key)) continue;
      seen.add(key);
      fresh.push(item);
      freshKeys.push(key);
    }
    added += fresh.length;
    shelves[form] = [...fresh, ...existing];
    for (const key of freshKeys) {
      const uri = capturedArt[key];
      if (uri) art[key] = uri;
    }
  });

  return { shelves, art, added };
}

/** What a Save action freezes: the shelves and art the page is showing now. */
export interface ResultSnapshot {
  scope: SearchScope;
  kind: QueryKind;
  query: string;
  shelves: Record<string, unknown[]>;
  art: Record<string, string>;
  /** Total cards across the shelves in scope. */
  cards: number;
  /** True when every shelf in scope has an answer (no skeleton, no error). */
  ready: boolean;
}

function homeSnapshot(state: AppState): ResultSnapshot {
  const shelves: Record<string, unknown[]> = {};
  const art: Record<string, string> = {};
  let cards = 0;
  let ready = state.home.status === "ready";

  for (const form of ALL_FORMS) {
    const row = state.home.rows[form];
    if (row.status !== "ready") ready = false;
    const items = row.items;
    shelves[form] = items;
    cards += items.length;
    for (const item of items) {
      const key = cardKey(form, item);
      const uri = state.home.art[key];
      if (uri) art[key] = uri;
    }
  }

  return {
    scope: "home",
    kind: state.home.kind,
    query: state.home.query,
    shelves,
    art,
    cards,
    ready,
  };
}

function browseSnapshot(state: AppState, form: DomainKey): ResultSnapshot {
  const browse = state.sessions[form].browse;
  const items = browse.items as unknown[];
  const art: Record<string, string> = {};

  for (const item of items) {
    const key = cardKey(form, item);
    const uri = browse.artwork[itemId(DOMAINS[form], item)];
    if (uri) art[key] = uri;
  }

  return {
    scope: form,
    kind: browse.kind,
    query: browse.query,
    shelves: { [form]: items },
    art,
    cards: items.length,
    ready: browse.status === "ready",
  };
}

/** One scope's snapshot, for a Save button that is mounted on that page. */
export function snapshotOf(state: AppState, scope: SearchScope): ResultSnapshot {
  return scope === "home" ? homeSnapshot(state) : browseSnapshot(state, scope);
}

/** The name field's start: the query itself, or what the set actually is. */
export function savePrefill(snapshot: ResultSnapshot): string {
  const query = snapshot.query.trim();
  return query === "" ? "Trending now" : query;
}

/** The query a re-run sends for this entry. A blank cached set means trending. */
export function rerunQuery(entry: SavedSearch): string {
  return entry.query.trim();
}

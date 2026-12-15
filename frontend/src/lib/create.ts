import type {
  CreateConcept,
  CreateKind,
  CreateLanguage,
  CreateSeedRef,
} from "../app/types";
import type { SaveDraft } from "../bridge/types";

/** The five fixed templates, in shelf order. Mirrors vangogh/create/ConceptKind.java. */
export interface CreateKindMeta {
  id: CreateKind;
  label: string;
  plural: string;
  folder: string;
  fields: string[];
  icon: string;
}

export const CREATE_KINDS: CreateKindMeta[] = [
  {
    id: "world",
    label: "World",
    plural: "Worlds",
    folder: "worlds",
    fields: ["Rule one", "Rule two", "Rule three", "Tension", "Key place"],
    icon: "globe",
  },
  {
    id: "faction",
    label: "Faction",
    plural: "Factions",
    folder: "factions",
    fields: ["Creed", "Method", "Leverage", "Weakness"],
    icon: "users",
  },
  {
    id: "character",
    label: "Character",
    plural: "Characters",
    folder: "characters",
    fields: ["Role", "Want", "Need", "Wound", "Voice"],
    icon: "user",
  },
  {
    id: "storyline",
    label: "Storyline",
    plural: "Storylines",
    folder: "storylines",
    fields: ["Premise", "Beat 1", "Beat 2", "Beat 3", "Beat 4", "Beat 5", "Turn"],
    icon: "route",
  },
  {
    id: "conflict",
    label: "Conflict",
    plural: "Conflicts",
    folder: "conflicts",
    fields: ["Sides", "Stakes", "Flashpoint"],
    icon: "bolt",
  },
];

/**
 * The concept languages, in the order the run sheet offers them; mirrors
 * vangogh/create/ConceptLanguage.java. Labels and titles stay English either
 * way — only the prose and the field values follow this.
 */
export const CREATE_LANGUAGES: { id: CreateLanguage; label: string }[] = [
  { id: "en", label: "English" },
  { id: "my", label: "မြန်မာ" },
];

/** The label for a concept's prose language; unknown falls back to English. */
export function languageLabel(id: string): string {
  return CREATE_LANGUAGES.find((language) => language.id === id)?.label ?? "English";
}

const BY_ID = new Map(CREATE_KINDS.map((kind) => [kind.id, kind]));

export function kindMeta(id: string): CreateKindMeta {
  return BY_ID.get(id as CreateKind) ?? CREATE_KINDS[0]!;
}

/** One line under a seed chip: what kind of thing fed this run. */
export function seedMeta(seed: CreateSeedRef): string {
  if (seed.form === "typed") return "Typed seed";
  if (seed.form === "concept") return `Concept · ${kindMeta(seed.meta).label}`;
  const label = seed.form.charAt(0).toUpperCase() + seed.form.slice(1);
  return seed.year > 0 ? `${label} · ${seed.year}` : label;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** A frontmatter timestamp as a compact, human date. */
export function dateLabel(iso: string): string {
  if (!iso) return "unknown";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Epoch millis as "just now", "12 min ago", "3 h ago", "4 d ago". */
export function relativeTime(epochMs: number): string {
  if (!epochMs) return "not yet";
  const minutes = Math.round((Date.now() - epochMs) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/** A raw fallback file: no recognised labels, so the body is the editable unit. */
export function isRawConcept(concept: CreateConcept): boolean {
  return concept.fields.length === 0 && concept.raw.trim().length > 0;
}

/** The whole artifact as one save unit. Empty fields and paragraphs are dropped. */
export function saveDraftFrom(concept: CreateConcept, force = false): SaveDraft {
  const raw = isRawConcept(concept) ? concept.raw : "";
  return {
    path: concept.path,
    title: concept.title,
    fields: concept.fields
      .filter((field) => field.value.trim().length > 0)
      .map((field) => ({ label: field.label, value: field.value })),
    prose: concept.prose
      .map((paragraph) => paragraph.trim())
      .filter((paragraph) => paragraph.length > 0),
    raw,
    expectedModified: force ? 0 : concept.modified,
    force,
  };
}

/**
 * The last segment of a folder path, for a header that has to stay one line.
 * Both separators are accepted so a Windows path reads the same as a POSIX one;
 * the full path still travels in the element's tooltip.
 */
export function folderName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  if (!trimmed) return path;
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return cut >= 0 ? trimmed.slice(cut + 1) : trimmed;
}

export const SEED_FILTERS: { id: "all" | "movie" | "music" | "book" | "game"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "movie", label: "Movies" },
  { id: "music", label: "Music" },
  { id: "book", label: "Books" },
  { id: "game", label: "Games" },
];

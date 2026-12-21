import type {
  Book,
  BookDetail,
  Collection,
  Game,
  GameDetail,
  LibraryDraft,
  LibraryForm,
  LibraryItem,
  Movie,
  MovieDetail,
  Song,
  SongDetail,
} from "../bridge/types";

/**
 * Source record → My Lists row.
 *
 * A save starts either on a detail page or from a card's bookmark in the
 * browse grid. The detail mappers carry the director, developer, album and page
 * count the cards do not; the card mappers fill only what the grid knows and
 * leave the rest empty rather than inventing it. Every field the queue paints
 * is derived from the source record.
 */

export function libraryKey(form: LibraryForm, id: string): string {
  return `${form}:${id}`;
}

export function itemKey(item: LibraryItem): string {
  return libraryKey(item.form, item.id);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function oneLine(value: unknown): string {
  return text(value).replace(/\s+/g, " ");
}

function joinMeta(parts: Array<string | number | null | undefined>): string {
  return parts
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}

function runtimeLabel(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours > 0 ? `${hours}h ${rest}m` : `${rest}m`;
}

function scoreLabel(rating: number): string {
  return Number.isFinite(rating) && rating > 0 ? Number(rating).toFixed(1) : "";
}

function directorOf(detail: MovieDetail): string {
  const fact = (detail.facts || []).find((entry) => entry.label === "Director");
  return oneLine(fact?.value);
}

export function movieDraft(detail: MovieDetail): LibraryDraft {
  return {
    id: String(detail.id),
    form: "movie",
    title: oneLine(detail.title) || "Untitled film",
    creator: directorOf(detail),
    year: detail.year,
    meta: joinMeta([(detail.genres || [])[0], runtimeLabel(detail.runtimeMinutes)]),
    rating: scoreLabel(detail.rating),
    artUrl: text(detail.posterUrl),
    overview: oneLine(detail.overview),
  };
}

export function gameDraft(detail: GameDetail): LibraryDraft {
  return {
    id: String(detail.id),
    form: "game",
    title: oneLine(detail.title) || "Untitled game",
    creator: oneLine((detail.developers || [])[0] || (detail.publishers || [])[0]),
    year: detail.year,
    meta: joinMeta([(detail.genres || []).slice(0, 2).join(" · ")]),
    rating: text(detail.rating),
    artUrl: text(detail.boxartUrl),
    overview: oneLine(detail.overview),
  };
}

export function songDraft(detail: SongDetail): LibraryDraft {
  return {
    id: String(detail.id),
    form: "music",
    title: oneLine(detail.title) || "Untitled song",
    creator: oneLine(detail.artist),
    year: detail.year,
    meta: oneLine(detail.album) || "Song",
    rating: "",
    artUrl: text(detail.artUrl),
    overview: oneLine(detail.about),
  };
}

export function bookDraft(detail: BookDetail): LibraryDraft {
  return {
    id: detail.workKey,
    form: "book",
    title: oneLine(detail.title) || "Untitled book",
    creator: oneLine(detail.author?.name),
    year: detail.year,
    meta: detail.pages > 0 ? `${detail.pages} pages` : oneLine((detail.subjects || [])[0]),
    rating: scoreLabel(detail.rating),
    artUrl: text(detail.coverUrl),
    overview: oneLine(detail.description),
  };
}

// ------------------------------------------------------- browse card → row

/** The grid's movie card: no director, so `creator` stays empty. */
export function movieCardDraft(movie: Movie): LibraryDraft {
  return {
    id: String(movie.id),
    form: "movie",
    title: oneLine(movie.title) || "Untitled film",
    creator: "",
    year: Number(movie.year) || 0,
    meta: oneLine(movie.genre),
    rating: scoreLabel(Number(movie.rating)),
    artUrl: text(movie.posterUrl),
    overview: oneLine(movie.overview),
  };
}

export function gameCardDraft(game: Game): LibraryDraft {
  return {
    id: String(game.id),
    form: "game",
    title: oneLine(game.game_title) || "Untitled game",
    creator: "",
    year: Number(String(game.release_date || "").slice(0, 4)) || 0,
    meta: oneLine(game.genre),
    rating: oneLine(game.ageRating),
    artUrl: text(game.posterUrl),
    overview: oneLine(game.overview),
  };
}

export function songCardDraft(song: Song): LibraryDraft {
  return {
    id: String(song.id),
    form: "music",
    title: oneLine(song.title) || "Untitled song",
    creator: oneLine(song.artist),
    year: Number(song.year) || 0,
    meta: joinMeta([oneLine(song.primaryType), oneLine(song.genre)]),
    rating: "",
    artUrl: text(song.posterUrl),
    overview: "",
  };
}

export function bookCardDraft(book: Book): LibraryDraft {
  return {
    id: book.workKey,
    form: "book",
    title: oneLine(book.title) || "Untitled book",
    creator: oneLine(book.author),
    year: Number(book.year) || 0,
    meta: book.pages > 0 ? `${book.pages} pages` : oneLine(book.subjects),
    rating: scoreLabel(Number(book.rating)),
    artUrl: text(book.coverUrl),
    overview: oneLine(book.firstSentence),
  };
}

/** Newest first, then title — the queue's order. */
export function sortBySaved(items: LibraryItem[]): LibraryItem[] {
  return [...items].sort(
    (a, b) => b.savedAt.localeCompare(a.savedAt) || a.title.localeCompare(b.title)
  );
}

/** "Saved 24 Nov" — the queue's footer stamp. */
export function shortSaved(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export const STATUS_LABELS: Record<LibraryItem["status"], string> = {
  want: "Want to",
  progress: "In progress",
  done: "Finished",
};

/** The advance action's cycle: want → progress → done → want. */
export function nextStatus(status: LibraryItem["status"]): LibraryItem["status"] {
  switch (status) {
    case "progress":
      return "done";
    case "done":
      return "want";
    default:
      return "progress";
  }
}

export const FORM_LABELS: Record<LibraryForm, string> = {
  movie: "Movies",
  music: "Music",
  book: "Books",
  game: "Games",
};

/** Trimmed, case-insensitive substring match on saved item titles. */
export function filterSavedItems(items: LibraryItem[], nameFilter: string): LibraryItem[] {
  const needle = nameFilter.trim().toLowerCase();
  if (needle === "") return items;
  return items.filter((item) => item.title.trim().toLowerCase().includes(needle));
}

/** Trimmed, case-insensitive substring match on collection names. */
export function filterCollections(
  collections: Collection[],
  nameFilter: string
): Collection[] {
  const needle = nameFilter.trim().toLowerCase();
  if (needle === "") return collections;
  return collections.filter((collection) =>
    collection.name.trim().toLowerCase().includes(needle)
  );
}

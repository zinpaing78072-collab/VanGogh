import type {
  Book,
  BookDetail,
  Collection,
  Game,
  GameDetail,
  LibraryForm,
  LibraryItem,
  LibraryStatus,
  Movie,
  MovieDetail,
  Song,
  SongDetail,
  QueryKind,
} from "../bridge/types";

export type { QueryKind, LibraryForm, LibraryItem, LibraryStatus, Collection };

export type DomainKey = "movie" | "music" | "book" | "game";

/**
 * The global page view. "settings" and "profile" sit outside the sessions;
 * "favorites" is the collection screen, "collection" one shelf's page, and
 * "mymusic" the demo library with its own dock.
 */
export type ViewKind =
  | "browse"
  | "detail"
  | "settings"
  | "profile"
  | "lists"
  | "favorites"
  | "collection"
  | "mymusic";

export type Status = "idle" | "loading" | "ready" | "error";

export interface BrowseState<I> {
  status: Status;
  title: string;
  items: I[];
  error: string | null;
  query: string;
  kind: QueryKind;
  /** Whether the in-flight load bypasses the cached trending snapshot. */
  refresh: boolean;
  /** item id -> data URI, filled by the artwork drains. */
  artwork: Record<string, string>;
}

export interface DetailState<D> {
  status: Status;
  /** Bumped on every open, so a retry re-fires the request. */
  nonce: number;
  /** The clicked card, kept for the loading shell. */
  item: unknown;
  detail: D | null;
  /** slot -> data URI ("poster", "cast:0", "still:1", …). */
  art: Record<string, string>;
  error: string | null;
}

export interface Session<I, D> {
  browse: BrowseState<I>;
  detail: DetailState<D> | null;
  /** What this form was showing when the user left it. */
  view: "browse" | "detail";
  scrollY: number;
}

/** Per-form sessions. The map *is* the store: no snapshot/copy step. */
export interface Sessions {
  movie: Session<Movie, MovieDetail>;
  music: Session<Song, SongDetail>;
  book: Session<Book, BookDetail>;
  game: Session<Game, GameDetail>;
}

export type AnySession = Sessions[DomainKey];

/**
 * The profile page is presentation-level for now: the identity is session
 * state, and the numbers/collections are fixtures. Keeping it in the store
 * lets Escape and the header button drive the two dialogs.
 *
 * `createdAt` is the registration timestamp (`created_at` from the backend
 * later). It is never replaced with the current date.
 */
export interface ProfileState {
  name: string;
  username: string;
  email: string;
  /** Data URI of the chosen avatar, or null for the placeholder icon. */
  photo: string | null;
  createdAt: string;
  status: string;
  editing: boolean;
  passwordOpen: boolean;
}

/** The fields the Edit Profile dialog writes back. */
export interface ProfileFields {
  name: string;
  username: string;
  email: string;
  photo: string | null;
}

/** The queue's two filter axes; "all" is the unfiltered end of each. */
export type LibraryStatusFilter = "all" | LibraryStatus;
export type LibraryFormFilter = "all" | LibraryForm;

/**
 * My Lists: one library across the four forms. The items and their artwork are
 * IPC-backed; the three filters are page state, kept here so the sidebar's
 * Favorites entry can open the same view pre-filtered.
 */
export interface LibraryState {
  status: Status;
  items: LibraryItem[];
  /** The Favorites shelves, in creation order. */
  collections: Collection[];
  error: string | null;
  /** `form:id` → data URI, filled by the libraryArt drain. */
  art: Record<string, string>;
  statusFilter: LibraryStatusFilter;
  formFilter: LibraryFormFilter;
  favoritesOnly: boolean;
}

export interface AppState {
  activeDomain: DomainKey;
  view: ViewKind;
  ai: boolean;
  sessions: Sessions;
  /** Which view Settings was opened over, so Cancel/Escape can return. */
  settingsReturn: ViewKind;
  /** Which view Profile was opened over. */
  profileReturn: ViewKind;
  /** Where a detail was opened from, so Back returns there. */
  detailReturn: "browse" | "lists" | "favorites" | "collection";
  /** The collection page's shelf; null opens a new draft. */
  collectionId: number | null;
  /** Where the collection page was opened from (Favorites). */
  collectionReturn: "favorites";
  /** Page scroll to restore when a view is re-entered. */
  favoritesScroll: number;
  collectionScroll: number;
  profile: ProfileState;
  library: LibraryState;
}

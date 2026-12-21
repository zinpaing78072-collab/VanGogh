import type {
  AccountView,
  Book,
  BookDetail,
  Collection,
  ConceptField,
  CreateConcept,
  CreateConceptSummary,
  CreateKind,
  CreateLanguage,
  CreateProject,
  Game,
  GameDetail,
  HomeSeed,
  LibraryForm,
  LibraryItem,
  LibraryStatus,
  LocalBook,
  LocalBookFile,
  LocalGame,
  LocalGameLaunchFile,
  LocalMovie,
  LocalMovieEpisode,
  LocalMovieFile,
  LocalMovieKind,
  Movie,
  MovieDetail,
  SavedSearch,
  Song,
  SongDetail,
  SongLyricsReply,
  QueryKind,
} from "../bridge/types";

export type {
  QueryKind,
  LibraryForm,
  LibraryItem,
  LibraryStatus,
  Collection,
  HomeSeed,
  LocalBook,
  LocalBookFile,
  LocalGame,
  LocalGameLaunchFile,
  LocalMovie,
  LocalMovieEpisode,
  LocalMovieFile,
  LocalMovieKind,
  SavedSearch,
  CreateConcept,
  CreateConceptSummary,
  CreateKind,
  CreateLanguage,
  CreateProject,
  ConceptField,
};

export type DomainKey = "movie" | "music" | "book" | "game";

/**
 * The global page view. "settings" and "profile" sit outside the sessions;
 * "favorites" is the collection screen, "collection" one shelf's page, and
 * "mymusic" the demo library with its own dock. "home" is the launch screen;
 * its rows and detail are their own slice.
 */
export type ViewKind =
  | "home"
  | "browse"
  | "detail"
  | "settings"
  | "profile"
  | "lists"
  | "favorites"
  | "collection"
  | "mymusic"
  | "mygames"
  | "mybooks"
  | "mymovies"
  | "searches"
  | "searchset"
  | "create"
  | "projects"
  | "project"
  | "artifact";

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
  /**
   * Music only: the LRCLIB lookup that runs after the detail. Null until the
   * first poll lands (the panel shows "searching" for that state).
   */
  lyrics?: SongLyricsReply | null;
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
 * The profile page's editable identity, mirrored from the signed-in account
 * row (`AccountView`) on launch, sign-in and a successful `saveProfile`. The
 * numbers and collections read the live library slice elsewhere in the store;
 * this slice holds what the two dialogs edit.
 *
 * `createdAt` is the registration timestamp (`created_at` from the backend). It
 * is never replaced with the current date.
 */
export interface ProfileState {
  name: string;
  username: string;
  email: string;
  /** Data URI of the stored avatar, or null for the placeholder icon. */
  photo: string | null;
  /** Data URI of the stored cover photo/clip, or null for the theme band. */
  banner: string | null;
  createdAt: string;
  status: string;
  editing: boolean;
  passwordOpen: boolean;
}

/**
 * The account gate's slice. `status` is the screen: the launch read starts
 * `loading`, then settles on the gate's four outcomes; the forms move it
 * `signup` → `verify` → `signed-in`. `pendingEmail` is the address the mailed
 * code went to, kept here because the code screen outlives a re-render.
 * `busy` disables the active form's submit while its drain runs.
 */
export interface AccountState {
  status:
    | "loading"
    | "signed-in"
    | "signup"
    | "verify"
    | "signed-out"
    | "forgot"
    | "reset"
    | "error";
  user: AccountView | null;
  pendingEmail: string;
  error: string | null;
  notice: string;
  busy: boolean;
}

/** The queue's two filter axes; "all" is the unfiltered end of each. */export type LibraryStatusFilter = "all" | LibraryStatus;
export type LibraryFormFilter = "all" | LibraryForm;

/**
 * My Lists: one library across the four forms. The items and their artwork are
 * IPC-backed; the filters are page state, kept here so the sidebar's Favorites
 * entry can open the same view pre-filtered.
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
  /** The applied My Saved title filter; empty shows every saved row. */
  itemFilter: string;
  /** The applied My Collections name filter; empty shows every collection. */
  collectionFilter: string;
}

/** One Home rail: its own status, cards and error line. */
export interface HomeRowState {
  status: Status;
  items: unknown[];
  error: string | null;
  /**
   * A superseded load is not an error: the row keeps the cards it had and
   * offers Retry, because a newer request for the same form won.
   */
  stale: boolean;
}

/**
 * The Home slice: the cached set, the current search rows, their artwork, and
 * a detail slot of its own (never `sessions[form].detail`).
 */
export interface HomeState {
  /** The set read: idle → loading → ready | error. */
  status: Status;
  /**
   * Bumped every time a set paints (launch load, Surprise reveal). Rail cards
   * key on it, so a revealed set remounts and replays the staggered entrance
   * instead of swapping cards silently — even when a pick repeats.
   */
  reveal: number;
  builtAt: string;
  seeds: HomeSeed[];
  rows: Record<DomainKey, HomeRowState>;
  /** The cached set's rows, kept while a search replaces `rows`. */
  setRows: Record<DomainKey, unknown[]>;
  /** `form:id` → data URI, filled by the homeArt and per-form poster drains. */
  art: Record<string, string>;
  /** The last search's query and kind; blank/trending means the cached set. */
  query: string;
  kind: QueryKind;
  mode: "set" | "search";
  /** One line under the seed line: why Surprise could not make a set. */
  notice: string;
  /** A Surprise press is waiting on the print in flight. */
  busy: boolean;
  error: string | null;
  /** Home's own scroll, restored after a detail or a tab round-trip. */
  scrollY: number;
  detailScrollY: number;
  detail: DetailState<unknown> | null;
  detailForm: DomainKey | null;
}

/**
 * My Games: the local install index. Rows are IPC-backed; the selected key is
 * page state so reopening the destination restores the same game detail.
 */
export interface MyGamesState {
  status: Status;
  rows: LocalGame[];
  error: string | null;
  /** The open detail's row key; null shows the library grid. */
  selectedKey: string | null;
  /** One line above the grid: a link/play failure that is not a load error. */
  notice: string;
}

/**
 * My Books: the local PDF index. Rows are IPC-backed; the selected key is page
 * state so reopening the destination restores the same book detail, and the
 * base URL is the loopback reader server's tokenized prefix.
 */
export interface MyBooksState {
  status: Status;
  rows: LocalBook[];
  error: string | null;
  /** Prefix for `&path=<absolute path>`; empty when the reader server failed. */
  baseUrl: string;
  /** The open detail's row key; null shows the library grid. */
  selectedKey: string | null;
  /** One line above the grid: a link/read failure that is not a load error. */
  notice: string;
}

/**
 * My Movies: the local video index. Rows are IPC-backed; the selected key is
 * page state so reopening the destination restores the same movie detail, and
 * the base URL is the loopback player server's tokenized prefix.
 */
export interface MyMoviesState {
  status: Status;
  rows: LocalMovie[];
  error: string | null;
  /** Prefix for `&path=<absolute path>`; empty when the player server failed. */
  baseUrl: string;
  /** The open detail's row key; null shows the library grid. */
  selectedKey: string | null;
  /** One line above the grid: a link/play failure that is not a load error. */
  notice: string;
  /** Row key → poster data URI, filled by the localMoviePoster drain. */
  art: Record<string, string>;
}

/**
 * My Searches: the saved result sets and the one set page.
 *
 * The list is read once at launch from `searches.json`; a save or an update
 * replaces it wholesale with the reply, the way the library list works.
 */
export interface SearchesState {
  status: Status;
  entries: SavedSearch[];
  error: string | null;
  /** The entry the set page paints; null while the list is visible. */
  openId: string | null;
  /** An Update run is re-fetching this set's shelves. */
  updating: boolean;
  /** One line under the set header: an update failure or its confirmation. */
  notice: string;
  /** The applied saved-name filter from the page's search box; empty shows all. */
  nameFilter: string;
}

/** One picked seed; a saved work, a typed line, or a finished concept. */
export interface CreateSeedRef {
  id: string;
  title: string;
  /** movie | music | book | game | typed | concept */
  form: string;
  year: number;
  meta: string;
  overview: string;
  fields: ConceptField[];
  /** Set on a concept seed, so the page can preselect its project. */
  conceptPath?: string;
}

/** The open artifact: one whole-file save unit with its conflict guard. */
export interface CreateArtifactState {
  status: Status | "vanished";
  path: string;
  concept: CreateConcept | null;
  dirty: boolean;
  conflict: boolean;
  /** An Adjust request is in flight; every field is locked meanwhile. */
  adjustBusy: boolean;
  adjustGeneration: number;
  adjustNote: string;
  error: string | null;
  notice: string;
}

/**
 * Create and Projects. The run sheet keeps the picked seeds, template, angle
 * and destination across navigation; the artifact slice carries the open file
 * and the page's unsaved-changes state.
 */
export interface CreateState {
  /** `unavailable` means the chosen concept folder is not on disk. */
  status: Status | "unavailable";
  projects: CreateProject[];
  /** The folder concepts live in. */
  root: string;
  /** The folder used when nothing was chosen. */
  defaultRoot: string;
  /** A picked folder waiting for the confirm; empty when the dialog is closed. */
  rootConfirm: string;
  /** Why the last folder change was refused. */
  rootError: string;
  error: string | null;
  seeds: CreateSeedRef[];
  template: CreateKind | null;
  angle: string;
  /** The prose language for the next run; `my` writes Burmese. */
  language: CreateLanguage;
  /** An existing project folder, or the name of one the first concept makes. */
  destination: string;
  existingProject: boolean;
  newProjectName: string;
  lastUsed: string;
  seedFilter: "all" | LibraryForm;
  notice: string;
  noticeKind: string;
  generating: boolean;
  generation: number;
  failure: string | null;
  artifact: CreateArtifactState;
  filterKind: "all" | CreateKind;
  /** The project screen currently open; empty when none. */
  projectName: string;
  discardOpen: boolean;
}

export interface AppState {
  activeDomain: DomainKey;
  view: ViewKind;
  ai: boolean;
  /** Bumped by the sidebar's double-click reset to empty the search box. */
  searchReset: number;
  sessions: Sessions;
  /** Which view Settings was opened over, so Cancel/Escape can return. */
  settingsReturn: ViewKind;
  /** Which view Profile was opened over. */
  profileReturn: ViewKind;
  /** Scroll of the view Profile covered, restored when Profile closes. */
  profileReturnScroll: number;
  /** Where a detail was opened from, so Back returns there. */
  detailReturn: "home" | "browse" | "lists" | "favorites" | "collection" | "searchset";
  /** The collection page's shelf; null opens a new draft. */
  collectionId: number | null;
  /** Where the collection page was opened from (My Collections or Profile). */
  collectionReturn: "favorites" | "profile";
  /** Page scroll to restore when a view is re-entered. */
  favoritesScroll: number;
  collectionScroll: number;
  profileScroll: number;
  searchesScroll: number;
  searchSetScroll: number;
  profile: ProfileState;
  /** The gate's screen and the one signup in flight. */
  account: AccountState;
  library: LibraryState;
  home: HomeState;
  myGames: MyGamesState;
  myBooks: MyBooksState;
  myMovies: MyMoviesState;
  searches: SearchesState;
  create: CreateState;
}

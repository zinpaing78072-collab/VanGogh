/**
 * Typed mirror of the Java bridge contract.
 *
 * There is no schema export on the Java side, so these interfaces are
 * hand-written. Each group names the record it mirrors; when a record changes,
 * change it here in the same commit. `null` is spelled `| null` because Gson
 * emits JSON null for absent fields (never `undefined`).
 *
 * Java sources:
 *   vangogh/movie/Movie.java, MovieDetail.java
 *   vangogh/game/Game.java, GameDetail.java
 *   vangogh/music/Song.java, SongDetail.java, Credit.java, MediaLink.java,
 *           LyricsLine.java, RelatedSong.java
 *   vangogh/book/Book.java, BookDetail.java
 *   vangogh/controller/*Controller.java (the reply wrappers)
 *   vangogh/controller/AccountReply.java
 *   vangogh/llm/LlmConfig.java, vangogh/theme/ThemeConfig.java
 */

// --------------------------------------------------------------- browse items

/** vangogh/movie/Movie.java */
export interface Movie {
  id: number;
  title: string;
  year: number;
  rating: number;
  genre: string;
  overview: string;
  posterUrl: string;
}

/** vangogh/game/Game.java — the API's own snake_case field names. */
export interface Game {
  id: number;
  game_title: string;
  release_date: string;
  /** TheGamesDB's age rating string, e.g. "E10+ - Everyone 10+". */
  ageRating: string;
  genre: string;
  overview: string;
  posterUrl: string;
}

/** vangogh/music/Song.java */
export interface Song {
  id: string;
  title: string;
  artist: string;
  year: number;
  primaryType: string;
  genre: string;
  posterUrl: string;
}

/** vangogh/book/Book.java — the id is the Open Library work key. */
export interface Book {
  workKey: string;
  title: string;
  author: string;
  year: number;
  rating: number;
  subjects: string;
  firstSentence: string;
  pages: number;
  editionCount: number;
  coverUrl: string;
}

// ------------------------------------------------------------------- details

/** vangogh/movie/MovieDetail.java */
export interface MovieDetail {
  id: number;
  title: string;
  tagline: string;
  overview: string;
  releaseDate: string;
  year: number;
  runtimeMinutes: number;
  certification: string;
  rating: number;
  voteCount: number;
  genres: string[];
  keywords: string[];
  posterUrl: string;
  tmdbUrl: string;
  trailerUrl: string;
  facts: MovieFact[];
  cast: MovieCredit[];
  stills: MovieStill[];
  similar: SimilarMovie[];
}

export interface MovieFact {
  label: string;
  value: string;
  muted: boolean;
}

export interface MovieCredit {
  name: string;
  role: string;
  crew: boolean;
  imageUrl: string;
}

export interface MovieStill {
  caption: string;
  imageUrl: string;
}

export interface SimilarMovie {
  movie: Movie;
  posterUrl: string;
}

/** vangogh/game/GameDetail.java */
export interface GameDetail {
  id: number;
  title: string;
  releaseDate: string;
  year: number;
  rating: string;
  players: number;
  genres: string[];
  platforms: string[];
  publishers: string[];
  developers: string[];
  overview: string;
  youtubeUrl: string;
  recordUrl: string;
  boxartUrl: string;
  heroUrl: string;
  stillUrls: string[];
  facts: GameFact[];
  relatedSource: string;
  related: RelatedGame[];
}

export interface GameFact {
  label: string;
  value: string;
}

export interface RelatedGame {
  id: number;
  title: string;
  year: number;
  rating: string;
  genre: string;
  posterUrl: string;
}

/** vangogh/music/SongDetail.java */
export interface SongDetail {
  id: string;
  title: string;
  artist: string;
  album: string;
  releaseDate: string;
  year: number;
  writers: string[];
  producers: string[];
  featuredArtists: string[];
  geniusUrl: string;
  pageviews: number;
  lyricsState: string;
  artUrl: string;
  durationSeconds: number;
  audioUrl: string;
  related: RelatedSong[];
  releaseDateDisplay: string;
  language: string;
  translationCount: number;
  relationshipsIndexUrl: string;
  credits: Credit[];
  media: MediaLink[];
  artPrimaryColor: string;
  artSecondaryColor: string;
  artTextColor: string;
  about: string;
  albumUrl: string;
  albumCoverUrl: string;
  artistImageUrl: string;
  artistUrl: string;
  artistVerified: boolean;
  recordingLocation: string;
  contributors: number;
  transcribers: number;
  acceptedAnnotations: number;
  annotationCount: number;
  pyongsCount: number;
}

export interface Credit {
  label: string;
  names: string[];
}

export interface MediaLink {
  provider: string;
  type: string;
  url: string;
  startSeconds: number;
}

export interface LyricsLine {
  time: string;
  text: string;
}

/**
 * vangogh/controller/GeniusController.java SongLyricsReply
 *
 * The lyrics lookup (LRCLIB) is its own drain: the detail page paints first,
 * then this lands. `notfound` is an answer, not an error.
 */
export interface SongLyricsReply {
  status: "pending" | "found" | "notfound" | "instrumental" | "error";
  error: string | null;
  lines: LyricsLine[];
  /** True when `lines` carry LRC timings (the gutter and seeking are usable). */
  timed: boolean;
}

export interface RelatedSong {
  id: string;
  title: string;
  artist: string;
  relation: string;
  posterUrl: string;
  durationSeconds: number;
}

/** vangogh/book/BookDetail.java */
export interface BookDetail {
  workKey: string;
  title: string;
  year: number;
  pages: number;
  editionCount: number;
  rating: number;
  ratingCount: number;
  description: string;
  sampleUrl: string;
  subjects: string[];
  setting: string;
  coverUrl: string;
  openLibraryUrl: string;
  facts: BookFact[];
  editions: Edition[];
  author: BookAuthor;
  similar: Book[];
}

export interface BookFact {
  label: string;
  value: string;
  muted: boolean;
  spanAll: boolean;
}

export interface Edition {
  year: string;
  pages: string;
  isbn: string;
  coverUrl: string;
}

export interface BookAuthor {
  name: string;
  dates: string;
  bio: string;
  photoUrl: string;
  wikipediaUrl: string;
  openLibraryUrl: string;
}

// -------------------------------------------------------------------- library

export type LibraryForm = "movie" | "music" | "book" | "game";

/** The queue's tracking axis; "want" is where a fresh save lands. */
export type LibraryStatus = "want" | "progress" | "done";

/**
 * vangogh/library/LibraryItem.java — one row of My Lists. `id` is the source's
 * own key (TMDB id, Genius song id, Open Library work key, TheGamesDB id), so
 * `form:id` is unique across the whole library.
 */
export interface LibraryItem {
  id: string;
  form: LibraryForm;
  title: string;
  creator: string;
  year: number;
  meta: string;
  rating: string;
  /** The source's own artwork URL; the data URI arrives on the art stream. */
  artUrl: string;
  overview: string;
  /**
   * True for every saved row: the `saved` table *is* the My Lists membership
   * (storage has no separate watchlist flag). Clearing it removes the row.
   */
  watchlist: boolean;
  favorite: boolean;
  status: LibraryStatus;
  progress: number;
  note: string;
  /** ISO instant; the queue sorts newest first. */
  savedAt: string;
  /**
   * The saved row's primary key in the `saved` table. Collection `memberIds`
   * are these ids; the Profile page uses the pair to find a shelf's latest
   * addition without trusting display order.
   */
  savedId?: number;
  /** The collections this favorite is filed into; empty means unfiled. */
  collectionIds: number[];
}

/** The page builds one of these when a detail page saves a record. */
export type LibraryDraft = Omit<
  LibraryItem,
  "watchlist" | "favorite" | "status" | "progress" | "note" | "savedAt" | "collectionIds"
> & {
  watchlist?: boolean;
  favorite?: boolean;
  status?: LibraryStatus;
  progress?: number;
  note?: string;
  savedAt?: string;
  collectionIds?: number[];
};

/** A theme role name, never a colour value: the active skin paints it. */
export type CollectionAccent = "pink" | "violet" | "cyan" | "lime";

/** vangogh/storage/model/Collection.java */
export interface Collection {
  id: number;
  name: string;
  accent: CollectionAccent;
  blurb: string;
  /**
   * `saved` row ids in add order (`added_at ASC, id ASC`): the last entry is
   * the most recently added member, and a re-add moves an id to the end.
   */
  memberIds: number[];
}

/** vangogh/library/LibraryReply.java */
export interface LibraryReply {
  status: string;
  error: string | null;
  items: LibraryItem[];
  collections: Collection[];
}

// ----------------------------------------------------------------------- home

/** vangogh/home/HomeSet.java Seed — one saved item the set was drawn from. */
export interface HomeSeed {
  form: LibraryForm;
  title: string;
  sub: string;
}

/**
 * vangogh/home/HomeSet.java — the cached launch set. Rows are the page's own
 * card JSON, one array per form, so the shape is `unknown[]` here and the Home
 * view narrows it per form.
 */
export interface HomeSet {
  version: number;
  builtAt: string;
  seeds: HomeSeed[];
  rows: Record<LibraryForm, unknown[]>;
}

/**
 * vangogh/home/HomeSnapshot.java — what a launch paints: the set plus every
 * image already cached for it, keyed `form:id`. Cards without an entry stream
 * in through the `homeArt` event as usual.
 */
export interface HomeSnapshot {
  set: HomeSet;
  art: Record<string, string>;
}

/** vangogh/controller/HomeController.java SaveReply */
export interface HomeSaveReply {
  status: string;
  error: string | null;
  /** The cached images the new set can still show, already pruned. */
  art: Record<string, string>;
}

// -------------------------------------------------------------------- account

/**
 * vangogh/controller/AccountReply.java — the gate's screen string. `ok` carries
 * the account and `code-sent` the notice; `pending` only ever comes from
 * `pollSignUp` while its worker is still running.
 */
export type AccountStatus =
  "pending" | "ok" | "code-sent" | "signup" | "signed-out" | "error";

/** vangogh/controller/AccountReply.java AccountView — no secret is part of it. */
export interface AccountView {
  id: number;
  name: string;
  email: string;
  /** Epoch seconds (the database's `created_at`), Java's `long`. */
  createdAt: number;
  username: string | null;
  /** Data URI for the stored avatar, or null for the placeholder icon. */
  photo: string | null;
  /** Data URI for the stored cover photo/video, or null for the theme band. */
  banner: string | null;
}

/**
 * vangogh/controller/AccountReply.java — one answer for every account command.
 * Gson emits JSON null for absent fields, so everything optional is `| null`.
 */
export interface AccountReply {
  status: AccountStatus;
  error: string | null;
  account: AccountView | null;
  notice: string | null;
}

// ------------------------------------------------------------ saved searches

/** Where a saved search ran: Home's four shelves, or one form tab's shelf. */
export type SearchScope = "home" | LibraryForm;

/**
 * vangogh/searches/SavedSearch.java — one frozen result set.
 *
 * `shelves` mirrors `HomeSet.rows`: the page's own card JSON, one array per
 * form the query produced. `art` is keyed `form:sourceId`, like Home's cache.
 */
export interface SavedSearch {
  id: string;
  name: string;
  query: string;
  scope: SearchScope;
  kind: QueryKind;
  savedAt: string;
  shelves: Record<string, unknown[]>;
  art: Record<string, string>;
}

/** vangogh/controller/SavedSearchController.java Draft */
export interface SavedSearchDraft {
  id: string | null;
  name: string;
  query: string;
  scope: SearchScope;
  kind: QueryKind;
  shelves: Record<string, unknown[]>;
  art: Record<string, string>;
  /** The duplicate dialog's Replace answer; false for a first save. */
  replace: boolean;
}

/** vangogh/controller/SavedSearchController.java Reply */
export interface SavedSearchReply {
  status: string;
  error: string | null;
  entries: SavedSearch[];
}

// -------------------------------------------------------------------- replies

export type DrainStatus = "pending" | "done" | "error" | "superseded";

export interface DataReply<I> {
  generation: number;
  status: DrainStatus;
  error: string | null;
  items: I[] | null;
}

export interface DetailReply<D> {
  generation: number;
  status: DrainStatus;
  error: string | null;
  detail: D | null;
}

/** vangogh/controller/GeniusController.java SongDetailReply */
export type SongDetailReply = DetailReply<SongDetail>;

/** vangogh/controller/SettingsController.java LlmSettingsReply */
export interface LlmSettingsReply {
  status: string;
  error: string | null;
  baseUrl: string;
  model: string;
  timeoutSeconds: number;
  titles: number;
  /** 0.0–2.0, the range every OpenAI-compatible endpoint accepts. */
  temperature: number;
  hasApiKey: boolean;
  configPath: string;
}

/** vangogh/theme/ThemeConfig.java Choice */
export interface ThemeChoice {
  id: string;
  label: string;
}

/** vangogh/controller/ThemeController.java ThemeReply */
export interface ThemeBackdrop {
  theme: string;
  brightness: number;
  blur: number;
}

export interface ThemeReply {
  status: string;
  error: string | null;
  theme: string;
  themes: ThemeChoice[];
  backdrops: ThemeBackdrop[];
}

/** vangogh/storage/model/LocalSong.java — one `local_song` row. */
export interface LocalSong {
  /** Absolute path; also the row's identity together with the user. */
  uri: string;
  title: string | null;
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  year: number;
  /** Length in milliseconds; 0 when unknown. */
  durationMs: number;
  trackNo: number;
  /** Parent path of `uri`, derived on the Java side; null on an unread row. */
  folder: string | null;
  /** Epoch second of the last tag read; 0 means "read the file and save". */
  tagsReadAt: number;
}

/** The tag values the page sends to `saveLocalSongTags`. */
export interface LocalSongTag {
  uri: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  year: number;
  durationMs: number;
  trackNo: number;
}

/** vangogh/controller/LocalMusicController.java LocalMusicReply */
export interface LocalMusicReply {
  status: string;
  error: string | null;
  /** Prefix for `&path=<absolute path>`; empty when the media server failed. */
  baseUrl: string;
  /** Rows indexed in `local_song`, tags included. */
  songs: LocalSong[];
}

/** vangogh/controller/LocalMusicController.java LocalTagsReply */
export interface LocalTagsReply {
  status: string;
  error: string | null;
  /** Rows updated; a URI removed mid-read is simply not counted. */
  saved: number;
}

/** vangogh/controller/LocalMusicController.java LocalScanReply */
export interface LocalScanReply {
  generation: number;
  status: DrainStatus;
  error: string | null;
  folder: string;
  scanned: number;
  added: number;
}

// ----------------------------------------------------------------- local games

/**
 * How a My Games row's install reads on disk:
 * `ready` — folder and game file exist; `unlinked` — no folder chosen yet;
 * `missing` — the linked folder is gone; `nofile` — the folder is there but the
 * recorded game file is not.
 */
export type LocalGameState = "ready" | "unlinked" | "missing" | "nofile";

/** vangogh/storage/model/LocalGame.java View — one row plus its install state. */
export interface LocalGame {
  /** `thegamesdb:<id>` for a catalogue game, `folder:<path>` for an import. */
  key: string;
  title: string;
  year: number;
  genre: string;
  /** The catalogue cover's source URL; artwork is not cached for local rows. */
  coverUrl: string;
  /** Absolute install folder; null until the row is linked. */
  folder: string | null;
  /** Absolute game file inside `folder`; null when detection found none. */
  executable: string | null;
  /** Epoch seconds. */
  addedAt: number;
  lastPlayedAt: number;
  /** Total tracked playtime in seconds; 0 means the row has never run. */
  playtimeSeconds: number;
  state: LocalGameState;
  /** True while a launch from this app is still alive. */
  running: boolean;
}

/** The page's "Add to My Games" payload; mirrors LocalGameDraft.java. */
export interface LocalGameDraft {
  key: string;
  title: string;
  year: number;
  genre: string;
  coverUrl: string;
}

/** vangogh/controller/LocalGameController.java LocalGamesReply */
export interface LocalGamesReply {
  status: string;
  error: string | null;
  games: LocalGame[];
}

/** vangogh/localgames/LaunchFile.java — one entry in the launch picker. */
export interface LocalGameLaunchFile {
  /** Absolute path; the value the page sends back when picked. */
  path: string;
  /** The file name, for a compact label. */
  name: string;
  /** Relative path inside the folder, or `parent/name` for an added file. */
  relative: string;
  /** True when the file was added by hand (a shortcut, browse or drop). */
  custom: boolean;
  /** True when Play will start this file. */
  selected: boolean;
  /** Detection's best guess, flagged in the picker. */
  recommended: boolean;
}

/** vangogh/controller/LocalGameController.java LocalGameLaunchReply */
export interface LocalGameLaunchReply {
  status: string;
  error: string | null;
  key: string;
  files: LocalGameLaunchFile[];
  games: LocalGame[];
}

/** vangogh/controller/LocalGameController.java LocalGameDropReply */
export interface LocalGameDropReply {
  status: string;
  error: string | null;
  /** The resolved absolute path, or null when the page should open the picker. */
  path: string | null;
}

// --------------------------------------------------------------------- create

/** The five fixed templates; mirrors vangogh/create/ConceptKind.java. */
export type CreateKind = "world" | "faction" | "character" | "storyline" | "conflict";

/**
 * The language a concept's prose is written in; mirrors
 * vangogh/create/ConceptLanguage.java. Labels and titles stay English.
 */
export type CreateLanguage = "en" | "my";

/** vangogh/create/ConceptField.java */
export interface ConceptField {
  label: string;
  value: string;
}

/**
 * One seed sent with a run. Saved works carry the catalogue fields the app
 * already stores; a typed seed carries only its text; a concept seed carries
 * its fields.
 */
export interface CreateSeed {
  title: string;
  form: string;
  year: number;
  meta: string;
  overview: string;
  fields: ConceptField[];
}

/** vangogh/create/Concept.java */
export interface CreateConcept {
  /** Relative to the VanGogh root, forward slashes. */
  path: string;
  project: string;
  kind: CreateKind;
  title: string;
  fields: ConceptField[];
  prose: string[];
  /** Non-empty only when no template label was recognised: raw Markdown. */
  raw: string;
  seeds: string[];
  angle: string;
  created: string;
  /** The prose language; English when the file predates the key. */
  language: CreateLanguage;
  /** Epoch millis, the save conflict guard. */
  modified: number;
}

/** vangogh/create/ConceptSummary.java */
export interface CreateConceptSummary {
  path: string;
  kind: CreateKind;
  title: string;
  excerpt: string;
  fieldCount: number;
  created: string;
  modified: number;
}

/** vangogh/create/Project.java */
export interface CreateProject {
  name: string;
  modified: number;
  concepts: CreateConceptSummary[];
}

/** vangogh/create/ProjectsReply.java */
export interface ProjectsReply {
  status: string;
  error: string | null;
  /** The folder concepts live in; empty when it could not be read. */
  root: string;
  /** The folder used when nothing was chosen, for the "use the default" reset. */
  defaultRoot: string;
  projects: CreateProject[];
}

/** vangogh/create/RootReply.java */
export interface RootReply {
  status: string;
  error: string | null;
  root: string;
  defaultRoot: string;
}

/** vangogh/create/CreateReply.java */
export interface CreateReply {
  generation: number;
  status: DrainStatus;
  error: string | null;
  concept: CreateConcept | null;
}

/** vangogh/create/ConceptReply.java */
export interface ConceptReply {
  status: "ok" | "conflict" | "vanished" | "error";
  error: string | null;
  concept: CreateConcept | null;
}

/** vangogh/create/ActionReply.java */
export interface ActionReply {
  status: string;
  error: string | null;
  path: string;
}

/** vangogh/create/CreateDraft.java */
export interface CreateDraft {
  kind: CreateKind;
  seeds: CreateSeed[];
  angle: string;
  language: CreateLanguage;
  destination: string;
  existingProject: boolean;
}

/** vangogh/create/AdjustDraft.java */
export interface AdjustDraft {
  path: string;
  note: string;
}

/** vangogh/create/SaveDraft.java */
export interface SaveDraft {
  path: string;
  title: string;
  fields: ConceptField[];
  prose: string[];
  raw: string;
  expectedModified: number;
  force: boolean;
}

// ------------------------------------------------------------------ local books

/**
 * How a My Books row's PDF reads on disk:
 * `ready` — the recorded PDF exists; `unlinked` — no folder or file chosen;
 * `missing` — the linked folder is gone; `nofile` — the folder is there but no
 * readable PDF is recorded.
 */
export type LocalBookState = "ready" | "unlinked" | "missing" | "nofile";

/** vangogh/storage/model/LocalBook.java View — one row plus its PDF state. */
export interface LocalBook {
  /** `openlibrary:<workKey>`, `file:<path>` or `folder:<path>`. */
  key: string;
  title: string;
  author: string;
  year: number;
  /** The catalogue cover's source URL; local rows have none. */
  coverUrl: string;
  /** Absolute folder for a folder import; null for a single-file row. */
  folder: string | null;
  /** Absolute PDF the reader opens; null until a file is linked. */
  file: string | null;
  /** Epoch seconds. */
  addedAt: number;
  lastReadAt: number;
  lastPage: number;
  pageCount: number;
  /** Page / page count in 0..1; 0 means never read. */
  progress: number;
  state: LocalBookState;
}

/** The page's "Add to My Books" payload; mirrors LocalBookDraft.java. */
export interface LocalBookDraft {
  key: string;
  title: string;
  author: string;
  year: number;
  coverUrl: string;
}

/** vangogh/controller/LocalBookController.java LocalBooksReply */
export interface LocalBooksReply {
  status: string;
  error: string | null;
  /** Prefix for `&path=<absolute path>`; empty when the reader server failed. */
  baseUrl: string;
  books: LocalBook[];
}

/** vangogh/localbooks/LocalBookFile.java — one entry in the PDF picker. */
export interface LocalBookFile {
  /** Absolute path; the value the page sends back when picked. */
  path: string;
  /** The file name, for a compact label. */
  name: string;
  /** Relative path inside the folder, or the bare name for a single file. */
  relative: string;
  /** True when the row is a single picked file, not a folder. */
  custom: boolean;
  /** True when the reader opens this PDF. */
  selected: boolean;
  /** Detection's best guess, flagged in the picker. */
  recommended: boolean;
}

/** vangogh/controller/LocalBookController.java LocalBookFilesReply */
export interface LocalBookFilesReply {
  status: string;
  error: string | null;
  key: string;
  files: LocalBookFile[];
  books: LocalBook[];
}

// ----------------------------------------------------------------- local movies

/**
 * How a My Movies row's video reads on disk:
 * `ready` — the recorded video exists; `unlinked` — no folder or file chosen;
 * `missing` — the linked folder is gone; `nofile` — the folder is there but no
 * playable video is recorded.
 */
export type LocalMovieState = "ready" | "unlinked" | "missing" | "nofile";

/**
 * The shelf layout of a row: `movie` is one video with its picker, `series`
 * paints the watch page and treats the folder's videos as episodes.
 */
export type LocalMovieKind = "movie" | "series";

/** vangogh/storage/model/LocalMovie.java View — one row plus its video state. */
export interface LocalMovie {
  /** `file:<path>` or `folder:<path>`. */
  key: string;
  title: string;
  /** Absolute folder for a folder import; null for a single-file row. */
  folder: string | null;
  /** Absolute video the player opens; null until a file is linked. */
  file: string | null;
  kind: LocalMovieKind;
  /** Epoch seconds. */
  addedAt: number;
  lastWatchedAt: number;
  positionSeconds: number;
  durationSeconds: number;
  /** Position / duration in 0..1; 0 means never watched. */
  progress: number;
  state: LocalMovieState;
}

/** The page's "Add to My Movies" payload; mirrors LocalMovieDraft.java. */
export interface LocalMovieDraft {
  key: string;
  title: string;
}

/** vangogh/controller/LocalMovieController.java LocalMoviesReply */
export interface LocalMoviesReply {
  status: string;
  error: string | null;
  /** Prefix for `&path=<absolute path>`; empty when the player server failed. */
  baseUrl: string;
  movies: LocalMovie[];
}

/** vangogh/localmovies/LocalMovieFile.java — one entry in the video picker. */
export interface LocalMovieFile {
  /** Absolute path; the value the page sends back when picked. */
  path: string;
  /** The file name, for a compact label. */
  name: string;
  /** Relative path inside the folder, or the bare name for a single file. */
  relative: string;
  /** True when the row is a single picked file, not a folder. */
  custom: boolean;
  /** True when the player opens this video. */
  selected: boolean;
  /** Detection's best guess, flagged in the picker. */
  recommended: boolean;
}

/** vangogh/controller/LocalMovieController.java LocalMovieFilesReply */
export interface LocalMovieFilesReply {
  status: string;
  error: string | null;
  key: string;
  files: LocalMovieFile[];
  movies: LocalMovie[];
}

/** vangogh/storage/model/LocalMovieEpisode.java View — one rail entry. */
export interface LocalMovieEpisode {
  /** Absolute path; the value the page sends back when picked. */
  path: string;
  /** Display title from the file name. */
  title: string;
  /** 1-based display order after the natural sort. */
  ordinal: number;
  /** Epoch seconds. */
  addedAt: number;
  lastWatchedAt: number;
  positionSeconds: number;
  durationSeconds: number;
  /** Position / duration in 0..1; 0 means never watched. */
  progress: number;
  /** True when the player currently opens this episode. */
  selected: boolean;
  /** Read from disk, one episode at a time. */
  state: "ready" | "missing";
}

/** vangogh/controller/LocalMovieController.java LocalMovieEpisodesReply */
export interface LocalMovieEpisodesReply {
  status: string;
  error: string | null;
  key: string;
  episodes: LocalMovieEpisode[];
  movies: LocalMovie[];
}

/** vangogh/controller/LocalMovieController.java LocalMovieDropReply */
export interface LocalMovieDropReply {
  status: string;
  error: string | null;
  /** Absolute path, or null when the page should fall back to the picker. */
  path: string | null;
}

// --------------------------------------------------------------------- events

/** Artwork drain events (browse grids and the detail streams). */
export interface ArtworkPayload {
  id: string | number;
  dataUri: string;
}

export interface DetailArtPayload {
  slot: string;
  dataUri: string;
}

// ------------------------------------------------------- command/event tables

export type QueryKind = "trending" | "search" | "recommend";

export interface CommandMap {
  // movies
  requestMovies: { args: { kind: QueryKind; query: string; refresh: boolean }; reply: number };
  pollMovieData: { args: { generation: number }; reply: DataReply<Movie> };
  pollMoviePosters: { args: Record<string, never>; reply: number };
  refreshMoviePosters: { args: Record<string, never>; reply: number };
  requestMovieDetail: { args: { id: number }; reply: number };
  pollMovieDetail: { args: { generation: number }; reply: DetailReply<MovieDetail> };
  pollMovieDetailArt: { args: Record<string, never>; reply: number };

  // games
  requestGames: { args: { kind: QueryKind; query: string; refresh: boolean }; reply: number };
  pollGameData: { args: { generation: number }; reply: DataReply<Game> };
  pollGamePosters: { args: Record<string, never>; reply: number };
  refreshGamePosters: { args: Record<string, never>; reply: number };
  requestGameDetail: { args: { id: number }; reply: number };
  pollGameDetail: { args: { generation: number }; reply: DetailReply<GameDetail> };
  pollGameDetailArt: { args: Record<string, never>; reply: number };

  // music
  requestGeniusMusic: { args: { kind: QueryKind; query: string; refresh: boolean }; reply: number };
  pollGeniusMusicData: { args: { generation: number }; reply: DataReply<Song> };
  pollGeniusMusicPosters: { args: Record<string, never>; reply: number };
  refreshGeniusMusicPosters: { args: Record<string, never>; reply: number };
  requestSongDetail: { args: { id: string }; reply: number };
  pollSongDetail: { args: { generation: number }; reply: SongDetailReply };
  pollSongDetailArt: { args: Record<string, never>; reply: number };
  pollSongDetailLyrics: { args: Record<string, never>; reply: SongLyricsReply };

  // books
  requestBooks: { args: { kind: QueryKind; query: string; refresh: boolean }; reply: number };
  pollBookData: { args: { generation: number }; reply: DataReply<Book> };
  pollBookCovers: { args: Record<string, never>; reply: number };
  refreshBookCovers: { args: Record<string, never>; reply: number };
  requestBookDetail: { args: { workKey: string }; reply: number };
  pollBookDetail: { args: { generation: number }; reply: DetailReply<BookDetail> };
  pollBookDetailArt: { args: Record<string, never>; reply: number };

  // settings + theme
  loadLlmSettings: { args: Record<string, never>; reply: LlmSettingsReply };
  saveLlmSettings: {
    args: {
      baseUrl: string;
      model: string;
      apiKey: string;
      timeoutSeconds: number;
      titles: number;
      temperature: number;
    };
    reply: LlmSettingsReply;
  };
  loadTheme: { args: Record<string, never>; reply: ThemeReply };
  saveTheme: { args: { theme: string }; reply: ThemeReply };
  saveBackdrop: {
    args: { theme: string; brightness: number; blur: number };
    reply: ThemeReply;
  };

  // my lists
  loadLibrary: { args: Record<string, never>; reply: LibraryReply };
  refreshLibraryArt: { args: Record<string, never>; reply: number };
  pollLibraryArt: { args: Record<string, never>; reply: number };
  saveLibraryItem: { args: LibraryDraft & Partial<LibraryItem>; reply: LibraryReply };
  removeLibraryItem: { args: { key: string }; reply: LibraryReply };
  saveCollection: {
    args: { id: string; name: string; accent: CollectionAccent; blurb: string };
    reply: LibraryReply;
  };
  deleteCollection: { args: { id: number }; reply: LibraryReply };
  setCollectionMember: {
    args: { collectionId: number; key: string; member: boolean };
    reply: LibraryReply;
  };

  // local music
  loadLocalMusic: { args: Record<string, never>; reply: LocalMusicReply };
  requestLocalMusicScan: { args: { path: string }; reply: number };
  pollLocalMusicScan: { args: { generation: number }; reply: LocalScanReply };
  removeLocalSong: { args: { uri: string }; reply: LocalMusicReply };
  clearLocalMusic: { args: Record<string, never>; reply: LocalMusicReply };
  addLocalMusicFiles: { args: { paths: string[] }; reply: LocalMusicReply };
  saveLocalSongTags: { args: { tags: LocalSongTag[] }; reply: LocalTagsReply };

  // local games
  loadLocalGames: { args: Record<string, never>; reply: LocalGamesReply };
  addLocalGame: { args: LocalGameDraft; reply: LocalGamesReply };
  addLocalGameFolder: { args: { path: string }; reply: LocalGamesReply };
  linkLocalGameFolder: { args: { key: string; path: string }; reply: LocalGamesReply };
  removeLocalGame: { args: { key: string }; reply: LocalGamesReply };
  playLocalGame: { args: { key: string }; reply: LocalGamesReply };
  stopLocalGame: { args: { key: string }; reply: LocalGamesReply };
  loadLocalGameLaunchFiles: { args: { key: string }; reply: LocalGameLaunchReply };
  addLocalGameLaunchFile: { args: { key: string; path: string }; reply: LocalGameLaunchReply };
  selectLocalGameExecutable: { args: { key: string; path: string }; reply: LocalGameLaunchReply };
  resolveLocalGameDrop: {
    args: { key: string; name: string };
    reply: LocalGameDropReply;
  };

  // local books
  loadLocalBooks: { args: Record<string, never>; reply: LocalBooksReply };
  addLocalBook: { args: LocalBookDraft; reply: LocalBooksReply };
  addLocalBookFile: { args: { path: string }; reply: LocalBooksReply };
  addLocalBookFolder: { args: { path: string }; reply: LocalBooksReply };
  linkLocalBook: { args: { key: string; path: string }; reply: LocalBooksReply };
  removeLocalBook: { args: { key: string }; reply: LocalBooksReply };
  loadLocalBookFiles: { args: { key: string }; reply: LocalBookFilesReply };
  selectLocalBookFile: { args: { key: string; path: string }; reply: LocalBookFilesReply };
  saveLocalBookProgress: {
    args: { key: string; page: number; pageCount: number };
    reply: LocalBooksReply;
  };

  // local movies
  loadLocalMovies: { args: Record<string, never>; reply: LocalMoviesReply };
  addLocalMovie: { args: LocalMovieDraft; reply: LocalMoviesReply };
  addLocalMovieFile: { args: { path: string }; reply: LocalMoviesReply };
  addLocalMovieFolder: {
    args: { path: string; kind: LocalMovieKind };
    reply: LocalMoviesReply;
  };
  linkLocalMovie: {
    args: { key: string; path: string; kind?: LocalMovieKind };
    reply: LocalMoviesReply;
  };
  removeLocalMovie: { args: { key: string }; reply: LocalMoviesReply };
  loadLocalMovieFiles: { args: { key: string }; reply: LocalMovieFilesReply };
  selectLocalMovieFile: { args: { key: string; path: string }; reply: LocalMovieFilesReply };
  saveLocalMovieProgress: {
    args: { key: string; position: number; duration: number };
    reply: LocalMoviesReply;
  };
  /** Starts a shelf-poster stream; -1 when there is nothing to resolve. */
  refreshLocalMoviePosters: { args: Record<string, never>; reply: number };
  /** One poster drain step; -1 when the stream is complete. */
  pollLocalMoviePosters: { args: Record<string, never>; reply: number };
  loadLocalMovieEpisodes: {
    args: { key: string };
    reply: LocalMovieEpisodesReply;
  };
  setLocalMovieKind: {
    args: { key: string; kind: LocalMovieKind; path: string };
    reply: LocalMovieEpisodesReply;
  };
  addLocalMovieEpisodes: {
    args: { key: string; paths: string[] };
    reply: LocalMovieEpisodesReply;
  };
  selectLocalMovieEpisode: {
    args: { key: string; path: string };
    reply: LocalMovieEpisodesReply;
  };
  removeLocalMovieEpisode: {
    args: { key: string; path: string };
    reply: LocalMovieEpisodesReply;
  };
  reorderLocalMovieEpisodes: {
    args: { key: string; paths: string[] };
    reply: LocalMovieEpisodesReply;
  };
  saveLocalMovieEpisodeProgress: {
    args: { key: string; path: string; position: number; duration: number };
    reply: LocalMovieEpisodesReply;
  };
  resolveLocalMovieDrop: {
    args: { key: string; name: string };
    reply: LocalMovieDropReply;
  };

  // Krema's built-in native dialogs (registered by krema-core, not by us).
  "dialog:selectFolder": {
    args: { title?: string; defaultPath?: string };
    reply: string | null;
  };
  "dialog:openFiles": {
    args: {
      title?: string;
      defaultPath?: string;
      filters?: { name: string; extensions: string[] }[];
    };
    reply: string[] | null;
  };
  "dialog:openFile": {
    args: {
      title?: string;
      defaultPath?: string;
      filters?: { name: string; extensions: string[] }[];
    };
    reply: string | null;
  };

  // home
  loadHomeSet: { args: Record<string, never>; reply: HomeSnapshot | null };
  refreshHomeArt: { args: { builtAt: string }; reply: number };
  pollHomeArt: { args: Record<string, never>; reply: number };
  saveHomeSet: {
    args: { builtAt: string; seeds: HomeSeed[]; rows: Record<LibraryForm, unknown[]> };
    reply: HomeSaveReply;
  };

  // account
  loadAccount: { args: Record<string, never>; reply: AccountReply };
  requestSignUp: {
    args: { email: string; password: string; name: string };
    reply: number;
  };
  requestResendSignUpCode: { args: Record<string, never>; reply: number };
  requestConfirmSignUp: { args: { code: string }; reply: number };
  pollSignUp: { args: { generation: number }; reply: AccountReply };
  requestSignIn: {
    args: { email: string; password: string; remember: boolean };
    reply: number;
  };
  pollSignIn: { args: { generation: number }; reply: AccountReply };
  requestPasswordReset: { args: { email: string }; reply: number };
  requestConfirmPasswordReset: {
    args: { email: string; code: string; password: string };
    reply: number;
  };
  pollPasswordReset: { args: { generation: number }; reply: AccountReply };
  requestSignOut: { args: Record<string, never>; reply: AccountReply };
  saveProfile: {
    args: {
      name: string;
      username: string;
      email: string;
      photo: string | null;
      banner: string | null;
    };
    reply: AccountReply;
  };
  // my searches
  loadSavedSearches: { args: Record<string, never>; reply: SavedSearchReply };
  saveSavedSearch: { args: SavedSearchDraft; reply: SavedSearchReply };

  // create + projects
  loadProjects: { args: Record<string, never>; reply: ProjectsReply };
  chooseConceptRoot: { args: { path: string }; reply: RootReply };
  useDefaultConceptRoot: { args: Record<string, never>; reply: RootReply };
  requestCreate: { args: CreateDraft; reply: number };
  pollCreate: { args: { generation: number }; reply: CreateReply };
  requestAdjust: { args: AdjustDraft; reply: number };
  pollAdjust: { args: { generation: number }; reply: CreateReply };
  loadConcept: { args: { path: string }; reply: ConceptReply };
  saveConcept: { args: SaveDraft; reply: ConceptReply };
  deleteConcept: { args: { path: string }; reply: ActionReply };
  revealConcept: { args: { path: string }; reply: ActionReply };
}

export type CommandName = keyof CommandMap;
export type CommandArgs<K extends CommandName> = CommandMap[K]["args"];
export type CommandReply<K extends CommandName> = CommandMap[K]["reply"];

export interface EventMap {
  poster: ArtworkPayload;
  gamePoster: ArtworkPayload;
  musicPoster: ArtworkPayload;
  bookCover: ArtworkPayload;
  movieDetailArt: DetailArtPayload;
  bookDetailArt: DetailArtPayload;
  gameDetailArt: DetailArtPayload;
  musicDetailArt: DetailArtPayload;
  /** My Lists artwork; `id` is `form:sourceId`, the store's primary key. */
  libraryArt: ArtworkPayload;
  /** Home rail artwork; `id` is `form:sourceId`. */
  homeArt: ArtworkPayload;
  /** My Movies shelf poster; `id` is the row key. */
  localMoviePoster: ArtworkPayload;
}

export type EventName = keyof EventMap;

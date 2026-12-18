import { invoke } from "./bridge";
import { DOMAINS } from "./domains";
import type {
  ActionReply,
  AdjustDraft,
  Book,
  CollectionAccent,
  ConceptReply,
  CreateDraft,
  CreateReply,
  DataReply,
  DetailReply,
  Game,
  HomeSaveReply,
  HomeSeed,
  HomeSnapshot,
  LibraryDraft,
  LibraryForm,
  LibraryReply,
  LocalBookDraft,
  LocalBookFilesReply,
  LocalBooksReply,
  LocalGameDraft,
  LocalGameDropReply,
  LocalGameLaunchReply,
  LocalGamesReply,
  LocalMovieDropReply,
  LocalMovieDraft,
  LocalMovieEpisodesReply,
  LocalMovieFilesReply,
  LocalMovieKind,
  LocalMoviesReply,
  LocalMusicReply,
  LocalScanReply,
  LocalSongTag,
  LocalTagsReply,
  LlmSettingsReply,
  Movie,
  ProjectsReply,
  RootReply,
  QueryKind,
  SaveDraft,
  SavedSearchDraft,
  SavedSearchReply,
  Song,
  SongLyricsReply,
} from "./types";

/**
 * Domain → command switches, in one place.
 *
 * The command maps are keyed by exact command name, so a generic
 * `invoke(domain.data, …)` would not type-check; these four switches keep the
 * hooks free of IPC detail and give TypeScript one narrow call per form.
 */

export function requestBrowse(
  domain: keyof typeof DOMAINS,
  kind: QueryKind,
  query: string,
  refresh: boolean
): Promise<number> {
  switch (domain) {
    case "movie":
      return invoke("requestMovies", { kind, query, refresh });
    case "game":
      return invoke("requestGames", { kind, query, refresh });
    case "music":
      return invoke("requestGeniusMusic", { kind, query, refresh });
    case "book":
      return invoke("requestBooks", { kind, query, refresh });
  }
}

export function pollBrowse(
  domain: keyof typeof DOMAINS,
  generation: number
): Promise<DataReply<unknown>> {
  switch (domain) {
    case "movie":
      return invoke("pollMovieData", { generation });
    case "game":
      return invoke("pollGameData", { generation });
    case "music":
      return invoke("pollGeniusMusicData", { generation });
    case "book":
      return invoke("pollBookData", { generation });
  }
}

export function pollArt(domain: keyof typeof DOMAINS): Promise<number> {
  switch (domain) {
    case "movie":
      return invoke("pollMoviePosters", {});
    case "game":
      return invoke("pollGamePosters", {});
    case "music":
      return invoke("pollGeniusMusicPosters", {});
    case "book":
      return invoke("pollBookCovers", {});
  }
}

/**
 * Re-arm the result set already on screen: retry only the posters that failed,
 * without re-running the search or the recommendation. −1 when every fetchable
 * card already has artwork.
 */
export function refreshArt(domain: keyof typeof DOMAINS): Promise<number> {
  switch (domain) {
    case "movie":
      return invoke("refreshMoviePosters", {});
    case "game":
      return invoke("refreshGamePosters", {});
    case "music":
      return invoke("refreshGeniusMusicPosters", {});
    case "book":
      return invoke("refreshBookCovers", {});
  }
}

export function requestDetail(
  domain: keyof typeof DOMAINS,
  item: unknown
): Promise<number> {
  switch (domain) {
    case "movie":
      return invoke("requestMovieDetail", { id: Number((item as Movie).id) });
    case "game":
      return invoke("requestGameDetail", { id: Number((item as Game).id) });
    case "music":
      return invoke("requestSongDetail", { id: String((item as Song).id) });
    case "book":
      return invoke("requestBookDetail", { workKey: String((item as Book).workKey) });
  }
}

export function pollDetail(
  domain: keyof typeof DOMAINS,
  generation: number
): Promise<DetailReply<unknown>> {
  switch (domain) {
    case "movie":
      return invoke("pollMovieDetail", { generation });
    case "game":
      return invoke("pollGameDetail", { generation });
    case "music":
      return invoke("pollSongDetail", { generation });
    case "book":
      return invoke("pollBookDetail", { generation });
  }
}

export function pollDetailArt(domain: keyof typeof DOMAINS): Promise<number> {
  switch (domain) {
    case "movie":
      return invoke("pollMovieDetailArt", {});
    case "game":
      return invoke("pollGameDetailArt", {});
    case "book":
      return invoke("pollBookDetailArt", {});
    case "music":
      return invoke("pollSongDetailArt", {});
  }
}

/**
 * The song-detail lyrics drain (LRCLIB). Only music has one; the other forms
 * answer null so the hooks need no special case.
 */
export function pollDetailLyrics(
  domain: keyof typeof DOMAINS
): Promise<SongLyricsReply | null> {
  return domain === "music"
    ? invoke("pollSongDetailLyrics", {})
    : Promise.resolve(null);
}

// ------------------------------------------------------------------ my lists

/** The saved library; artwork streams separately through pollLibraryArt. */
export function loadLibrary(): Promise<LibraryReply> {
  return invoke("loadLibrary", {});
}

/** Starts the artwork stream for the current library; −1 when empty. */
export function refreshLibraryArt(): Promise<number> {
  return invoke("refreshLibraryArt", {});
}

export function pollLibraryArt(): Promise<number> {
  return invoke("pollLibraryArt", {});
}

export function saveLibraryItem(item: LibraryDraft): Promise<LibraryReply> {
  return invoke("saveLibraryItem", item);
}

export function deleteLibraryItem(key: string): Promise<LibraryReply> {
  return invoke("removeLibraryItem", { key });
}

// -------------------------------------------------------------- collections/** Create (blank id) or update one collection; the reply is the whole page. */
export function saveCollection(draft: {
  id: string;
  name: string;
  accent: CollectionAccent;
  blurb: string;
}): Promise<LibraryReply> {
  return invoke("saveCollection", draft);
}

/** Delete a shelf; its members stay saved and become unfiled. */
export function deleteCollection(id: number): Promise<LibraryReply> {
  return invoke("deleteCollection", { id });
}

/** File one favorite into a collection, or take it out again. */
export function setCollectionMember(args: {
  collectionId: number;
  key: string;
  member: boolean;
}): Promise<LibraryReply> {
  return invoke("setCollectionMember", args);
}

// ----------------------------------------------------------------- local music

/** Audio extensions the media server can stream; also the picker's filter. */
export const AUDIO_EXTENSIONS = [
  "mp3",
  "m4a",
  "m4b",
  "aac",
  "flac",
  "ogg",
  "oga",
  "opus",
  "wav",
  "webm",
  "wma",
  "aiff",
  "aif",
  "mid",
  "midi",
] as const;

/** The native folder picker; null when the user cancels. */
export function chooseMusicFolder(): Promise<string | null> {
  return invoke("dialog:selectFolder", { title: "Choose a music folder" });
}

/**
 * The native multi-file picker. The webview never reveals the path of a
 * dropped file, so this dialog is how the page learns which originals to index.
 */
export function chooseMusicFiles(): Promise<string[] | null> {
  return invoke("dialog:openFiles", {
    title: "Add music files",
    filters: [
      { name: "Audio", extensions: [...AUDIO_EXTENSIONS] },
      { name: "All files", extensions: ["*"] },
    ],
  });
}

export function loadLocalMusic(): Promise<LocalMusicReply> {
  return invoke("loadLocalMusic", {});
}

/** Starts the recursive scan; the reply is the poll generation. */
export function requestLocalMusicScan(path: string): Promise<number> {
  return invoke("requestLocalMusicScan", { path });
}

export function pollLocalMusicScan(generation: number): Promise<LocalScanReply> {
  return invoke("pollLocalMusicScan", { generation });
}

export function removeLocalSong(uri: string): Promise<LocalMusicReply> {
  return invoke("removeLocalSong", { uri });
}

export function clearLocalMusic(): Promise<LocalMusicReply> {
  return invoke("clearLocalMusic", {});
}

/** Indexes picked originals in place; nothing is copied into the app folder. */
export function addLocalMusicFiles(paths: string[]): Promise<LocalMusicReply> {
  return invoke("addLocalMusicFiles", { paths });
}

/**
 * Saves the tags read in one hydrate pass. Sent as one batch: the Java command
 * is synchronous on the UI thread and writes the whole batch in one transaction.
 */
export function saveLocalSongTags(tags: LocalSongTag[]): Promise<LocalTagsReply> {
  return invoke("saveLocalSongTags", { tags });
}

// --------------------------------------------------------------- local games

/**
 * What a launch picker can show. The list is generous because a Windows game
 * often starts through a `.lnk` or a `.bat`; the Java side still rejects a
 * file that is not inside the install folder unless it is a shortcut.
 */
const GAME_LAUNCH_EXTENSIONS = [
  "exe",
  "bat",
  "cmd",
  "lnk",
  "app",
  "appimage",
  "sh",
  "x86_64",
] as const;

/** The native folder picker for an install folder; null when cancelled. */
export function chooseGameFolder(): Promise<string | null> {
  return invoke("dialog:selectFolder", { title: "Choose a game folder" });
}

/**
 * The native single-file picker for a launch file. It is also the fallback for
 * a drop the webview reports with no path: the user picks the same shortcut
 * again and the file is recorded.
 */
export function chooseGameLaunchFile(defaultPath?: string): Promise<string | null> {
  return invoke("dialog:openFile", {
    title: "Choose a game launch file",
    defaultPath,
    filters: [
      { name: "Game launch files", extensions: [...GAME_LAUNCH_EXTENSIONS] },
      { name: "All files", extensions: ["*"] },
    ],
  });
}

/** Every launchable file in a row's install folder, plus added shortcuts. */
export function loadLocalGameLaunchFiles(key: string): Promise<LocalGameLaunchReply> {
  return invoke("loadLocalGameLaunchFiles", { key });
}

/** Records one launch file and makes it the selected one. */
export function addLocalGameLaunchFile(key: string, path: string): Promise<LocalGameLaunchReply> {
  return invoke("addLocalGameLaunchFile", { key, path });
}

/** Switches the recorded game file to another entry in the picker. */
export function selectLocalGameExecutable(
  key: string,
  path: string
): Promise<LocalGameLaunchReply> {
  return invoke("selectLocalGameExecutable", { key, path });
}

/**
 * Turns a dropped file's bare name into a path when the webview hides it. A
 * null path means nothing matched and the page should open the native picker.
 */
export function resolveLocalGameDrop(key: string, name: string): Promise<LocalGameDropReply> {
  return invoke("resolveLocalGameDrop", { key, name });
}

// ----------------------------------------------------------------- local books

/** The native single-file picker for a PDF; null when cancelled. */
export function chooseBookFile(defaultPath?: string): Promise<string | null> {
  return invoke("dialog:openFile", {
    title: "Add a book PDF",
    defaultPath,
    filters: [
      { name: "PDF", extensions: ["pdf"] },
      { name: "All files", extensions: ["*"] },
    ],
  });
}

/** The native folder picker for a folder of PDFs; null when cancelled. */
export function chooseBookFolder(): Promise<string | null> {
  return invoke("dialog:selectFolder", { title: "Choose a book folder" });
}

/** Every My Books row, newest first, with its PDF state and reader base URL. */
export function loadLocalBooks(): Promise<LocalBooksReply> {
  return invoke("loadLocalBooks", {});
}

/** The detail page's pill: a catalogue book starts unlinked. */
export function addLocalBook(draft: LocalBookDraft): Promise<LocalBooksReply> {
  return invoke("addLocalBook", draft);
}

/** Adds one picked PDF as a single-file row. */
export function addLocalBookFile(path: string): Promise<LocalBooksReply> {
  return invoke("addLocalBookFile", { path });
}

/** Picks a folder and adds it as one already-linked row. */
export function addLocalBookFolder(path: string): Promise<LocalBooksReply> {
  return invoke("addLocalBookFolder", { path });
}

/** Links (or re-links) an existing row to a PDF or a folder of PDFs. */
export function linkLocalBook(key: string, path: string): Promise<LocalBooksReply> {
  return invoke("linkLocalBook", { key, path });
}

export function removeLocalBook(key: string): Promise<LocalBooksReply> {
  return invoke("removeLocalBook", { key });
}

/** Every PDF a row's detail can offer, plus the reloaded library. */
export function loadLocalBookFiles(key: string): Promise<LocalBookFilesReply> {
  return invoke("loadLocalBookFiles", { key });
}

/** Switches the reader to another PDF from the picker. */
export function selectLocalBookFile(key: string, path: string): Promise<LocalBookFilesReply> {
  return invoke("selectLocalBookFile", { key, path });
}

/** Records the page the reader last showed. */
export function saveLocalBookProgress(
  key: string,
  page: number,
  pageCount: number
): Promise<LocalBooksReply> {
  return invoke("saveLocalBookProgress", { key, page, pageCount });
}

// ---------------------------------------------------------------- local movies

/**
 * Video containers the picker offers. The Java side keeps the same list; a
 * file the player cannot decode still imports, and the player reports it.
 */
export const VIDEO_EXTENSIONS = [
  "mp4",
  "m4v",
  "mov",
  "webm",
  "ogv",
  "mkv",
  "avi",
  "wmv",
  "mpg",
  "mpeg",
  "m2ts",
  "ts",
] as const;

/** The native single-file picker for a video; null when cancelled. */
export function chooseMovieFile(defaultPath?: string): Promise<string | null> {
  return invoke("dialog:openFile", {
    title: "Add a movie file",
    defaultPath,
    filters: [
      { name: "Video", extensions: [...VIDEO_EXTENSIONS] },
      { name: "All files", extensions: ["*"] },
    ],
  });
}

/** The native folder picker for a folder of videos; null when cancelled. */
export function chooseMovieFolder(): Promise<string | null> {
  return invoke("dialog:selectFolder", { title: "Choose a movie folder" });
}

/** The native multi-file picker for episodes; null when cancelled. */
export function chooseMovieFiles(defaultPath?: string): Promise<string[] | null> {
  return invoke("dialog:openFiles", {
    title: "Add episodes",
    defaultPath,
    filters: [
      { name: "Video", extensions: [...VIDEO_EXTENSIONS] },
      { name: "All files", extensions: ["*"] },
    ],
  });
}

/** Every My Movies row, newest first, with its video state and player base URL. */
export function loadLocalMovies(): Promise<LocalMoviesReply> {
  return invoke("loadLocalMovies", {});
}

/** Adds a catalogue film as an unlinked row; a video or folder links later. */
export function addLocalMovie(draft: LocalMovieDraft): Promise<LocalMoviesReply> {
  return invoke("addLocalMovie", draft);
}

/** Adds one picked video as a single-file row. */
export function addLocalMovieFile(path: string): Promise<LocalMoviesReply> {
  return invoke("addLocalMovieFile", { path });
}

/** Picks a folder and adds it as one already-linked row of that kind. */
export function addLocalMovieFolder(
  path: string,
  kind: LocalMovieKind
): Promise<LocalMoviesReply> {
  return invoke("addLocalMovieFolder", { path, kind });
}

/**
 * Links (or re-links) an existing row to a video or a folder of videos. A
 * supplied kind switches the row's layout in the same round-trip.
 */
export function linkLocalMovie(
  key: string,
  path: string,
  kind?: LocalMovieKind
): Promise<LocalMoviesReply> {
  return invoke("linkLocalMovie", { key, path, kind });
}

export function removeLocalMovie(key: string): Promise<LocalMoviesReply> {
  return invoke("removeLocalMovie", { key });
}

/** Every video a row's detail can offer, plus the reloaded library. */
export function loadLocalMovieFiles(key: string): Promise<LocalMovieFilesReply> {
  return invoke("loadLocalMovieFiles", { key });
}

/** Switches the player to another video from the picker. */
export function selectLocalMovieFile(key: string, path: string): Promise<LocalMovieFilesReply> {
  return invoke("selectLocalMovieFile", { key, path });
}

/** Records the position the player last showed. */
export function saveLocalMovieProgress(
  key: string,
  position: number,
  duration: number
): Promise<LocalMoviesReply> {
  return invoke("saveLocalMovieProgress", { key, position, duration });
}

/** Starts the shelf's poster stream; -1 when there is nothing to resolve. */
export function refreshLocalMoviePosters(): Promise<number> {
  return invoke("refreshLocalMoviePosters", {});
}

/** One poster drain step; -1 when the stream is complete. */
export function pollLocalMoviePosters(): Promise<number> {
  return invoke("pollLocalMoviePosters", {});
}

/** The episode rail in display order, with the current one flagged. */
export function loadLocalMovieEpisodes(key: string): Promise<LocalMovieEpisodesReply> {
  return invoke("loadLocalMovieEpisodes", { key });
}

/**
 * Switches a row between a film and a series. When it becomes a film, `path`
 * is the episode that stays as its video; blank keeps the current one.
 */
export function setLocalMovieKind(
  key: string,
  kind: LocalMovieKind,
  path = ""
): Promise<LocalMovieEpisodesReply> {
  return invoke("setLocalMovieKind", { key, kind, path });
}

/** Adds dropped or picked videos to a series and renumbers the rail. */
export function addLocalMovieEpisodes(
  key: string,
  paths: string[]
): Promise<LocalMovieEpisodesReply> {
  return invoke("addLocalMovieEpisodes", { key, paths });
}

/** Opens one episode and mirrors its stored position onto the row. */
export function selectLocalMovieEpisode(
  key: string,
  path: string
): Promise<LocalMovieEpisodesReply> {
  return invoke("selectLocalMovieEpisode", { key, path });
}

/** Drops one episode from a series' rail; the file on disk stays. */
export function removeLocalMovieEpisode(
  key: string,
  path: string
): Promise<LocalMovieEpisodesReply> {
  return invoke("removeLocalMovieEpisode", { key, path });
}

/** Saves a dragged episode order; only the ordinals move, never a file. */
export function reorderLocalMovieEpisodes(
  key: string,
  paths: string[]
): Promise<LocalMovieEpisodesReply> {
  return invoke("reorderLocalMovieEpisodes", { key, paths });
}

/** Records an episode's position; the rail and the row both update. */
export function saveLocalMovieEpisodeProgress(
  key: string,
  path: string,
  position: number,
  duration: number
): Promise<LocalMovieEpisodesReply> {
  return invoke("saveLocalMovieEpisodeProgress", { key, path, position, duration });
}

/** A dropped file's bare name → the path inside the series folder, or null. */
export function resolveLocalMovieDrop(
  key: string,
  name: string
): Promise<LocalMovieDropReply> {
  return invoke("resolveLocalMovieDrop", { key, name });
}

// ----------------------------------------------------------------- local games

/** Every My Games row, newest first, with its install state. */
export function loadLocalGames(): Promise<LocalGamesReply> {
  return invoke("loadLocalGames", {});
}

/** The detail page's pill: a catalogue game starts unlinked. */
export function addLocalGame(draft: LocalGameDraft): Promise<LocalGamesReply> {
  return invoke("addLocalGame", draft);
}

/** Picks a folder and adds it as one already-linked row. */
export function addLocalGameFolder(path: string): Promise<LocalGamesReply> {
  return invoke("addLocalGameFolder", { path });
}

/** Links (or re-links) an existing row to a picked install folder. */
export function linkLocalGameFolder(key: string, path: string): Promise<LocalGamesReply> {
  return invoke("linkLocalGameFolder", { key, path });
}

export function removeLocalGame(key: string): Promise<LocalGamesReply> {
  return invoke("removeLocalGame", { key });
}

/**
 * Starts the game file recorded on the row and answers with the reloaded
 * library. The page sends a key, never a path: the executable comes from the
 * database.
 */
export function playLocalGame(key: string): Promise<LocalGamesReply> {
  return invoke("playLocalGame", { key });
}

/**
 * Stops the launch this app started for the row and answers with the reloaded
 * library. A second game cannot be launched while one is live, so Stop is the
 * only way back to a ready row once Play has fired.
 */
export function stopLocalGame(key: string): Promise<LocalGamesReply> {
  return invoke("stopLocalGame", { key });
}

// ---------------------------------------------------------------------- home

/** The cached launch set plus its cached artwork, or null when none is readable. */

export function loadHomeSet(): Promise<HomeSnapshot | null> {
  return invoke("loadHomeSet", {});
}

/**
 * Arm the artwork queue for the set the page is showing; −1 when every card
 * is cached. The name matters: a Surprise print can save a newer set in the
 * background while the old one is still on screen.
 */
export function refreshHomeArt(builtAt: string): Promise<number> {
  return invoke("refreshHomeArt", { builtAt });
}

export function pollHomeArt(): Promise<number> {
  return invoke("pollHomeArt", {});
}

/** Write a freshly printed set; the reply is `ok` or one error line. */
export function saveHomeSet(set: {
  builtAt: string;
  seeds: HomeSeed[];
  rows: Record<LibraryForm, unknown[]>;
}): Promise<HomeSaveReply> {
  return invoke("saveHomeSet", set);
}

/** The Home print's key check; `hasApiKey` is all it reads. */
export function loadLlmSettings(): Promise<LlmSettingsReply> {
  return invoke("loadLlmSettings", {});
}

// -------------------------------------------------------------- my searches

/** The whole saved list, cards and artwork included; opening one is offline. */
export function loadSavedSearches(): Promise<SavedSearchReply> {
  return invoke("loadSavedSearches", {});
}

/** Create, replace or update one entry; the reply is the whole list again. */
export function saveSavedSearch(draft: SavedSearchDraft): Promise<SavedSearchReply> {
  return invoke("saveSavedSearch", draft);
}

// ------------------------------------------------------------------- create

/** Every project folder that holds at least one concept, newest first. */
export function loadProjects(): Promise<ProjectsReply> {
  return invoke("loadProjects", {});
}

/**
 * The native folder picker for the concept folder; null when cancelled.
 * The pick is only a proposal: the page confirms it before using it.
 */
export function chooseConceptFolder(): Promise<string | null> {
  return invoke("dialog:selectFolder", { title: "Choose a concept folder" });
}

/** Use the picked folder for concepts; the reply says if it was refused. */
export function chooseConceptRoot(path: string): Promise<RootReply> {
  return invoke("chooseConceptRoot", { path });
}

/** Forget the picked folder: concepts go back to Documents/VanGogh. */
export function resetConceptRoot(): Promise<RootReply> {
  return invoke("useDefaultConceptRoot", {});
}

/** Kick off one model call; the reply is the drain generation. */
export function requestCreate(draft: CreateDraft): Promise<number> {
  return invoke("requestCreate", draft);
}

export function pollCreate(generation: number): Promise<CreateReply> {
  return invoke("pollCreate", { generation });
}

/** Rewrite the whole file in place; no history is kept. */
export function requestAdjust(draft: AdjustDraft): Promise<number> {
  return invoke("requestAdjust", draft);
}

export function pollAdjust(generation: number): Promise<CreateReply> {
  return invoke("pollAdjust", { generation });
}

export function loadConcept(path: string): Promise<ConceptReply> {
  return invoke("loadConcept", { path });
}

export function saveConcept(draft: SaveDraft): Promise<ConceptReply> {
  return invoke("saveConcept", draft);
}

export function deleteConcept(path: string): Promise<ActionReply> {
  return invoke("deleteConcept", { path });
}

export function revealConcept(path: string): Promise<ActionReply> {
  return invoke("revealConcept", { path });
}

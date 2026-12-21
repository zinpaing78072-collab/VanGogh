import { useSyncExternalStore } from "react";
import type {
  AppState,
  BrowseState,
  CreateState,
  DomainKey,
  HomeState,
  MyBooksState,
  MyGamesState,
  MyMoviesState,
  Session,
} from "./types";
import type { HomeSeed } from "../bridge/types";

export function emptyBrowse(title: string): BrowseState<never> {
  return {
    status: "idle",
    title,
    items: [],
    error: null,
    query: "",
    kind: "trending",
    refresh: false,
    artwork: {},
  };
}

function emptySession<I, D>(title: string): Session<I, D> {
  return {
    browse: emptyBrowse(title) as BrowseState<I>,
    detail: null,
    view: "browse",
    scrollY: 0,
  };
}

export function emptyHome(): HomeState {
  return {
    status: "idle",
    reveal: 0,
    builtAt: "",
    seeds: [] as HomeSeed[],
    rows: {
      movie: { status: "idle", items: [], error: null, stale: false },
      music: { status: "idle", items: [], error: null, stale: false },
      book: { status: "idle", items: [], error: null, stale: false },
      game: { status: "idle", items: [], error: null, stale: false },
    },
    setRows: { movie: [], music: [], book: [], game: [] },
    art: {},
    query: "",
    kind: "trending",
    mode: "set",
    notice: "",
    busy: false,
    error: null,
    scrollY: 0,
    detailScrollY: 0,
    detail: null,
    detailForm: null,
  };
}

/** No artifact open: the fields the artifact view reads before a load. */
export function emptyArtifact(): CreateState["artifact"] {
  return {
    status: "idle",
    path: "",
    concept: null,
    dirty: false,
    conflict: false,
    adjustBusy: false,
    adjustGeneration: 0,
    adjustNote: "",
    error: null,
    notice: "",
  };
}

export function emptyCreate(): CreateState {
  return {
    status: "idle",
    projects: [],
    root: "",
    defaultRoot: "",
    rootConfirm: "",
    rootError: "",
    error: null,
    seeds: [],
    template: null,
    angle: "",
    language: "en",
    destination: "",
    existingProject: false,
    newProjectName: "",
    lastUsed: "",
    seedFilter: "all",
    notice: "",
    noticeKind: "",
    generating: false,
    generation: 0,
    failure: null,
    artifact: emptyArtifact(),
    filterKind: "all",
    projectName: "",
    discardOpen: false,
  };
}

export function emptyMyGames(): MyGamesState {
  return {
    status: "idle",
    rows: [],
    error: null,
    selectedKey: null,
    notice: "",
  };
}

export function emptyMyBooks(): MyBooksState {
  return {
    status: "idle",
    rows: [],
    error: null,
    baseUrl: "",
    selectedKey: null,
    notice: "",
  };
}

export function emptyMyMovies(): MyMoviesState {
  return {
    status: "idle",
    rows: [],
    error: null,
    baseUrl: "",
    selectedKey: null,
    notice: "",
    art: {},
  };
}

export function initialState(): AppState {
  return {
    activeDomain: "movie",
    view: "home",
    ai: false,
    searchReset: 0,
    settingsReturn: "home",
    profileReturn: "home",
    profileReturnScroll: 0,
    detailReturn: "home",
    collectionId: null,
    collectionReturn: "favorites",
    favoritesScroll: 0,
    collectionScroll: 0,
    profileScroll: 0,
    searchesScroll: 0,
    searchSetScroll: 0,
    profile: {
      // Neutral until `loadAccount` (or dev bypass) fills the signed-in row.
      name: "",
      username: "",
      email: "",
      photo: null,
      banner: null,
      createdAt: "",
      status: "Active",
      editing: false,
      passwordOpen: false,
    },
    account: {
      status: "loading",
      user: null,
      pendingEmail: "",
      error: null,
      notice: "",
      busy: false,
    },
    library: {
      status: "idle",
      items: [],
      collections: [],
      error: null,
      art: {},
      statusFilter: "all",
      formFilter: "all",
      favoritesOnly: false,
      itemFilter: "",
      collectionFilter: "",
    },
    sessions: {
      movie: emptySession("Trending Movies"),
      music: emptySession("Trending Music"),
      book: emptySession("Trending Books"),
      game: emptySession("Trending Games"),
    },
    home: emptyHome(),
    myGames: emptyMyGames(),
    create: emptyCreate(),
    myBooks: emptyMyBooks(),
    myMovies: emptyMyMovies(),
    searches: {
      status: "idle",
      entries: [],
      error: null,
      openId: null,
      updating: false,
      notice: "",
      nameFilter: "",
    },
  };
}

let state: AppState = initialState();
const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function setState(updater: (current: AppState) => AppState): void {
  const next = updater(state);
  if (next === state) return;
  state = next;
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Subscribe to one slice of the store. Select primitives or stable references
 * only — returning a fresh object every call makes useSyncExternalStore loop.
 */
export function useStore<T>(selector: (current: AppState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(state)
  );
}

/** Test seam: reset the module-level store between cases. */
export function resetStore(): void {
  state = initialState();
  listeners.forEach((listener) => listener());
}

export type { AppState, DomainKey };

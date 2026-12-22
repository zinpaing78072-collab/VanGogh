import { DOMAINS } from "../bridge/domains";
import type { AccountReply, AccountView, HomeSet, SongLyricsReply } from "../bridge/types";
import { itemKey } from "../lib/library";
import { emptyArtifact, emptyBrowse, getState, setState } from "./store";
import type {
  AccountState,
  AnySession,
  AppState,
  BrowseState,
  Collection,
  CreateConcept,
  CreateKind,
  CreateProject,
  CreateSeedRef,
  DetailState,
  DomainKey,
  HomeRowState,
  LibraryFormFilter,
  LibraryItem,
  LibraryStatusFilter,
  LocalBook,
  LocalGame,
  LocalMovie,
  ProfileState,
  QueryKind,
  SavedSearch,
  Sessions,
} from "./types";

/**
 * Named transitions. Async work lives in hooks and calls these; nothing here
 * touches the bridge, so the store stays testable in isolation.
 */

const FORMS: DomainKey[] = ["movie", "music", "book", "game"];

function patchSession(
  state: AppState,
  key: DomainKey,
  patch: (session: AnySession) => AnySession
): AppState {
  const current = state.sessions[key];
  const next = patch(current);
  // Identity-preserving: a drain that repeats the same value must not wake
  // every subscriber. The patch functions below already return their slice
  // unchanged in that case.
  if (next === current) return state;
  const sessions = { ...state.sessions, [key]: next };
  return { ...state, sessions: sessions as unknown as Sessions };
}

export function patchBrowse(
  state: AppState,
  key: DomainKey,
  patch: (browse: BrowseState<never>) => BrowseState<never>
): AppState {
  return patchSession(state, key, (session) => {
    const browse = patch(session.browse as BrowseState<never>) as AnySession["browse"];
    return browse === session.browse ? session : ({ ...session, browse } as AnySession);
  });
}

export function patchDetail(
  state: AppState,
  key: DomainKey,
  patch: (detail: DetailState<never> | null) => DetailState<never> | null
): AppState {
  return patchSession(state, key, (session) => {
    const detail = patch(session.detail as DetailState<never> | null) as AnySession["detail"];
    return detail === session.detail ? session : ({ ...session, detail } as AnySession);
  });
}

/**
 * Which slot a detail lives in. A Home card owns `home.detail`, never the
 * form's session slot: opening a Home card must not clobber what the tab had
 * open, and coming back to Home reopens its own detail.
 */
export type DetailOwner = "form" | "home";

function patchDetailOwner(
  state: AppState,
  key: DomainKey,
  owner: DetailOwner,
  patch: (detail: DetailState<never> | null) => DetailState<never> | null
): AppState {
  if (owner === "form") return patchDetail(state, key, patch);
  const detail = patch(state.home.detail as DetailState<never> | null) as DetailState<unknown> | null;
  return detail === state.home.detail ? state : { ...state, home: { ...state.home, detail } };
}

/** The slot a form's visible detail reads: Home's own or the tab's. */
export function detailStateFor<D>(state: AppState, key: DomainKey): DetailState<D> | null {
  const fromHome =
    state.view === "detail" &&
    state.detailReturn === "home" &&
    state.home.detailForm === key;
  return (fromHome ? state.home.detail : state.sessions[key].detail) as DetailState<D> | null;
}

export function patchHome(
  state: AppState,
  patch: (home: AppState["home"]) => AppState["home"]
): AppState {
  const home = patch(state.home);
  return home === state.home ? state : { ...state, home };
}

export function browseTitle(key: DomainKey, kind: QueryKind): string {
  if (kind === "recommend") return "AI Recommendations";
  if (kind === "search") return "Search Results";
  return `Trending ${DOMAINS[key].plural}`;
}

/** Switch the visible form. The session's own view decides browse vs detail. */
export function activateDomain(key: DomainKey): void {
  setState((state) => {
    // From Settings/Profile/My Lists/Favorites the same form's button must
    // still leave the overlay, so only Browse and Detail are "already there"
    // no-ops.
    if (state.activeDomain === key && (state.view === "browse" || state.view === "detail")) {
      return state;
    }
    const target = state.sessions[key];
    const reopenDetail = target.view === "detail" && target.detail !== null;
    return {
      ...state,
      activeDomain: key,
      view: reopenDetail ? "detail" : "browse",
      // A form switch starts a fresh browse/detail chain: Back is the grid.
      detailReturn: "browse",
    };
  });
}

export function saveScroll(key: DomainKey, scrollY: number): void {
  setState((state) => {
    const session = state.sessions[key];
    if (session.scrollY === scrollY) return state;
    return patchSession(state, key, (current) => ({ ...current, scrollY }));
  });
}

export function rememberView(key: DomainKey, view: "browse" | "detail"): void {
  setState((state) =>
    patchSession(state, key, (session) =>
      session.view === view ? session : { ...session, view }
    )
  );
}

/**
 * Start a browse load.
 *
 * A fresh load replaces the grid with the skeleton. A refresh keeps the current
 * cards and artwork painted while the request runs — the snapshot is what the
 * user is looking at, and a failed refresh must not cost them the grid. With
 * nothing to keep (a first-run trending fetch that failed), a refresh still
 * shows the skeleton and still bypasses the cache.
 */
export function startBrowse(
  key: DomainKey,
  kind: QueryKind,
  query: string,
  refresh = false
): void {
  setState((state) => {
    const next = patchBrowse(state, key, (browse) =>
      refresh && browse.items.length > 0
        ? { ...browse, title: browseTitle(key, kind), error: null, query, kind, refresh: true }
        : {
            ...browse,
            status: "loading",
            title: browseTitle(key, kind),
            items: [],
            error: null,
            query,
            kind,
            refresh,
            artwork: {},
          }
    );
    const withDetail = patchDetail(next, key, () => null);
    return {
      ...withDetail,
      activeDomain: key,
      view: "browse",
      sessions: {
        ...withDetail.sessions,
        [key]: { ...withDetail.sessions[key], view: "browse" },
      },
    };
  });
}

export function finishBrowse(key: DomainKey, items: unknown[]): void {
  setState((state) =>
    patchBrowse(state, key, (browse) => ({
      ...browse,
      status: "ready",
      items: items as never[],
      error: null,
      refresh: false,
    }))
  );
}

export function failBrowse(key: DomainKey, error: string): void {
  setState((state) =>
    patchBrowse(state, key, (browse) => ({
      ...browse,
      status: "error",
      items: [],
      error,
      refresh: false,
    }))
  );
}

/**
 * A failed refresh keeps the snapshot on screen and reports above it. With no
 * cards to keep (a first-run fetch), it degrades to the plain error state.
 */
export function failRefresh(key: DomainKey, error: string): void {
  setState((state) =>
    patchBrowse(state, key, (browse) =>
      browse.items.length > 0
        ? { ...browse, status: "ready", error, refresh: false }
        : { ...browse, status: "error", items: [], error, refresh: false }
    )
  );
}

export function setBrowseArtwork(key: DomainKey, id: string, dataUri: string): void {
  if (!dataUri) return;
  setState((state) => {
    // Only the active form's map: a late event for a form the user left is
    // dropped, exactly like the vanilla page's state.domain guard.
    if (state.activeDomain !== key) return state;
    const browse = state.sessions[key].browse;
    if (browse.artwork[id] === dataUri) return state;
    return patchBrowse(state, key, (current) => ({
      ...current,
      artwork: { ...current.artwork, [id]: dataUri },
    }));
  });
}

/** Open one item's detail: loading shell now, the hook fires the request. */
export function openDetail(key: DomainKey, item: unknown): void {
  const from = getState().view;
  const scroll = typeof window === "undefined" ? 0 : window.scrollY;
  setState((state) => {
    const next = patchDetail(state, key, (current) => ({
      status: "loading",
      nonce: (current?.nonce ?? 0) + 1,
      item,
      detail: null,
      art: {},
      error: null,
    }));
    const detailReturn =
      from === "lists" ||
      from === "favorites" ||
      from === "collection" ||
      from === "searchset"
        ? from
        : "browse";
    return {
      ...next,
      activeDomain: key,
      view: "detail",
      detailReturn,
      favoritesScroll: from === "favorites" ? scroll : next.favoritesScroll,
      collectionScroll: from === "collection" ? scroll : next.collectionScroll,
      searchSetScroll: from === "searchset" ? scroll : next.searchSetScroll,
      sessions: {
        ...next.sessions,
        [key]: { ...next.sessions[key], view: "detail" },
      },
    };
  });
}

export function finishDetail(
  key: DomainKey,
  detail: unknown,
  art?: Record<string, string>,
  owner: DetailOwner = "form"
): void {
  setState((state) =>
    patchDetailOwner(state, key, owner, (current) => ({
      status: "ready",
      nonce: current?.nonce ?? 0,
      item: current?.item ?? null,
      detail: detail as never,
      art: { ...(current?.art ?? {}), ...(art ?? {}) },
      lyrics: null,
      error: null,
    }))
  );
}

export function failDetail(
  key: DomainKey,
  error: string,
  owner: DetailOwner = "form"
): void {
  setState((state) =>
    patchDetailOwner(state, key, owner, (current) => ({
      status: "error",
      nonce: current?.nonce ?? 0,
      item: current?.item ?? null,
      detail: null,
      art: current?.art ?? {},
      error,
    }))
  );
}

export function setDetailArt(
  key: DomainKey,
  slot: string,
  dataUri: string,
  owner: DetailOwner = "form"
): void {
  if (!dataUri) return;
  setState((state) =>
    patchDetailOwner(state, key, owner, (current) => {
      if (!current || current.art[slot] === dataUri) return current;
      return { ...current, art: { ...current.art, [slot]: dataUri } };
    })
  );
}

/** The LRCLIB answer for the open song (music only). */
export function setDetailLyrics(
  key: DomainKey,
  lyrics: SongLyricsReply,
  owner: DetailOwner = "form"
): void {
  setState((state) =>
    patchDetailOwner(state, key, owner, (current) => {
      if (!current || current.lyrics === lyrics) return current;
      return { ...current, lyrics };
    })
  );
}

export function backToBrowse(key: DomainKey): void {
  const state = getState();
  const target = state.detailReturn;
  if (target === "home") {
    closeHomeDetail();
    return;
  }
  setState((current) => ({
    ...current,
    // A detail opened from a list returns to that list, not the grid.
    view: target,
    sessions: {
      ...current.sessions,
      [key]: { ...current.sessions[key], view: "browse" },
    },
  }));
  if (target === "favorites") restorePageScroll(state.favoritesScroll);
  else if (target === "collection") restorePageScroll(state.collectionScroll);
  else if (target === "searchset") restorePageScroll(state.searchSetScroll);
}

export function openSettings(): void {
  setState((state) => ({
    ...state,
    settingsReturn: state.view,
    view: "settings",
  }));
}

export function closeSettings(): void {
  setState((state) =>
    state.view !== "settings"
      ? state
      : { ...state, view: state.settingsReturn === "settings" ? "browse" : state.settingsReturn }
  );
}

// ------------------------------------------------------------------ my lists

/**
 * Open My Lists. The sidebar's two entries are the same view with different
 * filters: My Lists shows everything, Favorites pre-selects the star toggle.
 */
export function openLibrary(favoritesOnly = false): void {
  setState((state) => ({
    ...state,
    view: "lists",
    library: {
      ...state.library,
      statusFilter: "all",
      formFilter: "all",
      favoritesOnly,
      itemFilter: "",
    },
  }));
}

/** Escape leaves My Lists for the browse grid. */
export function closeLibrary(): void {
  setState((state) =>
    state.view !== "lists"
      ? state
      : { ...state, view: "browse", library: { ...state.library, itemFilter: "" } }
  );
}

// ------------------------------------------------------------------ my music

/**
 * My Music is a destination of its own, like Favorites: the dock is scoped to
 * the view, so opening it does not touch the active form's session.
 */
export function openMyMusic(): void {
  setState((state) => (state.view === "mymusic" ? state : { ...state, view: "mymusic" }));
}

/** Escape returns to the grid, exactly like My Lists. */
export function closeMyMusic(): void {
  setState((state) => (state.view !== "mymusic" ? state : { ...state, view: "browse" }));
}

// ------------------------------------------------------------------ my games

/**
 * My Games is its own destination, like My Music: the local install index and
 * its detail pane live in their own slice, so opening it never touches a
 * content form's session.
 */
export function openMyGames(): void {
  setState((state) => (state.view === "mygames" ? state : { ...state, view: "mygames" }));
}

/**
 * Escape steps out of one level: an open game detail closes back to the grid,
 * and the grid itself leaves for the browse view.
 */
export function escapeMyGames(): void {
  const state = getState();
  if (state.view !== "mygames") return;
  if (state.myGames.selectedKey) {
    selectMyGame(null);
    return;
  }
  closeMyGames();
}

/** Escape leaves My Games for the browse grid. */
export function closeMyGames(): void {
  setState((state) => (state.view !== "mygames" ? state : { ...state, view: "browse" }));
}

export function startMyGamesLoad(): void {
  setState((state) => ({
    ...state,
    myGames: { ...state.myGames, status: "loading", error: null, notice: "" },
  }));
}

/**
 * A reply — a load or any write — replaces the rows wholesale. The open
 * detail is kept only while its row still exists; a first load stays on the
 * library grid rather than jumping straight into a one-row detail.
 */
export function finishMyGames(rows: LocalGame[]): void {
  setState((state) => {
    const selected =
      state.myGames.selectedKey &&
      rows.some((row) => row.key === state.myGames.selectedKey)
        ? state.myGames.selectedKey
        : null;
    return {
      ...state,
      myGames: {
        ...state.myGames,
        status: "ready",
        rows,
        error: null,
        notice: "",
        selectedKey: selected,
      },
    };
  });
}

export function failMyGames(error: string): void {
  setState((state) => ({
    ...state,
    myGames: { ...state.myGames, status: "error", error, notice: "" },
  }));
}

/** A failed link or launch: the rows stay, one line reports the reason. */
export function noticeMyGames(error: string): void {
  setState((state) => ({ ...state, myGames: { ...state.myGames, notice: error } }));
}

export function clearMyGamesNotice(): void {
  setState((state) =>
    state.myGames.notice === ""
      ? state
      : { ...state, myGames: { ...state.myGames, notice: "" } }
  );
}

export function selectMyGame(key: string | null): void {
  setState((state) =>
    state.myGames.selectedKey === key
      ? state
      : { ...state, myGames: { ...state.myGames, selectedKey: key } }
  );
}

// ------------------------------------------------------------------ my books

/**
 * My Books is its own destination, like My Games: the local PDF index and its
 * reader live in their own slice, so opening it never touches a content form's
 * session.
 */
export function openMyBooks(): void {
  setState((state) => (state.view === "mybooks" ? state : { ...state, view: "mybooks" }));
}

/**
 * Escape steps out of one level: an open book detail closes back to the grid,
 * and the grid itself leaves for the browse view.
 */
export function escapeMyBooks(): void {
  const state = getState();
  if (state.view !== "mybooks") return;
  // The inline PDF reader marks itself open: Escape closes it first, then a
  // second press leaves the detail (the shell's handler sees the marker).
  if (document.querySelector('[data-reader-open="true"]')) return;
  if (state.myBooks.selectedKey) {
    selectMyBook(null);
    return;
  }
  closeMyBooks();
}

/** Escape leaves My Books for the browse grid. */
export function closeMyBooks(): void {
  setState((state) => (state.view !== "mybooks" ? state : { ...state, view: "browse" }));
}

export function startMyBooksLoad(): void {
  setState((state) => ({
    ...state,
    myBooks: { ...state.myBooks, status: "loading", error: null, notice: "" },
  }));
}

/**
 * A reply — a load or any write — replaces the rows wholesale and carries the
 * reader server's base URL. The open detail is kept only while its row still
 * exists; a first load stays on the library grid.
 */
export function finishMyBooks(rows: LocalBook[], baseUrl?: string): void {
  setState((state) => {
    const selected =
      state.myBooks.selectedKey &&
      rows.some((row) => row.key === state.myBooks.selectedKey)
        ? state.myBooks.selectedKey
        : null;
    return {
      ...state,
      myBooks: {
        ...state.myBooks,
        status: "ready",
        rows,
        baseUrl: baseUrl ?? state.myBooks.baseUrl,
        error: null,
        notice: "",
        selectedKey: selected,
      },
    };
  });
}

export function failMyBooks(error: string): void {
  setState((state) => ({
    ...state,
    myBooks: { ...state.myBooks, status: "error", error, notice: "" },
  }));
}

/** A failed link or read: the rows stay, one line reports the reason. */
export function noticeMyBooks(error: string): void {
  setState((state) => ({ ...state, myBooks: { ...state.myBooks, notice: error } }));
}

export function clearMyBooksNotice(): void {
  setState((state) =>
    state.myBooks.notice === ""
      ? state
      : { ...state, myBooks: { ...state.myBooks, notice: "" } }
  );
}

export function selectMyBook(key: string | null): void {
  setState((state) =>
    state.myBooks.selectedKey === key
      ? state
      : { ...state, myBooks: { ...state.myBooks, selectedKey: key } }
  );
}

// ----------------------------------------------------------------- my movies

/**
 * My Movies is its own destination, like My Books: the local video index and
 * its player live in their own slice, so opening it never touches a content
 * form's session.
 */
export function openMyMovies(): void {
  setState((state) => (state.view === "mymovies" ? state : { ...state, view: "mymovies" }));
}

/**
 * Escape steps out of one level: an open movie detail closes back to the grid,
 * and the grid itself leaves for the browse view. The player marks itself open,
 * so the first press stops the film and the second leaves the detail.
 */
export function escapeMyMovies(): void {
  const state = getState();
  if (state.view !== "mymovies") return;
  if (document.querySelector('[data-player-open="true"]')) return;
  if (state.myMovies.selectedKey) {
    selectMyMovie(null);
    return;
  }
  closeMyMovies();
}

/** Escape leaves My Movies for the browse grid. */
export function closeMyMovies(): void {
  setState((state) => (state.view !== "mymovies" ? state : { ...state, view: "browse" }));
}

export function startMyMoviesLoad(): void {
  setState((state) => ({
    ...state,
    myMovies: { ...state.myMovies, status: "loading", error: null, notice: "" },
  }));
}

/**
 * A reply — a load or any write — replaces the rows wholesale and carries the
 * player server's base URL. The open detail is kept only while its row still
 * exists; a first load stays on the library grid.
 */
export function finishMyMovies(rows: LocalMovie[], baseUrl?: string): void {
  setState((state) => {
    const selected =
      state.myMovies.selectedKey &&
      rows.some((row) => row.key === state.myMovies.selectedKey)
        ? state.myMovies.selectedKey
        : null;
    return {
      ...state,
      myMovies: {
        ...state.myMovies,
        status: "ready",
        rows,
        baseUrl: baseUrl ?? state.myMovies.baseUrl,
        error: null,
        notice: "",
        selectedKey: selected,
      },
    };
  });
}

export function failMyMovies(error: string): void {
  setState((state) => ({
    ...state,
    myMovies: { ...state.myMovies, status: "error", error, notice: "" },
  }));
}

/** A failed link or write: the rows stay, one line reports the reason. */
export function noticeMyMovies(error: string): void {
  setState((state) => ({ ...state, myMovies: { ...state.myMovies, notice: error } }));
}

export function clearMyMoviesNotice(): void {
  setState((state) =>
    state.myMovies.notice === ""
      ? state
      : { ...state, myMovies: { ...state.myMovies, notice: "" } }
  );
}

export function selectMyMovie(key: string | null): void {
  setState((state) =>
    state.myMovies.selectedKey === key
      ? state
      : { ...state, myMovies: { ...state.myMovies, selectedKey: key } }
  );
}

/** One poster from the localMoviePoster drain; same URI is a no-op. */
export function setMyMovieArt(key: string, dataUri: string): void {
  setState((state) =>
    state.myMovies.art[key] === dataUri
      ? state
      : {
          ...state,
          myMovies: {
            ...state.myMovies,
            art: { ...state.myMovies.art, [key]: dataUri },
          },
        }
  );
}

// -------------------------------------------------------------- my searches

/**
 * My Searches is a destination, like Favorites. The list is the saved result
 * sets; the set page is one entry, painted from its frozen shelves and art.
 */

export function startSearchesLoad(): void {
  setState((state) =>
    state.searches.status === "loading"
      ? state
      : { ...state, searches: { ...state.searches, status: "loading", error: null } }
  );
}

export function finishSearches(entries: SavedSearch[]): void {
  setState((state) => ({
    ...state,
    searches: { ...state.searches, status: "ready", entries, error: null },
  }));
}

export function failSearches(error: string): void {
  setState((state) => ({
    ...state,
    searches: { ...state.searches, status: "error", entries: [], error },
  }));
}

/** A write reply carries the whole list, the way the library replies do. */
export function replaceSavedSearches(entries: SavedSearch[]): void {
  setState((state) => ({
    ...state,
    searches: { ...state.searches, status: "ready", entries, error: null },
  }));
}

/** The list, restored at the scroll it was left at. */
export function openSearches(): void {
  setState((state) =>
    state.view === "searches" && state.searches.nameFilter === ""
      ? state
      : {
          ...state,
          view: "searches",
          searches: { ...state.searches, openId: null, notice: "", nameFilter: "" },
        }
  );
  restorePageScroll(getState().searchesScroll);
}

/** Apply the My Searches name filter; an empty string shows the full list. */
export function setSearchesFilter(filter: string): void {
  const nameFilter = filter.trim();
  setState((state) =>
    state.searches.nameFilter === nameFilter
      ? state
      : { ...state, searches: { ...state.searches, nameFilter } }
  );
}

/** Escape leaves the list for the browse grid. */
export function closeSearches(): void {
  setState((state) =>
    state.view !== "searches"
      ? state
      : {
          ...state,
          view: "browse",
          searches: { ...state.searches, nameFilter: "" },
        }
  );
}

/** One saved set: the list's scroll is kept for the way back. */
export function openSavedSet(id: string): void {
  const scroll = typeof window === "undefined" ? 0 : window.scrollY;
  setState((state) => ({
    ...state,
    view: "searchset",
    searches: { ...state.searches, openId: id, notice: "", nameFilter: "" },
    searchesScroll: state.view === "searches" ? scroll : state.searchesScroll,
    searchSetScroll: 0,
  }));
  restorePageScroll(0);
}

/** Back from one set to the list, at its own scroll. */
export function closeSavedSet(): void {
  const state = getState();
  if (state.view !== "searchset") return;
  setState((current) => ({
    ...current,
    view: "searches",
    searches: { ...current.searches, openId: null, notice: "", nameFilter: "" },
  }));
  restorePageScroll(state.searchesScroll);
}

export function setSearchesNotice(notice: string): void {
  setState((state) =>
    state.searches.notice === notice
      ? state
      : { ...state, searches: { ...state.searches, notice } }
  );
}

export function setSearchesUpdating(updating: boolean): void {
  setState((state) =>
    state.searches.updating === updating
      ? state
      : { ...state, searches: { ...state.searches, updating } }
  );
}

export function startLibraryLoad(): void {
  setState((state) => ({ ...state, library: { ...state.library, status: "loading", error: null } }));
}

export function finishLibrary(items: LibraryItem[], collections?: Collection[]): void {
  setState((state) => ({
    ...state,
    library: {
      ...state.library,
      status: "ready",
      items,
      collections: collections ?? state.library.collections,
      error: null,
    },
  }));
}

/**
 * Optimistic write: paint one row before its IPC reply lands, so a card's
 * bookmark/star lights on the click itself rather than a round-trip later.
 * The reply replaces the whole list when it arrives; a newer write owns the
 * list in the meantime (see `useLibrary`'s write sequence).
 */
export function upsertLibraryItem(item: LibraryItem): void {
  setState((state) => {
    const key = `${item.form}:${item.id}`;
    const index = state.library.items.findIndex((row) => `${row.form}:${row.id}` === key);
    const items =
      index >= 0
        ? state.library.items.map((row, i) => (i === index ? item : row))
        : [item, ...state.library.items];
    return { ...state, library: { ...state.library, items } };
  });
}

/** Optimistic remove, the bookmark's off direction. */
export function dropLibraryItem(key: string): void {
  setState((state) => {
    const items = state.library.items.filter((row) => `${row.form}:${row.id}` !== key);
    if (items.length === state.library.items.length) return state;
    return { ...state, library: { ...state.library, items } };
  });
}

/** A failed write puts the rows back and reports the error above the queue. */
export function restoreLibrary(items: LibraryItem[], error: string): void {
  setState((state) => ({
    ...state,
    library: { ...state.library, status: "error", items, error },
  }));
}

export function failLibrary(error: string): void {
  setState((state) => ({
    ...state,
    library: { ...state.library, status: "error", items: [], error },
  }));
}

export function setLibraryArt(key: string, dataUri: string): void {
  if (!dataUri) return;
  setState((state) => {
    if (state.library.art[key] === dataUri) return state;
    return {
      ...state,
      library: { ...state.library, art: { ...state.library.art, [key]: dataUri } },
    };
  });
}

export function setLibraryStatusFilter(status: LibraryStatusFilter): void {
  setState((state) => ({ ...state, library: { ...state.library, statusFilter: status } }));
}

export function setLibraryFormFilter(form: LibraryFormFilter): void {
  setState((state) => ({ ...state, library: { ...state.library, formFilter: form } }));
}

export function toggleLibraryFavoritesOnly(): void {
  setState((state) => ({
    ...state,
    library: { ...state.library, favoritesOnly: !state.library.favoritesOnly },
  }));
}

/** Apply the My Saved title filter; an empty string shows every saved row. */
export function setLibraryItemFilter(filter: string): void {
  const itemFilter = filter.trim();
  setState((state) =>
    state.library.itemFilter === itemFilter
      ? state
      : { ...state, library: { ...state.library, itemFilter } }
  );
}

/** Apply the My Collections name filter; an empty string shows every collection. */
export function setCollectionFilter(filter: string): void {
  const collectionFilter = filter.trim();
  setState((state) =>
    state.library.collectionFilter === collectionFilter
      ? state
      : { ...state, library: { ...state.library, collectionFilter } }
  );
}

// ------------------------------------------------- favorites and collections

let pageScrollToken = 0;

/** Only the newest page transition may move the window. */
function restorePageScroll(y: number): void {
  if (typeof window === "undefined") return;
  const token = ++pageScrollToken;
  const target = Number(y) || 0;
  requestAnimationFrame(() => {
    if (token === pageScrollToken) window.scrollTo(0, target);
  });
}

/** The Favorites screen: the shelves over the starred rows. */
export function openFavorites(): void {
  setState((state) =>
    state.view === "favorites" && state.library.collectionFilter === ""
      ? state
      : {
          ...state,
          view: "favorites",
          library: { ...state.library, collectionFilter: "" },
        }
  );
  restorePageScroll(getState().favoritesScroll);
}

export function closeFavorites(): void {
  setState((state) =>
    state.view !== "favorites"
      ? state
      : {
          ...state,
          view: "browse",
          library: { ...state.library, collectionFilter: "" },
        }
  );
}

/**
 * Open one shelf's page. A null id opens a draft: the page has fields but no
 * stored row until the first Save.
 */
export function openCollection(id: number | null): void {
  setState((state) => {
    const fromProfile = state.view === "profile";
    const scroll = typeof window === "undefined" ? 0 : window.scrollY;
    return {
      ...state,
      view: "collection",
      collectionId: id,
      collectionReturn: fromProfile ? "profile" : "favorites",
      favoritesScroll:
        state.view === "favorites" ? scroll : state.favoritesScroll,
      profileScroll: fromProfile ? scroll : state.profileScroll,
      collectionScroll: 0,
      library: { ...state.library, collectionFilter: "" },
    };
  });
  restorePageScroll(0);
}

/** Back to the page the shelf was opened from, at its own scroll. */
export function closeCollection(): void {
  const state = getState();
  if (state.view !== "collection") return;
  const target = state.collectionReturn;
  setState((current) => ({ ...current, view: target, collectionId: null }));
  restorePageScroll(target === "profile" ? state.profileScroll : state.favoritesScroll);
}

/** After a draft's first Save: stay on the page, now editing the stored row. */
export function focusCollection(id: number): void {
  setState((state) =>
    state.collectionId === id ? state : { ...state, collectionId: id, view: "collection" }
  );
}

/** A collection reply: the shelves are replaced wholesale. */
export function setCollections(collections: Collection[]): void {
  setState((state) => {
    if (state.library.collections === collections) return state;
    return { ...state, library: { ...state.library, collections } };
  });
}

/**
 * Optimistic membership, the collection page's tick. The reply replaces the
 * whole list when it lands; `writeSeq` in `useLibrary` keeps only the newest
 * write allowed to apply its reply.
 */
export function setCollectionMembership(
  key: string,
  collectionId: number,
  member: boolean
): void {
  setState((state) => {
    let changed = false;
    const items = state.library.items.map((item) => {
      if (itemKey(item) !== key) return item;
      const has = item.collectionIds.includes(collectionId);
      if (has === member) return item;
      changed = true;
      return {
        ...item,
        collectionIds: member
          ? [...item.collectionIds, collectionId]
          : item.collectionIds.filter((id) => id !== collectionId),
      };
    });
    return changed ? { ...state, library: { ...state.library, items } } : state;
  });
}

/** Profile is an overlay page like Settings: remember what it covered. */
export function openProfile(): void {
  setState((state) => {
    if (state.view === "profile") return state;
    return {
      ...state,
      profileReturn: state.view,
      profileReturnScroll:
        typeof window === "undefined" ? 0 : window.scrollY,
      view: "profile",
    };
  });
}

export function closeProfile(): void {
  const state = getState();
  if (state.view !== "profile") return;
  setState((current) => {
    const profile =
      current.profile.editing || current.profile.passwordOpen
        ? { ...current.profile, editing: false, passwordOpen: false }
        : current.profile;
    const view = current.profileReturn === "profile" ? "browse" : current.profileReturn;
    return { ...current, view, profile };
  });
  restorePageScroll(state.profileReturnScroll);
}

export function startProfileEdit(): void {
  setState((state) =>
    state.profile.editing
      ? state
      : { ...state, profile: { ...state.profile, editing: true, passwordOpen: false } }
  );
}

export function cancelProfileEdit(): void {
  setState((state) =>
    state.profile.editing || state.profile.passwordOpen
      ? { ...state, profile: { ...state.profile, editing: false, passwordOpen: false } }
      : state
  );
}

/**
 * The profile editor's `saveProfile` succeeded: store the canonical account
 * row the backend returned, close the dialog, and keep the signed-in pill in
 * sync. Errors never reach here, so a refused edit leaves the old profile.
 */
export function profileSaved(account: AccountView): void {
  setState((state) => ({
    ...state,
    profile: {
      ...profileFromAccount(state.profile, account),
      editing: false,
    },
    account: state.account.user
      ? { ...state.account, user: account }
      : state.account,
  }));
}

/** The Change Password dialog stacks over the still-open editor. */
export function openProfilePassword(): void {
  setState((state) =>
    state.profile.passwordOpen
      ? state
      : { ...state, profile: { ...state.profile, passwordOpen: true } }
  );
}

export function closeProfilePassword(): void {
  setState((state) =>
    state.profile.passwordOpen
      ? { ...state, profile: { ...state.profile, passwordOpen: false } }
      : state
  );
}

/** Escape closes the password dialog, then the editor, then the page. */
export function escapeProfile(): void {
  const state = getState();
  if (state.view !== "profile") return;
  if (state.profile.passwordOpen) closeProfilePassword();
  else if (state.profile.editing) cancelProfileEdit();
  else closeProfile();
}

export function toggleAi(): void {
  setState((state) => ({ ...state, ai: !state.ai }));
}

// --------------------------------------------------------------------- home

/** A blank set row is a row that has not loaded yet. */
function homeRow(status: HomeRowState["status"], items: unknown[] = []): HomeRowState {
  return { status, items, error: null, stale: false };
}

export function startHomeLoad(): void {
  setState((state) =>
    patchHome(state, (home) =>
      home.status === "loading" ? home : { ...home, status: "loading", error: null }
    )
  );
}

/** The set is ready: paint its four rows with any cached artwork, and keep a copy for restores. */
export function finishHomeSet(set: HomeSet, art: Record<string, string> = {}): void {
  const rows = set.rows;
  setState((state) =>
    patchHome(state, (home) => ({
      ...home,
      status: "ready",
      error: null,
      // The page re-keys every rail card on this: a revealed set replays the
      // staggered entrance, even when some picks repeat from the last one.
      reveal: home.reveal + 1,
      builtAt: set.builtAt ?? "",
      seeds: set.seeds ?? [],
      setRows: {
        movie: rows.movie ?? [],
        music: rows.music ?? [],
        book: rows.book ?? [],
        game: rows.game ?? [],
      },
      rows: {
        movie: homeRow("ready", rows.movie ?? []),
        music: homeRow("ready", rows.music ?? []),
        book: homeRow("ready", rows.book ?? []),
        game: homeRow("ready", rows.game ?? []),
      },
      art: { ...art },
      mode: "set",
      query: "",
      kind: "trending",
      notice: "",
      busy: false,
      detail: null,
      detailForm: null,
    }))
  );
}

export function failHomeSet(error: string): void {
  setState((state) =>
    patchHome(state, (home) => ({ ...home, status: "error", error }))
  );
}

/** Blank submit / Home click: back to the cached set, firing nothing. */
export function restoreHomeSet(): void {
  setState((state) => {
    const next = resetHomeState(state);
    return next.view === "home" ? next : { ...next, view: "home" };
  });
}

/**
 * Home back on its cached set, out of any search or detail. The view is left
 * alone: the sidebar reset uses this while another page is still visible.
 */
function resetHomeState(state: AppState): AppState {
  return patchHome(state, (home) =>
    home.mode === "set" &&
    home.status === "ready" &&
    home.query === "" &&
    home.kind === "trending" &&
    home.detail === null &&
    home.notice === "" &&
    !home.busy
      ? home
      : {
          ...home,
          mode: "set",
          query: "",
          kind: "trending",
          notice: "",
          busy: false,
          detail: null,
          detailForm: null,
          rows: {
            movie: homeRow("ready", home.setRows.movie),
            music: homeRow("ready", home.setRows.music),
            book: homeRow("ready", home.setRows.book),
            game: homeRow("ready", home.setRows.game),
          },
        }
  );
}

/**
 * The sidebar's double-click reset: every stored query is dropped. Home goes
 * back to its cached set, and a form that carried a search is rewound to a
 * blank trending browse, so its next visit loads trending afresh instead of
 * restoring a stale grid under an empty search box.
 */
export function resetSearches(): void {
  setState((state) => {
    let next = resetHomeState(state);
    for (const key of FORMS) {
      const session = next.sessions[key];
      if (session.browse.kind === "trending" && session.browse.query === "") continue;
      next = patchSession(next, key, () => ({
        browse: emptyBrowse(browseTitle(key, "trending")) as AnySession["browse"],
        detail: null,
        view: "browse",
        scrollY: 0,
      }) as AnySession);
    }
    // The box is uncontrolled, so the Header needs a nudge even when the
    // stored query was already empty but the user had typed without submitting.
    return { ...next, searchReset: state.searchReset + 1 };
  });
}

/** A Home search: four independent loads, all cleared to skeletons at once. */
export function startHomeSearch(query: string, kind: QueryKind): void {
  setState((state) => ({
    ...state,
    view: "home",
    home: {
      ...state.home,
      mode: "search",
      query,
      kind,
      notice: "",
      busy: false,
      detail: null,
      detailForm: null,
      rows: {
        movie: homeRow("loading"),
        music: homeRow("loading"),
        book: homeRow("loading"),
        game: homeRow("loading"),
      },
    },
  }));
}

export function startHomeRow(key: DomainKey): void {
  setState((state) =>
    patchHome(state, (home) => ({
      ...home,
      rows: {
        ...home.rows,
        // Keep the cards the row already had: a superseded load restores them
        // instead of blanking the shelf.
        [key]: { ...homeRow("loading"), items: home.rows[key].items },
      },
    }))
  );
}

export function finishHomeRow(key: DomainKey, items: unknown[]): void {
  setState((state) =>
    patchHome(state, (home) => ({
      ...home,
      rows: {
        ...home.rows,
        [key]: homeRow("ready", items),
      },
    }))
  );
}

export function failHomeRow(key: DomainKey, error: string): void {
  setState((state) =>
    patchHome(state, (home) => ({
      ...home,
      rows: { ...home.rows, [key]: { status: "error", items: [], error, stale: false } },
    }))
  );
}

/**
 * A newer request for the same form won. That is not an error: the row keeps
 * what it had and offers Retry.
 */
export function staleHomeRow(key: DomainKey): void {
  setState((state) =>
    patchHome(state, (home) => {
      const row = home.rows[key];
      return {
        ...home,
        rows: {
          ...home.rows,
          [key]: {
            ...row,
            status: row.items.length ? "ready" : "empty",
            stale: true,
            error: null,
          },
        },
      };
    })
  );
}

export function setHomeNotice(notice: string): void {
  setState((state) =>
    patchHome(state, (home) => (home.notice === notice ? home : { ...home, notice }))
  );
}

export function setHomeBusy(busy: boolean): void {
  setState((state) =>
    patchHome(state, (home) => (home.busy === busy ? home : { ...home, busy }))
  );
}

export function setHomeArt(key: string, dataUri: string): void {
  if (!dataUri) return;
  setState((state) => {
    if (state.home.art[key] === dataUri) return state;
    const form = key.slice(0, key.indexOf(":")) as DomainKey;
    const id = key.slice(key.indexOf(":") + 1);
    const rows = state.home.rows[form];
    if (!rows) return state;
    const known = rows.items.some((item) => {
      const record = item as Record<string, unknown>;
      return String(record.id ?? record.workKey ?? "") === id;
    });
    if (!known) return state;
    return patchHome(state, (home) => ({
      ...home,
      art: { ...home.art, [key]: dataUri },
    }));
  });
}

export function saveHomeScroll(scrollY: number): void {
  setState((state) =>
    patchHome(state, (home) => (home.scrollY === scrollY ? home : { ...home, scrollY }))
  );
}

export function saveHomeDetailScroll(scrollY: number): void {
  setState((state) =>
    patchHome(state, (home) =>
      home.detailScrollY === scrollY ? home : { ...home, detailScrollY: scrollY }
    )
  );
}

/** Open a Home card in Home's own detail slot. The tabs stay untouched. */
export function openHomeDetail(key: DomainKey, item: unknown): void {
  const scroll = typeof window === "undefined" ? 0 : window.scrollY;
  setState((state) => ({
    ...state,
    activeDomain: key,
    view: "detail",
    detailReturn: "home",
    home: {
      ...state.home,
      scrollY: scroll,
      detailForm: key,
      detail: {
        status: "loading",
        nonce: (state.home.detail?.nonce ?? 0) + 1,
        item,
        detail: null,
        art: {},
        error: null,
      },
    },
  }));
}

/** Back/Escape from a Home detail: one level up, at Home's scroll. */
export function closeHomeDetail(): void {
  const y = getState().home.scrollY;
  setState((state) => ({
    ...state,
    view: "home",
    home: { ...state.home, detail: null, detailForm: null },
  }));
  restorePageScroll(y);
}

/** Current session snapshot, for hooks that need the active form's data. */
export function activeSession(): AnySession {
  const state = getState();
  return state.sessions[state.activeDomain];
}

// ------------------------------------------------------------------- account

function patchAccount(
  state: AppState,
  patch: (account: AccountState) => AccountState
): AppState {
  const account = patch(state.account);
  return account === state.account ? state : { ...state, account };
}

/**
 * The launch read (or the error card's Retry) is in flight. `busy` clears here
 * because a load supersedes any in-flight submit and no drain is left to clear
 * the form's button.
 */
export function startAccountLoad(): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      status: "loading",
      error: null,
      notice: "",
      busy: false,
    }))
  );
}
// --------------------------------------------------------------------- create

/** A saved work as a seed: title, year and whatever metadata already exists. */
export function seedFromLibraryItem(item: LibraryItem): CreateSeedRef {
  return {
    id: itemKey(item),
    title: item.title,
    form: item.form,
    year: item.year,
    meta: item.meta,
    overview: item.overview,
    fields: [],
  };
}

/** A finished concept as a seed: its title and every recognised field. */
export function seedFromConcept(concept: CreateConcept): CreateSeedRef {
  return {
    id: `concept:${concept.path}`,
    title: concept.title,
    form: "concept",
    year: 0,
    meta: concept.kind,
    overview: "",
    fields: concept.fields,
    conceptPath: concept.path,
  };
}

function patchCreate(state: AppState, patch: (create: AppState["create"]) => AppState["create"]): AppState {
  const create = patch(state.create);
  return create === state.create ? state : { ...state, create };
}

const CREATE_LIMIT = 5;

/**
 * A document with unsaved edits may not be left silently. The whole artifact
 * is one save unit, so one prompt covers every exit (sidebar, breadcrumb, a
 * link to another concept).
 */
let pendingCreateExit: (() => void) | null = null;

export function guardCreateExit(next: () => void): void {
  const state = getState();
  if (state.view === "artifact" && state.create.artifact.dirty) {
    pendingCreateExit = next;
    setState((current) =>
      patchCreate(current, (create) => ({ ...create, discardOpen: true }))
    );
    return;
  }
  next();
}

export function cancelCreateDiscard(): void {
  pendingCreateExit = null;
  setState((state) =>
    state.create.discardOpen
      ? patchCreate(state, (create) => ({ ...create, discardOpen: false }))
      : state
  );
}

export function confirmCreateDiscard(): void {
  const next = pendingCreateExit;
  pendingCreateExit = null;
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      discardOpen: false,
      artifact: { ...create.artifact, dirty: false },
    }))
  );
  next?.();
}

/** Create's run sheet. Guarded so a dirty artifact asks before leaving. */
export function openCreate(options?: {
  seeds?: CreateSeedRef[];
  notice?: string;
  noticeKind?: string;
}): void {
  guardCreateExit(() =>
    setState((state) => ({
      ...patchCreate(state, (create) => ({
        ...create,
        seeds: options?.seeds ? options.seeds.slice(0, CREATE_LIMIT) : create.seeds,
        notice: options?.notice ?? (options?.seeds ? create.notice : ""),
        noticeKind: options?.noticeKind ?? (options?.seeds ? create.noticeKind : ""),
      })),
      view: "create",
    }))
  );
}

/**
 * The signed-in account row is the source of truth for the profile page, so
 * the identity, username, media and start date all follow the stored row.
 * `signedIn` runs this on launch/sign-in and `profileSaved` on a save reply.
 */
function profileFromAccount(profile: ProfileState, account: AccountView): ProfileState {
  return {
    ...profile,
    name: account.name || profile.name,
    username: account.username || profile.username,
    email: account.email || profile.email,
    photo: account.photo,
    banner: account.banner,
    createdAt: Number.isFinite(account.createdAt)
      ? new Date(account.createdAt * 1000).toISOString()
      : profile.createdAt,
  };
}

/** Enter the shell for {@code user}: the gate slides away and the sketch aligns. */
function signedIn(state: AppState, user: AccountView): AppState {
  return {
    ...state,
    account: {
      ...state.account,
      status: "signed-in",
      user,
      error: null,
      notice: "",
      busy: false,
    },
    profile: profileFromAccount(state.profile, user),
  };
}

/** `loadAccount` settled: paint the gate screen the Java side chose. */
export function finishAccountLoad(reply: AccountReply): void {
  setState((state) => {
    const account = state.account;
    switch (reply.status) {
      case "ok":
        return reply.account
          ? signedIn(state, reply.account)
          : {
              ...state,
              account: {
                ...account,
                status: "error",
                error: "The account reply carried no user.",
                busy: false,
              },
            };
      case "signup":
        return {
          ...state,
          account: { ...account, status: "signup", user: null, error: null, busy: false },
        };
      case "signed-out":
        return {
          ...state,
          account: { ...account, status: "signed-out", user: null, error: null, busy: false },
        };
      case "error":
        return {
          ...state,
          account: {
            ...account,
            status: "error",
            error: reply.error || "Could not read the account.",
            busy: false,
          },
        };
      default:
        return {
          ...state,
          account: {
            ...account,
            status: "error",
            error: "Unexpected account reply: " + reply.status,
            busy: false,
          },
        };
    }
  });
}

/** A form submit started: disable its button and clear the last message. */
export function startAccountBusy(): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      busy: true,
      error: null,
      notice: "",
    }))
  );
}

/** A form submit failed. The screen stays; the message sits under the fields. */
export function failAccount(error: string): void {
  setState((state) =>
    patchAccount(state, (account) => ({ ...account, error, busy: false }))
  );
}

/** The code went out for a first-run signup: keep the address on the form. */
export function accountSignUpSent(email: string, notice: string): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      status: "verify",
      pendingEmail: email,
      error: null,
      notice,
      busy: false,
    }))
  );
}

/** The mailed code was correct: the shell may mount. */
export function accountConfirmed(user: AccountView): void {
  setState((state) => signedIn(state, user));
}

/**
 * A claimed profile with no session: the gate's sign-in form. Signing out lands
 * here too, so the half-finished signup state goes with the session.
 */
export function accountSignedOut(): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      status: "signed-out",
      user: null,
      pendingEmail: "",
      error: null,
      notice: "",
      busy: false,
    }))
  );
}
export function openProjects(): void {
  guardCreateExit(() =>
    setState((state) => (state.view === "projects" ? state : { ...state, view: "projects" }))
  );
}

export function openProject(name: string): void {
  if (!name) return;
  guardCreateExit(() =>
    setState((state) => ({
      ...patchCreate(state, (create) => ({
        ...create,
        projectName: name,
        filterKind: "all",
      })),
      view: "project",
    }))
  );
}

/** Open one concept file. The artifact view reloads it from disk. */
export function openArtifact(path: string): void {
  if (!path) return;
  guardCreateExit(() =>
    setState((state) => ({
      ...patchCreate(state, (create) => ({
        ...create,
        artifact: {
          status: "loading",
          path,
          concept: null,
          dirty: false,
          conflict: false,
          adjustBusy: false,
          adjustGeneration: 0,
          adjustNote: "",
          error: null,
          notice: "",
        },
      })),
      view: "artifact",
    }))
  );
}

/** The Favorites collection bridge: up to five works ticked, the rest named. */
export function openCreateFromCollection(
  items: LibraryItem[],
  collectionTitle: string,
  total: number
): void {
  const seeds = items.slice(0, CREATE_LIMIT).map(seedFromLibraryItem);
  const remainder = Math.max(0, total - seeds.length);
  openCreate({
    seeds,
    notice:
      remainder > 0
        ? `${remainder} more in “${collectionTitle}” — swap seeds in the picker.`
        : `Loaded ${seeds.length} ${seeds.length === 1 ? "work" : "works"} from “${collectionTitle}”.`,
    noticeKind: "collection",
  });
}

/**
 * One guarded entry into the run sheet, so a dirty artifact asks before the
 * destination also changes behind the prompt.
 */
function openCreateAt(patch: (create: AppState["create"]) => AppState["create"]): void {
  guardCreateExit(() =>
    setState((state) => ({
      ...patchCreate(state, patch),
      view: "create",
    }))
  );
}

/** Sign in's Forgot password? link: the reset-request form. */
export function accountForgotPassword(): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      status: "forgot",
      pendingEmail: "",
      error: null,
      notice: "",
      busy: false,
    }))
  );
}

/** The reset code went out: the reset form, carrying the address. */
export function accountResetCodeSent(email: string, notice: string): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      status: "reset",
      pendingEmail: email,
      error: null,
      notice,
      busy: false,
    }))
  );
}

/** The new password was written: back to sign-in with the success notice. */
export function accountPasswordReset(notice: string): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      status: "signed-out",
      user: null,
      pendingEmail: "",
      error: null,
      notice,
      busy: false,
    }))
  );
}

/** Back from the forgot / reset screens: the clean sign-in form. */
export function accountBackToSignIn(): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      status: "signed-out",
      pendingEmail: "",
      error: null,
      notice: "",
      busy: false,
    }))
  );
}

/** A resend landed: stay on the code screen and say what happened. */
export function accountNotice(notice: string): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      error: null,
      notice,
      busy: false,
    }))
  );
}
/** A blank new-project name, for the Projects screen's New project button. */
export function beginNewCreateProject(): void {
  openCreateAt((create) => ({
    ...create,
    destination: "",
    existingProject: false,
    newProjectName: "",
    failure: null,
  }));
}

/** Start a creation already pointed at an existing project. */
export function beginCreateInProject(name: string): void {
  openCreateAt((create) => ({
    ...create,
    destination: name,
    existingProject: true,
    newProjectName: "",
    lastUsed: name,
    failure: null,
  }));
}

/** A project shelf's empty slot: same project, template preselected. */
export function beginCreateInProjectKind(name: string, kind: CreateKind): void {
  openCreateAt((create) => ({
    ...create,
    destination: name,
    existingProject: true,
    newProjectName: "",
    lastUsed: name,
    template: kind,
    failure: null,
  }));
}

/** Add a finished concept as a seed and preselect its project. */
export function startCreateFromConcept(concept: CreateConcept): void {
  guardCreateExit(() =>
    setState((state) => {
      const id = `concept:${concept.path}`;
      const exists = state.create.seeds.some((seed) => seed.id === id);
      const full = state.create.seeds.length >= CREATE_LIMIT;
      const seeds =
        exists || full ? state.create.seeds : [...state.create.seeds, seedFromConcept(concept)];
      const notice = exists
        ? "Already a seed."
        : full
          ? "Five seeds maximum."
          : `Added “${concept.title}” as a seed.`;
      return {
        ...patchCreate(state, (create) => ({
          ...create,
          seeds,
          destination: concept.project,
          existingProject: true,
          newProjectName: "",
          lastUsed: concept.project,
          notice,
          noticeKind: exists ? "" : full ? "limit" : "concept",
        })),
        view: "create",
      };
    })
  );
}

export function startCreateLoad(): void {
  setState((state) =>
    state.create.status === "loading"
      ? state
      : patchCreate(state, (create) => ({ ...create, status: "loading", error: null }))
  );
}

export function finishCreateLoad(
  root: string,
  defaultRoot: string,
  projects: CreateProject[]
): void {
  setState((state) =>
    patchCreate(state, (create) => {
      let destination = create.destination;
      let existingProject = create.existingProject;
      if (!destination && !create.newProjectName && projects.length > 0) {
        const preferred =
          projects.find((project) => project.name === create.lastUsed) ?? projects[0]!;
        destination = preferred.name;
        existingProject = true;
      }
      if (destination && !projects.some((project) => project.name === destination)) {
        destination = "";
        existingProject = false;
      }
      return {
        ...create,
        status: "ready",
        root,
        defaultRoot,
        projects,
        destination,
        existingProject,
        error: null,
      };
    })
  );
}

export function failCreateLoad(error: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      status: "error",
      error,
      projects: [],
    }))
  );
}

/**
 * The signup form, from the code screen's Back or sign-in's Sign up link.
 * There is no `clearPending` command in this slice: the next `requestSignUp`
 * replaces the Java-side pending signup, so only the page's copy of the address
 * is dropped.
 */
export function accountBackToSignUp(): void {
  setState((state) =>
    patchAccount(state, (account) => ({
      ...account,
      status: "signup",
      pendingEmail: "",
      error: null,
      notice: "",
      busy: false,
    }))
  );
}
/**
 * The chosen folder is not on disk. Deliberately not an empty list: an empty
 * folder is a normal start, a missing one is not, and the page has to say which
 * folder went missing instead of offering a fresh library.
 */
export function failCreateUnavailable(
  root: string,
  defaultRoot: string,
  error: string | null
): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      status: "unavailable",
      root,
      defaultRoot,
      error,
      projects: [],
      destination: "",
      existingProject: false,
    }))
  );
}

/** A picked folder, waiting for the confirm that explains what a switch does. */
export function openRootConfirm(path: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      rootConfirm: path,
      rootError: path ? "" : create.rootError,
    }))
  );
}

export function cancelRootConfirm(): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.rootConfirm
        ? { ...create, rootConfirm: "", rootError: "" }
        : create
    )
  );
}

/** A refused pick: the message sits under the folder control until it is fixed. */
export function failRootPick(error: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({ ...create, rootConfirm: "", rootError: error }))
  );
}

/** An open artifact belongs to the folder it was opened under: a switch closes it. */
export function closeCreateArtifact(): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.artifact.path === "" ? create : { ...create, artifact: emptyArtifact() }
    )
  );
}

/** Run `next` after the dirty prompt is answered; Keep editing abandons it. */
export function discardThen(next: () => void): void {
  pendingCreateExit = next;
  setState((state) =>
    patchCreate(state, (create) =>
      create.discardOpen ? create : { ...create, discardOpen: true }
    )
  );
}

export function setCreateTemplate(kind: CreateKind): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.template === kind ? create : { ...create, template: kind, failure: null }
    )
  );
}

export function setCreateAngle(angle: string): void {
  setState((state) =>
    patchCreate(state, (create) => (create.angle === angle ? create : { ...create, angle }))
  );
}

export function setCreateLanguage(language: AppState["create"]["language"]): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.language === language ? create : { ...create, language }
    )
  );
}

export function setCreateSeedFilter(filter: AppState["create"]["seedFilter"]): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.seedFilter === filter ? create : { ...create, seedFilter: filter }
    )
  );
}

export function toggleCreateSeed(seed: CreateSeedRef): void {
  setState((state) =>
    patchCreate(state, (create) => {
      const at = create.seeds.findIndex((picked) => picked.id === seed.id);
      if (at >= 0) {
        return {
          ...create,
          seeds: create.seeds.filter((picked) => picked.id !== seed.id),
          notice: "",
          noticeKind: "",
        };
      }
      if (create.seeds.length >= CREATE_LIMIT) {
        return { ...create, notice: "Five seeds maximum.", noticeKind: "limit" };
      }
      return {
        ...create,
        seeds: [...create.seeds, seed],
        notice: "",
        noticeKind: "",
        failure: null,
      };
    })
  );
}

/** Deselects every picked seed at once. */
export function clearCreateSeeds(): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.seeds.length === 0 && !create.notice && !create.noticeKind && !create.failure
        ? create
        : { ...create, seeds: [], notice: "", noticeKind: "", failure: null }
    )
  );
}

export function removeCreateSeed(id: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      seeds: create.seeds.filter((seed) => seed.id !== id),
      notice: "",
      noticeKind: "",
    }))
  );
}

export function addTypedCreateSeed(text: string): void {
  const title = text.trim();
  if (!title) return;
  setState((state) =>
    patchCreate(state, (create) => {
      if (create.seeds.length >= CREATE_LIMIT) {
        return { ...create, notice: "Five seeds maximum.", noticeKind: "limit" };
      }
      const id = `typed:${Date.now()}:${create.seeds.length}`;
      return {
        ...create,
        seeds: [...create.seeds, { id, title, form: "typed", year: 0, meta: "", overview: "", fields: [] }],
        notice: "",
        noticeKind: "",
        failure: null,
      };
    })
  );
}

export function setCreateDestination(name: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      destination: name,
      existingProject: true,
      newProjectName: "",
      lastUsed: name,
    }))
  );
}

/** A new project name: no folder exists until the first concept is written. */
export function setCreateNewProject(name: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      newProjectName: name,
      destination: "",
      existingProject: false,
      notice: "",
    }))
  );
}

export function clearCreateNewProject(): void {
  setState((state) =>
    patchCreate(state, (create) => ({ ...create, newProjectName: "" }))
  );
}

export function setCreateNotice(notice: string, noticeKind = ""): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.notice === notice && create.noticeKind === noticeKind
        ? create
        : { ...create, notice, noticeKind }
    )
  );
}

export function dismissCreateNotice(): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.notice || create.noticeKind
        ? { ...create, notice: "", noticeKind: "" }
        : create
    )
  );
}

export function startCreateGeneration(): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      generating: true,
      failure: null,
      notice: "",
    }))
  );
}

export function setCreateGeneration(generation: number): void {
  setState((state) =>
    patchCreate(state, (create) => ({ ...create, generation }))
  );
}

/** The drain's done: the file already exists, so show its artifact. */
export function finishCreateGeneration(concept: CreateConcept): void {
  setState((state) => ({
    ...patchCreate(state, (create) => ({
      ...create,
      generating: false,
      failure: null,
      destination: concept.project,
      existingProject: true,
      newProjectName: "",
      lastUsed: concept.project,
      artifact: {
        status: "ready",
        path: concept.path,
        concept,
        dirty: false,
        conflict: false,
        adjustBusy: false,
        adjustGeneration: 0,
        adjustNote: "",
        error: null,
        notice: `Saved to ${concept.project}.`,
      },
    })),
    view: "artifact",
  }));
}

export function failCreateGeneration(error: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      generating: false,
      failure: error,
    }))
  );
}

export function setCreateFilter(filter: AppState["create"]["filterKind"]): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.filterKind === filter ? create : { ...create, filterKind: filter }
    )
  );
}

// ---------------------------------------------------------------- artifact

export function finishArtifactLoad(concept: CreateConcept): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: {
        ...create.artifact,
        status: "ready",
        path: concept.path,
        concept,
        dirty: false,
        conflict: false,
        error: null,
        notice: "",
      },
    }))
  );
}

export function failArtifactLoad(error: string, vanished = false): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: {
        ...create.artifact,
        status: vanished ? "vanished" : "error",
        concept: vanished ? null : create.artifact.concept,
        error,
        dirty: false,
      },
    }))
  );
}

export function markArtifactDirty(): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.artifact.dirty
        ? create
        : { ...create, artifact: { ...create.artifact, dirty: true } }
    )
  );
}

export function setArtifactConflict(conflict: boolean): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: { ...create.artifact, conflict },
    }))
  );
}

export function finishArtifactSave(concept: CreateConcept): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: {
        ...create.artifact,
        status: "ready",
        path: concept.path,
        concept,
        dirty: false,
        conflict: false,
        error: null,
        notice: `Saved to ${concept.project}.`,
      },
    }))
  );
}

export function failArtifactSave(error: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: { ...create.artifact, error },
    }))
  );
}

export function setArtifactNotice(notice: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: { ...create.artifact, notice },
    }))
  );
}

export function setAdjustNote(note: string): void {
  setState((state) =>
    patchCreate(state, (create) =>
      create.artifact.adjustNote === note
        ? create
        : { ...create, artifact: { ...create.artifact, adjustNote: note } }
    )
  );
}

export function startArtifactAdjust(): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: { ...create.artifact, adjustBusy: true, error: null, notice: "" },
    }))
  );
}

export function finishArtifactAdjust(concept: CreateConcept): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: {
        ...create.artifact,
        status: "ready",
        path: concept.path,
        concept,
        dirty: false,
        conflict: false,
        adjustBusy: false,
        adjustGeneration: 0,
        adjustNote: "",
        error: null,
        notice: "Saved · just now",
      },
    }))
  );
}

export function failArtifactAdjust(error: string): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: { ...create.artifact, adjustBusy: false, error },
    }))
  );
}

export function setArtifactAdjustGeneration(generation: number): void {
  setState((state) =>
    patchCreate(state, (create) => ({
      ...create,
      artifact: { ...create.artifact, adjustGeneration: generation },
    }))
  );
}

/**
 * Inline edits keep the whole artifact in one place: the loaded concept is
 * replaced field by field, and the dirty flag is the page's only save prompt.
 */
export function updateArtifactField(label: string, value: string): void {
  setState((state) =>
    patchCreate(state, (create) => {
      const concept = create.artifact.concept;
      if (!concept) return create;
      const fields = concept.fields.slice();
      const at = fields.findIndex(
        (field) => field.label.toLowerCase() === label.toLowerCase()
      );
      const next = value.trim();
      if (at >= 0) {
        if (next) {
          fields[at] = { label: fields[at]!.label, value };
        } else {
          fields.splice(at, 1);
        }
      } else if (next) {
        fields.push({ label, value });
      }
      return {
        ...create,
        artifact: {
          ...create.artifact,
          concept: { ...concept, fields },
          dirty: true,
          error: null,
        },
      };
    })
  );
}

export function updateArtifactProse(index: number, value: string): void {
  setState((state) =>
    patchCreate(state, (create) => {
      const concept = create.artifact.concept;
      if (!concept) return create;
      const prose = concept.prose.slice();
      while (prose.length <= index) prose.push("");
      prose.splice(index, 1, value);
      return {
        ...create,
        artifact: {
          ...create.artifact,
          concept: { ...concept, prose },
          dirty: true,
          error: null,
        },
      };
    })
  );
}

export function updateArtifactRaw(value: string): void {
  setState((state) =>
    patchCreate(state, (create) => {
      const concept = create.artifact.concept;
      if (!concept) return create;
      return {
        ...create,
        artifact: {
          ...create.artifact,
          concept: { ...concept, raw: value },
          dirty: true,
          error: null,
        },
      };
    })
  );
}


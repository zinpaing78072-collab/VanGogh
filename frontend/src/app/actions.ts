import { DOMAINS } from "../bridge/domains";
import type { AccountReply, AccountView, HomeSet, SongLyricsReply } from "../bridge/types";
import { itemKey } from "../lib/library";
import { emptyBrowse, getState, setState } from "./store";
import type {
  AccountState,
  AnySession,
  AppState,
  BrowseState,
  Collection,
  DetailState,
  DomainKey,
  HomeRowState,
  LibraryFormFilter,
  LibraryItem,
  LibraryStatusFilter,
  ProfileFields,
  ProfileState,
  QueryKind,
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
      from === "lists" || from === "favorites" || from === "collection"
        ? from
        : "browse";
    return {
      ...next,
      activeDomain: key,
      view: "detail",
      detailReturn,
      favoritesScroll: from === "favorites" ? scroll : next.favoritesScroll,
      collectionScroll: from === "collection" ? scroll : next.collectionScroll,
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
    },
  }));
}

/** Escape leaves My Lists for the browse grid. */
export function closeLibrary(): void {
  setState((state) => (state.view !== "lists" ? state : { ...state, view: "browse" }));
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
  setState((state) => (state.view === "favorites" ? state : { ...state, view: "favorites" }));
  restorePageScroll(getState().favoritesScroll);
}

export function closeFavorites(): void {
  setState((state) => (state.view !== "favorites" ? state : { ...state, view: "browse" }));
}

/**
 * Open one shelf's page. A null id opens a draft: the page has fields but no
 * stored row until the first Save.
 */
export function openCollection(id: number | null): void {
  setState((state) => ({
    ...state,
    view: "collection",
    collectionId: id,
    collectionReturn: "favorites",
    favoritesScroll:
      state.view === "favorites" && typeof window !== "undefined"
        ? window.scrollY
        : state.favoritesScroll,
    collectionScroll: 0,
  }));
  restorePageScroll(0);
}

/** Back to Favorites at the scroll the page was left at. */
export function closeCollection(): void {
  const state = getState();
  if (state.view !== "collection") return;
  setState((current) => ({ ...current, view: current.collectionReturn, collectionId: null }));
  restorePageScroll(state.favoritesScroll);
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

/** Profile is an overlay page like Settings: remember what it covered. */export function openProfile(): void {
  setState((state) => {
    if (state.view === "profile") return state;
    return {
      ...state,
      profileReturn: state.view,
      view: "profile",
    };
  });
}

export function closeProfile(): void {
  setState((state) => {
    if (state.view !== "profile") return state;
    const profile =
      state.profile.editing || state.profile.passwordOpen
        ? { ...state.profile, editing: false, passwordOpen: false }
        : state.profile;
    const view = state.profileReturn === "profile" ? "browse" : state.profileReturn;
    return { ...state, view, profile };
  });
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
 * Save the edited identity. The dialog validates first, so the action stores
 * the values as given; blank optional fields keep their stored value.
 */
export function saveProfileEdit(fields: ProfileFields): void {
  setState((state) => {
    if (!state.profile.editing) return state;
    const name = fields.name.trim() || state.profile.name;
    return {
      ...state,
      profile: {
        ...state.profile,
        name,
        username: fields.username.trim() || state.profile.username,
        email: fields.email.trim() || state.profile.email,
        photo: fields.photo,
        editing: false,
      },
      // The signed-in identity is what the profile header paints, so a rename
      // has to reach the account user too. Slice 3 replaces this session-scoped
      // patch with a real rename command; until then the edit lives in memory.
      account: state.account.user
        ? { ...state.account, user: { ...state.account.user, name } }
        : state.account,
    };
  });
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

/**
 * The signed-in account is the identity the profile page edits, so the sketch's
 * name, email and start date move with it. Without this the header paints the
 * account while Edit Profile prefills the old fixture, and a save would write
 * the fixture name back over the account. The username and photo stay the
 * sketch's until slice 3 wires real profile commands.
 */
function profileFromAccount(profile: ProfileState, account: AccountView): ProfileState {
  return {
    ...profile,
    name: account.name || profile.name,
    email: account.email || profile.email,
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

/**
 * Back from the code screen. There is no `clearPending` command in this slice:
 * the next `requestSignUp` replaces the Java-side pending signup, so only the
 * page's copy of the address is dropped.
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

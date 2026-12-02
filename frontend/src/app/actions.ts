import { DOMAINS } from "../bridge/domains";
import { itemKey } from "../lib/library";
import { getState, setState } from "./store";
import type {
  AnySession,
  AppState,
  BrowseState,
  Collection,
  DetailState,
  DomainKey,
  LibraryFormFilter,
  LibraryItem,
  LibraryStatusFilter,
  ProfileFields,
  QueryKind,
  Sessions,
} from "./types";

/**
 * Named transitions. Async work lives in hooks and calls these; nothing here
 * touches the bridge, so the store stays testable in isolation.
 */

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
  art?: Record<string, string>
): void {
  setState((state) =>
    patchDetail(state, key, (current) => ({
      status: "ready",
      nonce: current?.nonce ?? 0,
      item: current?.item ?? null,
      detail: detail as never,
      art: { ...(current?.art ?? {}), ...(art ?? {}) },
      error: null,
    }))
  );
}

export function failDetail(key: DomainKey, error: string): void {
  setState((state) =>
    patchDetail(state, key, (current) => ({
      status: "error",
      nonce: current?.nonce ?? 0,
      item: current?.item ?? null,
      detail: null,
      art: current?.art ?? {},
      error,
    }))
  );
}

export function setDetailArt(key: DomainKey, slot: string, dataUri: string): void {
  if (!dataUri) return;
  setState((state) =>
    patchDetail(state, key, (current) => {
      if (!current || current.art[slot] === dataUri) return current;
      return { ...current, art: { ...current.art, [slot]: dataUri } };
    })
  );
}

export function backToBrowse(key: DomainKey): void {
  const state = getState();
  const target = state.detailReturn;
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
    return {
      ...state,
      profile: {
        ...state.profile,
        name: fields.name.trim() || state.profile.name,
        username: fields.username.trim() || state.profile.username,
        email: fields.email.trim() || state.profile.email,
        photo: fields.photo,
        editing: false,
      },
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

/** Current session snapshot, for hooks that need the active form's data. */
export function activeSession(): AnySession {
  const state = getState();
  return state.sessions[state.activeDomain];
}

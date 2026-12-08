import {
  activateDomain,
  closeHomeDetail,
  resetSearches,
  restoreHomeSet,
  saveHomeDetailScroll,
  saveHomeScroll,
  saveScroll,
} from "./actions";
import { getState, setState } from "./store";
import type { DomainKey, ViewKind } from "./types";
import { cancelRequests, loadContent, resumePosters } from "../hooks/useContent";

/** How long the second click may take and still count as the same gesture. */
const DOUBLE_CLICK_MS = 1000;

let lastNavClick: { id: string; at: number } | null = null;

/** Test seam: forget the pending sidebar click between cases. */
export function resetNavClicks(): void {
  lastNavClick = null;
}

/**
 * The sidebar's double-click window. The second click on the same entry within
 * one second is the reset gesture; a slower click, or one on another entry,
 * starts a fresh window.
 */
function isResetClick(id: string): boolean {
  const now = Date.now();
  const second = lastNavClick?.id === id && now - lastNavClick.at <= DOUBLE_CLICK_MS;
  lastNavClick = second ? null : { id, at: now };
  return second;
}

/** The two views backed by a form's session scroll: the grid and its detail. */
function isContentPage(view: ViewKind): boolean {
  return view === "browse" || view === "detail";
}

/**
 * The sidebar's form switch, in one place.
 *
 * The click fires a request synchronously — three fast clicks must open three
 * generations, as the vanilla page did — so this cannot be a side effect of the
 * render that follows. A session that was still loading when the user left is
 * re-fired; a ready one is restored with no content request, only its poster
 * stream resumed; a detail session reopens its detail.
 *
 * Clicking the form that is already on screen is the refresh gesture: a
 * trending grid (cached or live) asks for a fresh fetch, and anything else —
 * a search, a recommendation, a detail — stays a no-op.
 *
 * Scroll is captured before the switch (the load about to run scrolls to the
 * top) and restored after the repaint.
 */
export function switchDomain(key: DomainKey): void {
  const state = getState();
  const target = state.sessions[key];
  const leavesTheGrid = !isContentPage(state.view);

  if (key === state.activeDomain && !leavesTheGrid) {
    if (target.view === "browse" && target.browse.kind === "trending") {
      // A session that never loaded is a first visit, not a refresh.
      if (target.browse.status === "idle") {
        void loadContent(key, "trending", "");
      } else {
        void loadContent(key, "trending", "", true);
      }
    }
    return;
  }

  // A content page saves its form's scroll; leaving an overlay must not
  // overwrite the covered form's scroll with the overlay's 0. Home keeps its
  // own scroll for the same reason.
  if (state.view === "home") {
    saveHomeScroll(window.scrollY);
  } else if (state.view === "detail" && state.detailReturn === "home") {
    saveHomeDetailScroll(window.scrollY);
  } else if (isContentPage(state.view)) {
    saveScroll(state.activeDomain, window.scrollY);
  }

  if (target.view === "detail" && target.detail) {
    activateDomain(key);
    restoreScroll(target.scrollY);
    return;
  }

  if (target.browse.status === "idle") {
    void loadContent(key, "trending", "");
    return;
  }

  if (target.browse.status === "loading") {
    void loadContent(key, target.browse.kind, target.browse.query, target.browse.refresh);
    return;
  }

  activateDomain(key);
  resumePosters(key);
  restoreScroll(target.scrollY);
}

let scrollToken = 0;

/** Only the newest switch may move the page. */
export function restoreScroll(y: number): void {
  const token = ++scrollToken;
  const target = Number(y) || 0;
  requestAnimationFrame(() => {
    if (token === scrollToken) window.scrollTo(0, target);
  });
}

/**
 * The sidebar's Home entry, in one place.
 *
 * From a Home detail it closes the detail (one level up); from a Home search it
 * restores the cached set; from a tab it saves that tab's scroll and reopens
 * Home — including a Home detail that was still open when the tab was clicked.
 * On Home already showing the cached set, nothing happens.
 */
export function switchHome(): void {
  const state = getState();

  if (state.view === "detail" && state.detailReturn === "home") {
    closeHomeDetail();
    return;
  }

  if (state.view === "home") {
    restoreHomeSet();
    return;
  }

  if (state.view === "browse" || (state.view === "detail" && state.detailReturn !== "home")) {
    saveScroll(state.activeDomain, window.scrollY);
  }

  const home = state.home;
  if (home.detail && home.detailForm) {
    setState((current) => ({
      ...current,
      view: "detail",
      activeDomain: home.detailForm as DomainKey,
      detailReturn: "home",
    }));
    restoreScroll(home.detailScrollY);
    return;
  }

  setState((current) => ({ ...current, view: "home" }));
  restoreScroll(home.scrollY);
}

/**
 * The sidebar's Home entry: one click is the normal switch, a second click
 * within a second clears every search and shows the cached set.
 */
export function navHome(): void {
  if (!isResetClick("home")) {
    switchHome();
    return;
  }
  cancelRequests();
  resetSearches();
  setState((current) => (current.view === "home" ? current : { ...current, view: "home" }));
  window.scrollTo(0, 0);
}

/**
 * The sidebar's form entry: a double-click clears every search and asks for the
 * form's trending grid, bypassing the cached snapshot.
 */
export function navDomain(key: DomainKey): void {
  if (!isResetClick(key)) {
    switchDomain(key);
    return;
  }
  cancelRequests();
  resetSearches();
  void loadContent(key, "trending", "", true);
}

import { activateDomain, saveScroll } from "./actions";
import { getState } from "./store";
import type { DomainKey, ViewKind } from "./types";
import { loadContent, resumePosters } from "../hooks/useContent";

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
  // overwrite the covered form's scroll with the overlay's 0.
  if (isContentPage(state.view)) {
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

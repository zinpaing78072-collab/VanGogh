import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getState, resetStore, setState } from "./store";
import type { DomainKey } from "./types";
import { navDomain, navHome, resetNavClicks, switchDomain } from "./navigation";

/**
 * The sidebar switch as the user experiences it: a settled form is restored
 * from its session with no IPC, and clicking the form already on screen is the
 * refresh gesture for a trending grid only.
 *
 * The bridge is stubbed at the page seam, so "a request was fired" and "no
 * request was fired" are observed where they leave the page, not by watching an
 * internal helper call.
 */

const calls: Array<{ command: string; args: unknown }> = [];

beforeEach(() => {
  resetStore();
  resetNavClicks();
  calls.length = 0;
  window.scrollTo = vi.fn();
  window.krema = {
    invoke: async (command, args) => {
      calls.push({ command, args });
      if (command.startsWith("request")) return 1;
      if (command.endsWith("Data")) return { status: "done", items: [], error: null };
      return -1; // artwork drains are already complete
    },
    on: () => undefined,
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  delete window.krema;
});

/** Give one form a settled browse session, as if the user had visited it. */
function seedSettled(domain: DomainKey, kind: "trending" | "search" = "trending") {
  setState((state) => ({
    ...state,
    sessions: {
      ...state.sessions,
      [domain]: {
        ...state.sessions[domain],
        browse: {
          ...state.sessions[domain].browse,
          status: "ready",
          kind,
        },
      },
    },
  }));
}

/** Give one form a settled search session, as if the user had searched it. */
function seedSearch(domain: DomainKey, query: string) {
  setState((state) => ({
    ...state,
    activeDomain: domain,
    view: "browse",
    sessions: {
      ...state.sessions,
      [domain]: {
        ...state.sessions[domain],
        view: "browse",
        browse: {
          ...state.sessions[domain].browse,
          status: "ready",
          title: "Search Results",
          items: [{ id: 1 }],
          query,
          kind: "search",
        },
      },
    },
  }));
}

describe("domain switching", () => {
  it("refreshes the active form's trending grid on a second click", () => {
    seedSettled("movie");
    setState((state) => ({ ...state, view: "browse" }));

    switchDomain("movie");

    expect(calls).toContainEqual({
      command: "requestMovies",
      args: { kind: "trending", query: "", refresh: true },
    });
  });

  it("leaves a search grid alone when its own form is clicked", () => {
    seedSettled("movie", "search");

    switchDomain("movie");

    expect(calls.map((call) => call.command)).not.toContain("requestMovies");
  });

  it("restores a settled form without re-requesting its cards", () => {
    seedSettled("book");

    switchDomain("book");

    expect(getState().sessions.book.browse.status).toBe("ready");
    expect(calls.map((call) => call.command)).not.toContain("requestBooks");
  });

  it("leaves My Lists when the button for the covered form is clicked", () => {
    setState((state) => ({ ...state, view: "lists" }));
    seedSettled("movie");

    switchDomain("movie");

    expect(getState().view).toBe("browse");
    expect(calls.map((call) => call.command)).not.toContain("requestMovies");
  });
});

describe("sidebar double-click reset", () => {
  it("clears every query and asks the form for trending", () => {
    seedSearch("movie", "dune");
    seedSearch("book", "dune");
    setState((state) => ({ ...state, activeDomain: "movie", view: "browse" }));
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);

    navDomain("movie");
    now.mockReturnValue(1500);
    navDomain("movie");

    const state = getState();
    expect(state.sessions.movie.browse).toMatchObject({ kind: "trending", query: "" });
    expect(state.sessions.book.browse).toMatchObject({
      status: "idle",
      kind: "trending",
      query: "",
    });
    expect(state.searchReset).toBe(1);
    expect(calls).toContainEqual({
      command: "requestMovies",
      args: { kind: "trending", query: "", refresh: true },
    });
  });

  it("treats a click more than a second later as a new click", () => {
    seedSearch("movie", "dune");
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);

    navDomain("movie");
    now.mockReturnValue(2001);
    navDomain("movie");

    expect(getState().sessions.movie.browse.query).toBe("dune");
    expect(getState().searchReset).toBe(0);
  });

  it("does not reset when the second click is another entry", () => {
    seedSearch("movie", "dune");
    seedSearch("book", "dune");
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);

    navDomain("movie");
    now.mockReturnValue(1100);
    navDomain("book");

    expect(getState().sessions.movie.browse.query).toBe("dune");
    expect(getState().sessions.book.browse.query).toBe("dune");
    expect(getState().searchReset).toBe(0);
  });

  it("a Home double-click drops a Home search and shows the set", () => {
    setState((state) => ({
      ...state,
      view: "browse",
      activeDomain: "movie",
      home: {
        ...state.home,
        status: "ready",
        mode: "search",
        query: "dune",
        kind: "search",
        setRows: { movie: [{ id: 1 }], music: [], book: [], game: [] },
        rows: {
          movie: { status: "loading", items: [], error: null, stale: false },
          music: { status: "loading", items: [], error: null, stale: false },
          book: { status: "loading", items: [], error: null, stale: false },
          game: { status: "loading", items: [], error: null, stale: false },
        },
      },
    }));
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);

    navHome();
    now.mockReturnValue(1500);
    navHome();

    const state = getState();
    expect(state.view).toBe("home");
    expect(state.home).toMatchObject({ mode: "set", query: "", kind: "trending", detail: null });
    expect(state.home.rows.movie.items).toEqual([{ id: 1 }]);
    expect(state.searchReset).toBe(1);
  });
});

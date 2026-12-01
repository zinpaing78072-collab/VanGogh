import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getState, resetStore, setState } from "./store";
import type { DomainKey } from "./types";
import { switchDomain } from "./navigation";

/**
 * The sidebar switch as the user experiences it: a settled form is restored
 * from its session, a stale Music chart is re-requested, and no form is
 * re-fetched when its cards are already there.
 *
 * The bridge is stubbed at the page seam, so "a request was fired" and "no
 * request was fired" are observed where they leave the page, not by watching an
 * internal helper call.
 */

const calls: Array<{ command: string; args: unknown }> = [];

beforeEach(() => {
  resetStore();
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

/** Give one form a settled, trendy browse session, as if the user had visited it. */
function seedSettled(domain: DomainKey) {
  setState((state) => ({
    ...state,
    sessions: {
      ...state.sessions,
      [domain]: {
        ...state.sessions[domain],
        browse: {
          ...state.sessions[domain].browse,
          status: "ready",
          kind: "trending",
        },
      },
    },
  }));
}

describe("domain switching", () => {
  it("refreshes Genius trending when returning to a settled Music form", () => {
    seedSettled("music");

    switchDomain("music");

    expect(getState().sessions.music.browse).toMatchObject({
      status: "loading",
      kind: "trending",
      query: "",
    });
    expect(calls).toContainEqual({
      command: "requestGeniusMusic",
      args: { kind: "trending", query: "" },
    });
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

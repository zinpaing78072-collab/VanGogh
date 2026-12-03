import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getState, resetStore, setState } from "./store";
import type { DomainKey } from "./types";
import { switchDomain } from "./navigation";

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

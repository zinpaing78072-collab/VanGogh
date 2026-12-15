import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { finishHomeSet } from "../../app/actions";
import { resetStore, setState } from "../../app/store";
import type { HomeRowState } from "../../app/types";
import type { Movie } from "../../bridge/types";
import { HomeView } from "./HomeView";

const MOVIES: Movie[] = [
  {
    id: 27205,
    title: "Inception",
    year: 2010,
    rating: 8.4,
    genre: "Science Fiction",
    overview: "",
    posterUrl: "",
  },
];

function row(status: HomeRowState["status"], items: unknown[] = []): HomeRowState {
  return { status, items, error: null, stale: false };
}

function setHome(
  rows: Partial<Record<"movie" | "music" | "book" | "game", HomeRowState>>,
  options: { busy?: boolean; mode?: "set" | "search" } = {}
): void {
  setState((state) => ({
    ...state,
    view: "home",
    home: {
      ...state.home,
      status: "ready",
      busy: options.busy ?? false,
      mode: options.mode ?? "set",
      rows: { ...state.home.rows, ...rows },
    },
  }));
}

function rowOf(container: HTMLElement, form: string): HTMLElement {
  const node = container.querySelector<HTMLElement>(`#homeView .home-row[data-form="${form}"]`);
  if (!node) throw new Error("no row for " + form);
  return node;
}

const cards = (node: HTMLElement) =>
  node.querySelectorAll(".home-rail-card:not(.skeleton-card)").length;
const skeletons = (node: HTMLElement) => node.querySelectorAll(".skeleton-card").length;

beforeEach(() => resetStore());
afterEach(cleanup);

describe("HomeView rows", () => {
  it("keeps the prepared set on screen while a Surprise print is in flight", () => {
    setHome({ movie: row("ready", MOVIES) }, { busy: true });
    const { container } = render(<HomeView hidden={false} />);
    const movie = rowOf(container, "movie");

    expect(cards(movie)).toBe(1);
    expect(skeletons(movie)).toBe(0);
  });

  it("shows skeletons for a row that has nothing to show yet", () => {
    setHome({}, { busy: true });
    const { container } = render(<HomeView hidden={false} />);
    const movie = rowOf(container, "movie");

    expect(cards(movie)).toBe(0);
    expect(skeletons(movie)).toBeGreaterThan(0);
  });

  it("still shows skeletons while a search row is loading", () => {
    // A new search must not keep the previous query's cards on screen.
    setHome({ movie: row("loading", MOVIES) }, { mode: "search" });
    const { container } = render(<HomeView hidden={false} />);
    const movie = rowOf(container, "movie");

    expect(cards(movie)).toBe(0);
    expect(skeletons(movie)).toBeGreaterThan(0);
  });
});

describe("HomeView set reveal", () => {
  const firstCard = (container: HTMLElement) =>
    container.querySelector<HTMLElement>(
      '#homeView .home-row[data-form="movie"] .home-rail-card:not(.skeleton-card)'
    );

  it("remounts the rail cards on a revealed set so the entrance replays", () => {
    // The same pick as before: without a key change this node would be reused
    // and the card would sit still while only the new picks animated.
    setHome({ movie: row("ready", MOVIES) });
    const { container } = render(<HomeView hidden={false} />);
    const before = firstCard(container);

    act(() => {
      finishHomeSet({
        version: 1,
        builtAt: "2026-12-10T00:00:00Z",
        seeds: [],
        rows: { movie: MOVIES, music: [], book: [], game: [] },
      });
    });

    const after = firstCard(container);
    expect(after).not.toBe(before);
    expect(after?.textContent).toContain("Inception");
  });

  it("leaves the cards in place when artwork streams in", () => {
    // Reveal is the only thing that remounts: a drain filling `art` must not
    // restart the entrance under the reader.
    setHome({ movie: row("ready", MOVIES) });
    const { container } = render(<HomeView hidden={false} />);
    const before = firstCard(container);

    act(() => {
      setState((state) => ({
        ...state,
        home: {
          ...state.home,
          art: { "movie:27205": "data:image/jpeg;base64,x" },
        },
      }));
    });

    expect(firstCard(container)).toBe(before);
  });
});

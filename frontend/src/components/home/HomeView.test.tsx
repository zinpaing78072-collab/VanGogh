import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getState, resetStore, setState } from "../../app/store";
import type { Collection } from "../../app/types";
import { CollectionView } from "./CollectionView";

function shelf(
  id: number,
  name: string,
  accent: Collection["accent"],
  memberIds: number[] = []
): Collection {
  return { id, name, accent, blurb: "", memberIds };
}

function openShelf(collectionReturn: "profile" | "favorites", scroll = 0) {
  setState((state) => ({
    ...state,
    view: "collection",
    collectionId: 2,
    collectionReturn,
    profileReturn: "browse",
    profileScroll: scroll,
    favoritesScroll: scroll,
    library: {
      ...state.library,
      status: "ready",
      items: [],
      collections: [shelf(2, "Late-Night Reads", "violet")],
    },
  }));
}

beforeEach(() => {
  resetStore();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("CollectionView navigation", () => {
  it("labels Back with Profile and restores Profile's scroll", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    openShelf("profile", 360);
    render(<CollectionView hidden={false} />);

    const back = screen.getByRole("button", { name: /profile/i });
    expect(back.textContent).toContain("Profile");
    expect(back.textContent).not.toContain("My Collections");

    fireEvent.click(back);
    expect(getState()).toMatchObject({ view: "profile", collectionId: null });
    expect(scrollTo).toHaveBeenLastCalledWith(0, 360);
  });

  it("keeps My Collections as the default Back label and destination", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    openShelf("favorites", 180);
    render(<CollectionView hidden={false} />);

    const back = screen.getByRole("button", { name: /my collections/i });
    expect(back.textContent).toContain("My Collections");

    fireEvent.click(back);
    expect(getState()).toMatchObject({ view: "favorites", collectionId: null });
    expect(scrollTo).toHaveBeenLastCalledWith(0, 180);
  });
});

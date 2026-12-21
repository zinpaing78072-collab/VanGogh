import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getState, resetStore, setState } from "../../app/store";
import type { LibraryItem } from "../../app/types";
import { CreateView } from "./CreateView";

vi.mock("../../hooks/useCreate", () => ({
  useProjectsLoad: vi.fn(),
}));

function item(
  overrides: Partial<LibraryItem> & Pick<LibraryItem, "id" | "form" | "title">
): LibraryItem {
  return {
    creator: "Creator",
    year: 2020,
    meta: "",
    rating: "",
    artUrl: "",
    overview: "",
    watchlist: false,
    favorite: false,
    status: "want",
    progress: 0,
    note: "",
    savedAt: "2026-12-01T20:00:00Z",
    collectionIds: [],
    ...overrides,
  };
}

const ITEMS = [
  item({ id: "27205", form: "movie", title: "Inception" }),
  item({ id: "5049949", form: "music", title: "Blinding Lights" }),
];

function seedLibrary(items: LibraryItem[]) {
  setState((state) => ({
    ...state,
    view: "create",
    library: { ...state.library, status: "ready", items },
  }));
}

beforeEach(() => resetStore());

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CreateView", () => {
  it("toggles a seed on and back off from its chip", () => {
    seedLibrary(ITEMS);
    render(<CreateView hidden={false} />);

    const chip = screen.getByRole("button", { name: /inception/i });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(chip.querySelector(".cg-seed-check svg")).toBeNull();

    fireEvent.click(chip);
    expect(getState().create.seeds.map((seed) => seed.id)).toEqual(["movie:27205"]);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(chip.classList.contains("is-on")).toBe(true);
    expect(chip.querySelector(".cg-seed-check svg")).not.toBeNull();

    fireEvent.click(chip);
    expect(getState().create.seeds).toEqual([]);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(chip.querySelector(".cg-seed-check svg")).toBeNull();
  });

  it("caps the saved-works picker at six rows and leaves concepts unscrolled", () => {
    seedLibrary(ITEMS);
    setState((state) => ({
      ...state,
      create: {
        ...state.create,
        seeds: [
          {
            id: "concept:Field Notes/characters/mira-voss.md",
            title: "Mira Voss",
            form: "concept",
            year: 0,
            meta: "character",
            overview: "",
            fields: [],
          },
        ],
      },
    }));
    const { container } = render(<CreateView hidden={false} />);

    const conceptGrid = container.querySelector(".cg-seed-extra .cg-seedgrid");
    const savedGrid = container.querySelector(".cg-seedgrid.is-scroll");
    expect(conceptGrid).not.toBeNull();
    expect(conceptGrid!.classList.contains("is-scroll")).toBe(false);
    expect(savedGrid).not.toBeNull();
    expect(savedGrid!.classList.contains("is-scroll")).toBe(true);
  });

  it("marks <html> scroll-bar-free only while Create is on screen", () => {
    seedLibrary(ITEMS);
    const { rerender, unmount } = render(<CreateView hidden={false} />);
    expect(document.documentElement.classList.contains("create-view-open")).toBe(true);

    rerender(<CreateView hidden={true} />);
    expect(document.documentElement.classList.contains("create-view-open")).toBe(false);

    rerender(<CreateView hidden={false} />);
    expect(document.documentElement.classList.contains("create-view-open")).toBe(true);

    unmount();
    expect(document.documentElement.classList.contains("create-view-open")).toBe(false);
  });

  it("deselects every picked seed from Deselect all", () => {
    seedLibrary(ITEMS);
    const { container } = render(<CreateView hidden={false} />);
    const railHead = container.querySelector(".cg-rail-head");

    expect(railHead).not.toBeNull();
    expect(screen.queryByRole("button", { name: /deselect all/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /inception/i }));
    fireEvent.click(screen.getByRole("button", { name: /blinding lights/i }));
    expect(getState().create.seeds).toHaveLength(2);

    const clear = within(railHead as HTMLElement).getByRole("button", {
      name: /deselect all/i,
    });
    fireEvent.click(clear);
    expect(getState().create.seeds).toEqual([]);
    expect(screen.queryByRole("button", { name: /deselect all/i })).toBeNull();
    expect(
      screen.getByRole("button", { name: /inception/i }).getAttribute("aria-pressed")
    ).toBe("false");
  });

  it("keeps the Projects button under the sticky run sheet", () => {
    seedLibrary(ITEMS);
    const { container } = render(<CreateView hidden={false} />);

    const column = container.querySelector(".cg-rail-col");
    expect(column).not.toBeNull();
    const rail = column!.querySelector(".cg-rail");
    const tools = column!.querySelector(".cg-page-tools");
    expect(rail).not.toBeNull();
    expect(tools).not.toBeNull();
    expect(rail!.compareDocumentPosition(tools!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tools!.textContent).toContain("Projects");
  });

  it("paints the artifact skeleton in the workspace stack while generating", () => {
    seedLibrary(ITEMS);
    setState((state) => ({
      ...state,
      create: { ...state.create, generating: true, template: "conflict" },
    }));
    const { container } = render(<CreateView hidden={false} />);

    const stack = container.querySelector(".cg-workspace .cg-stack");
    expect(stack).not.toBeNull();
    expect(stack!.querySelector(".cg-doc.cg-skel-doc")).not.toBeNull();
    expect(stack!.querySelectorAll(".cg-fieldgrid .cg-field.is-skel")).toHaveLength(3);
    expect(container.querySelector(".cg-rail")).not.toBeNull();
  });

  it("lists all five templates in order with Conflict beside Storyline", () => {
    seedLibrary(ITEMS);
    render(<CreateView hidden={false} />);

    const names = [...document.querySelectorAll(".cg-template-name")].map(
      (node) => node.textContent
    );
    expect(names).toEqual(["World", "Faction", "Character", "Storyline", "Conflict"]);
    expect(document.querySelector(".cg-template-panel")).not.toBeNull();
  });
});

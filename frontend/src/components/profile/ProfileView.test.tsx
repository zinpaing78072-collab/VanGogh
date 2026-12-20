import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openProfile } from "../../app/actions";
import { getState, resetStore, setState } from "../../app/store";
import type { Collection, LibraryItem } from "../../app/types";
import { mockAuth } from "../../lib/mockAuth";
import { Header } from "../shell/Header";
import { ProfileView } from "./ProfileView";

vi.mock("../../hooks/useLibrary", () => ({
  useLibraryArt: vi.fn(),
}));

const saveCalls: Array<{ command: string; args: Record<string, unknown> }> = [];

beforeEach(() => {
  resetStore();
  saveCalls.length = 0;
  // The page under the profile: these cases assert a round-trip to the grid.
  setState((state) => ({
    ...state,
    view: "browse",
    profile: {
      ...state.profile,
      name: "John",
      username: "john",
      email: "john@example.com",
      createdAt: "2024-03-14T09:21:00Z",
    },
  }));
  mockAuth.reset();
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  window.krema = {
    invoke: async (command: string, raw?: unknown) => {
      const args = (raw ?? {}) as Record<string, unknown>;
      saveCalls.push({ command, args });
      if (command !== "saveProfile") throw new Error("unmocked command: " + command);
      const createdAt = 1710408060;
      return {
        status: "ok",
        error: null,
        account: {
          id: 1,
          name: String(args.name ?? ""),
          email: String(args.email ?? "").toLowerCase(),
          createdAt,
          username: String(args.username ?? ""),
          photo: (args.photo as string | null) ?? null,
          banner: (args.banner as string | null) ?? null,
        },
        notice: null,
      };
    },
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete window.krema;
});

function openEditor() {
  fireEvent.click(screen.getByRole("button", { name: /edit profile/i }));
}

/** The header owns profile mode's Back/Edit actions, so render the shell too. */
function renderProfile() {
  return render(
    <>
      <Header domain="movie" />
      <ProfileView hidden={false} />
    </>
  );
}

function fillChangePassword(current: string, next: string, confirm = next) {
  fireEvent.change(screen.getByLabelText("Current password"), {
    target: { value: current },
  });
  fireEvent.change(screen.getByLabelText("New password"), {
    target: { value: next },
  });
  fireEvent.change(screen.getByLabelText("Confirm new password"), {
    target: { value: confirm },
  });
}

function item(
  overrides: Partial<LibraryItem> & Pick<LibraryItem, "id" | "form" | "title" | "savedId">
): LibraryItem {
  return {
    creator: "Creator",
    year: 2020,
    meta: "",
    rating: "",
    artUrl: "",
    overview: "",
    watchlist: true,
    favorite: false,
    status: "want",
    progress: 0,
    note: "",
    savedAt: "2026-11-22T20:00:00Z",
    collectionIds: [],
    ...overrides,
  };
}

function shelf(
  id: number,
  name: string,
  accent: Collection["accent"],
  memberIds: number[] = []
): Collection {
  return { id, name, accent, blurb: "", memberIds };
}

function putLibrary(
  items: LibraryItem[],
  collections: Collection[],
  status: "ready" | "loading" | "error" = "ready",
  art: Record<string, string> = {}
) {
  setState((state) => ({
    ...state,
    library: { ...state.library, status, items, collections, art },
  }));
}

describe("ProfileView", () => {
  it("paints the identity and dashes until the library is ready", () => {
    openProfile();
    const { container } = renderProfile();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("John");
    expect(screen.getByText("Member since March 14, 2024")).toBeTruthy();
    expect(screen.getByText("My Entertainment Universe")).toBeTruthy();
    expect(
      [...container.querySelectorAll(".profile-stat-value")].map((node) => node.textContent)
    ).toEqual(["—", "—", "—"]);
    expect(
      [...container.querySelectorAll(".profile-stat-label")].map((node) => node.textContent)
    ).toEqual(["Saved", "Favorites", "Collections"]);
    expect(screen.queryByText("No collections yet")).toBeNull();
    expect(screen.queryByText("Could not load collections.")).toBeNull();
  });

  it("paints the themed cover band until a banner is chosen", () => {
    openProfile();
    const { container } = render(<ProfileView hidden={false} />);

    expect(container.querySelector(".profile-cover-band")).not.toBeNull();
    expect(container.querySelector("#profileCoverImg")).toBeNull();
  });

  it("shows the chosen banner photo in place of the themed band", () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:image/png;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    const cover = container.querySelector<HTMLImageElement>("#profileCoverImg");
    expect(cover?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(container.querySelector(".profile-cover-band")).toBeNull();
    expect(container.querySelector(".profile-cover-blur")).not.toBeNull();
    expect(container.querySelector(".profile-hero.has-cover")).not.toBeNull();
  });

  it("paints the page ambient layer from a decoded banner tone", async () => {
    const rgba = new Uint8ClampedArray(48 * 27 * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 24;
      rgba[i + 1] = 96;
      rgba[i + 2] = 224;
      rgba[i + 3] = 255;
    }
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
      getImageData: () => ({ data: rgba }),
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/jpeg;base64,WASH"
    );
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      decoding = "";
      naturalWidth = 1600;
      naturalHeight = 900;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", FakeImage);

    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:image/png;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    await waitFor(() =>
      expect(container.querySelector(".profile-ambient-layer")).not.toBeNull()
    );
    const layer = container.querySelector<HTMLElement>(".profile-ambient-layer");
    expect(layer!.style.getPropertyValue("--profile-ambient-deep")).toMatch(/^#[0-9a-f]{6}$/);
    expect(
      container.querySelector<HTMLElement>(".profile-ambient-wash")?.style.backgroundImage
    ).toContain("data:image/jpeg;base64,WASH");
    const view = container.querySelector<HTMLElement>("#profileView");
    expect(view!.style.getPropertyValue("--profile-ambient-border")).toContain("rgba(");
  });

  it("falls back to the theme backdrop when the banner cannot be sampled", () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:image/png;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    expect(container.querySelector(".profile-cover-blur")).not.toBeNull();
    expect(container.querySelector(".profile-ambient")).toBeNull();
  });

  it("shows a chosen banner clip as a muted loop without controls", () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:video/webm;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    const cover = container.querySelector<HTMLVideoElement>("#profileCoverVideo");
    expect(cover?.getAttribute("src")).toBe("data:video/webm;base64,AAAA");
    expect(cover?.muted).toBe(true);
    expect(cover?.loop).toBe(true);
    expect(cover?.autoplay).toBe(true);
    expect(cover?.controls).toBe(false);
    expect(cover?.hasAttribute("playsinline")).toBe(true);
    expect(container.querySelector("#profileCoverImg")).toBeNull();
    expect(container.querySelector(".profile-cover-blur")).not.toBeNull();
  });

  it("holds the banner clip still under reduced motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:video/webm;base64,AAAA" },
    }));
    const { container } = render(<ProfileView hidden={false} />);

    const cover = container.querySelector<HTMLVideoElement>("#profileCoverVideo");
    expect(cover?.autoplay).toBe(false);
    expect(cover?.hasAttribute("autoplay")).toBe(false);
  });

  it("paints live totals and sends each stat to its destination", () => {
    const items = [
      item({ id: "1", form: "movie", title: "One", savedId: 1, favorite: true, collectionIds: [1] }),
      item({ id: "2", form: "book", title: "Two", savedId: 2, favorite: true }),
      item({ id: "3", form: "music", title: "Three", savedId: 3 }),
    ];
    const collections = [
      shelf(1, "Neon Noir", "pink", [1]),
      shelf(2, "Empty shelf", "violet"),
    ];
    putLibrary(items, collections);
    openProfile();
    const { container } = renderProfile();

    expect(
      [...container.querySelectorAll(".profile-stat-value")].map((node) => node.textContent)
    ).toEqual(["3", "2", "2"]);

    const stat = (key: string) =>
      container.querySelector<HTMLButtonElement>(`.profile-stat[data-stat="${key}"] button`)!;

    fireEvent.click(stat("saved"));
    expect(getState().view).toBe("lists");
    expect(getState().library.favoritesOnly).toBe(false);

    setState((state) => ({ ...state, view: "profile" }));
    putLibrary(items, collections);
    fireEvent.click(stat("favorites"));
    expect(getState().view).toBe("lists");
    expect(getState().library.favoritesOnly).toBe(true);

    setState((state) => ({ ...state, view: "profile" }));
    putLibrary(items, collections);
    fireEvent.click(stat("collections"));
    expect(getState().view).toBe("favorites");
  });

  it("shows only the newest four collections with latest-member art and counts", () => {
    const older = item({
      id: "10",
      form: "book",
      title: "Old Book",
      savedId: 10,
      savedAt: "2026-11-30T00:00:00Z",
      collectionIds: [2],
    });
    const newer = item({
      id: "11",
      form: "movie",
      title: "New Movie",
      savedId: 11,
      savedAt: "2026-11-01T00:00:00Z",
      collectionIds: [2],
    });
    const single = item({
      id: "12",
      form: "music",
      title: "Single",
      savedId: 12,
      collectionIds: [4],
    });
    const collections = [
      shelf(1, "Oldest", "pink", [10]),
      shelf(2, "Second", "violet", [10, 11]),
      shelf(3, "Third", "cyan"),
      shelf(4, "Fourth", "lime", [12]),
      shelf(5, "Newest", "pink"),
    ];
    putLibrary([older, newer, single], collections, "ready", {
      "movie:11": "data:image/png;base64,AAA",
    });
    openProfile();
    const { container } = renderProfile();

    const tiles = [...container.querySelectorAll<HTMLButtonElement>(".profile-collection")];
    expect(
      tiles.map((tile) => tile.querySelector(".profile-collection-title")?.textContent)
    ).toEqual(["Newest", "Fourth", "Third", "Second"]);
    expect(
      tiles.map((tile) => tile.querySelector(".profile-collection-count")?.textContent)
    ).toEqual(["0 items", "1 item", "0 items", "2 items"]);
    expect(screen.getByRole("button", { name: /view all collections/i })).toBeTruthy();

    const second = container.querySelector<HTMLButtonElement>(
      '.profile-collection[data-collection="2"]'
    )!;
    expect(second.querySelector<HTMLImageElement>("img")?.getAttribute("src")).toBe(
      "data:image/png;base64,AAA"
    );
    expect(second.querySelector<HTMLImageElement>("img")?.getAttribute("alt")).toBe(
      "New Movie"
    );
    expect(second.querySelector(".poster-img")?.classList.contains("hidden")).toBe(false);
    expect(second.style.getPropertyValue("--profile-tile-accent")).toBe(
      "var(--collection-violet)"
    );
    expect(second.dataset.accent).toBe("violet");

    const newest = container.querySelector<HTMLButtonElement>(
      '.profile-collection[data-collection="5"]'
    )!;
    expect(newest.querySelector(".profile-collection-art-empty")).not.toBeNull();
    expect(newest.querySelector("img")).toBeNull();
  });

  it("uses the form placeholder when a latest member has no artwork yet", () => {
    const collections = [
      shelf(1, "Film shelf", "pink", [1]),
      shelf(2, "Song shelf", "violet", [2]),
      shelf(3, "Novel shelf", "cyan", [3]),
      shelf(4, "Game shelf", "lime", [4]),
    ];
    putLibrary(
      [
        item({ id: "1", form: "movie", title: "Film", savedId: 1, collectionIds: [1] }),
        item({ id: "2", form: "music", title: "Song", savedId: 2, collectionIds: [2] }),
        item({ id: "3", form: "book", title: "Novel", savedId: 3, collectionIds: [3] }),
        item({ id: "4", form: "game", title: "Game", savedId: 4, collectionIds: [4] }),
      ],
      collections
    );
    openProfile();
    const { container } = renderProfile();

    const tile = (id: number) =>
      container.querySelector<HTMLButtonElement>(`.profile-collection[data-collection="${id}"]`)!;
    expect(tile(1).querySelector("img")?.classList.contains("hidden")).toBe(true);
    expect(tile(1).querySelector(".poster-placeholder rect")).not.toBeNull();
    expect(tile(2).querySelector(".poster-placeholder circle")).not.toBeNull();
    expect(tile(3).querySelector(".poster-placeholder path")).not.toBeNull();
    expect(tile(4).querySelector(".poster-placeholder rect")).not.toBeNull();
    expect(screen.queryByText("View all collections")).toBeNull();
  });

  it("opens a collection edit page from its tile", () => {
    vi.spyOn(window, "scrollY", "get").mockReturnValue(240);
    putLibrary(
      [item({ id: "1", form: "movie", title: "Film", savedId: 1, collectionIds: [2] })],
      [shelf(2, "Late-Night Reads", "violet", [1])]
    );
    openProfile();
    renderProfile();

    fireEvent.click(screen.getByRole("button", { name: "Open Late-Night Reads" }));
    expect(getState()).toMatchObject({
      view: "collection",
      collectionId: 2,
      collectionReturn: "profile",
      profileScroll: 240,
    });
  });

  it("offers New collection when the ready library has none", () => {
    putLibrary([], []);
    openProfile();
    const { container } = renderProfile();

    expect(screen.getByText("No collections yet")).toBeTruthy();
    expect(container.querySelector("#profileCollections")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /new collection/i }));
    expect(getState()).toMatchObject({
      view: "collection",
      collectionId: null,
      collectionReturn: "profile",
    });
  });

  it("shows only the collections error when the library failed", () => {
    putLibrary([], [], "error");
    openProfile();
    const { container } = renderProfile();

    expect(container.querySelector("#profileCollectionsError")?.textContent).toBe(
      "Could not load collections."
    );
    expect(container.querySelector("#profileCollections")).toBeNull();
    expect(container.querySelector("#profileCollectionsEmpty")).toBeNull();
    expect(screen.queryByText("No collections yet")).toBeNull();
    expect(screen.queryByText("View all collections")).toBeNull();
    expect(
      [...container.querySelectorAll(".profile-stat-value")].map((node) => node.textContent)
    ).toEqual(["—", "—", "—"]);
  });

  it("shows no collection content while the library is loading", () => {
    putLibrary([], [], "loading");
    openProfile();
    const { container } = renderProfile();

    expect(container.querySelector("#profileCollections")).toBeNull();
    expect(container.querySelector("#profileCollectionsEmpty")).toBeNull();
    expect(screen.queryByText("No collections yet")).toBeNull();
    expect(screen.queryByText("View all collections")).toBeNull();
    expect(
      [...container.querySelectorAll(".profile-stat-value")].map((node) => node.textContent)
    ).toEqual(["—", "—", "—"]);
  });

  it("opens the Edit Profile dialog prefilled with the personal information", () => {
    openProfile();
    renderProfile();
    openEditor();

    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
    expect((screen.getByLabelText("Display name") as HTMLInputElement).value).toBe("John");
    expect((screen.getByLabelText("Username") as HTMLInputElement).value).toBe("john");
    expect(
      (screen.getByLabelText("Email address") as HTMLInputElement).value
    ).toBe("john@example.com");
    expect(screen.getByText("Read-only")).toBeTruthy();
    expect(screen.getByText("March 14, 2024")).toBeTruthy();
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.getByLabelText("Password is set")).toBeTruthy();
    expect(document.body.classList.contains("modal-open")).toBe(true);
  });

  it("saves the trimmed identity through the backend and closes the dialog", async () => {
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.change(screen.getByLabelText("Display name"), {
      target: { value: "  Vincent  " },
    });
    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "vincent" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "Vincent@Example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saveCalls).toEqual([
      {
        command: "saveProfile",
        args: {
          name: "Vincent",
          username: "vincent",
          email: "Vincent@Example.com",
          photo: null,
          banner: null,
        },
      },
    ]);
    expect(getState().profile).toMatchObject({
      name: "Vincent",
      username: "vincent",
      email: "vincent@example.com",
      editing: false,
      banner: null,
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Vincent");
    expect(screen.getByText("Member since March 14, 2024")).toBeTruthy();
    expect(screen.getByText("Profile updated.")).toBeTruthy();
    expect(screen.queryByText("Profile updated in this session.")).toBeNull();
    expect(document.body.classList.contains("modal-open")).toBe(false);
  });

  it("shows a backend refusal inside the editor and keeps the stored identity", async () => {
    vi.spyOn(window.krema!, "invoke").mockResolvedValue({
      status: "error",
      error: "username: use 3-24 letters, numbers, dots or underscores",
      account: null,
      notice: null,
    });
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.change(screen.getByLabelText("Display name"), {
      target: { value: "Vincent" },
    });
    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "vincent" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "username: use 3-24 letters, numbers, dots or underscores"
    );
    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
    expect(getState().profile.name).toBe("John");
    expect(getState().profile.editing).toBe(true);
    expect(screen.getByRole("button", { name: /save changes/i })).toHaveProperty(
      "disabled",
      false
    );
    expect(screen.queryByText("Profile updated.")).toBeNull();
  });

  it("keeps the editor open and reports a bridge failure", async () => {
    vi.spyOn(window.krema!, "invoke").mockRejectedValue(new Error("socket closed"));
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not reach the account service: socket closed"
    );
    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
    expect(getState().profile.editing).toBe(true);
  });

  it("previews a chosen banner clip in the editor", () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:video/webm;base64,AAAA" },
    }));
    renderProfile();
    openEditor();

    const input = document.getElementById("bannerInput") as HTMLInputElement;
    expect(input.accept).toContain("video/*");
    expect(document.getElementById("editBannerVideo")?.getAttribute("src")).toBe(
      "data:video/webm;base64,AAAA"
    );
    expect(document.getElementById("editBannerImg")).toBeNull();
  });

  it("removes the banner from the editor and falls back to the band", async () => {
    openProfile();
    setState((state) => ({
      ...state,
      profile: { ...state.profile, banner: "data:image/png;base64,AAAA" },
    }));
    renderProfile();
    openEditor();

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(getState().profile.editing).toBe(false));
    expect(saveCalls[0]?.args.banner).toBeNull();
    expect(getState().profile.banner).toBeNull();
    expect(document.querySelector("#profileCoverImg")).toBeNull();
    expect(document.querySelector(".profile-cover-band")).not.toBeNull();
  });

  it("reports field problems and keeps the stored identity", () => {
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.change(screen.getByLabelText("Display name"), {
      target: { value: "A" },
    });
    fireEvent.change(screen.getByLabelText("Username"), {
      target: { value: "no spaces!" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "not-an-email" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(screen.getByText("Enter at least 2 characters.")).toBeTruthy();
    expect(screen.getByText("Use 3–24 letters, numbers, dots or underscores.")).toBeTruthy();
    expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
    expect(saveCalls).toEqual([]);
    expect(getState().profile.name).toBe("John");
    expect(getState().profile.editing).toBe(true);
  });

  it("rejects a display name over 48 characters before calling the backend", () => {
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.change(screen.getByLabelText("Display name"), {
      target: { value: "x".repeat(49) },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(screen.getByText("Use at most 48 characters.")).toBeTruthy();
    expect(saveCalls).toEqual([]);
  });

  it("cancels an edit and keeps the stored identity", () => {
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.change(screen.getByLabelText("Display name"), {
      target: { value: "Vincent" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("John");
    expect(getState().profile.name).toBe("John");
  });

  it("stacks Change Password over the still-open editor", () => {
    openProfile();
    renderProfile();
    openEditor();

    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    expect(screen.getByRole("dialog", { name: "Change password" })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Edit Profile" }).className).toContain(
      "pm-dialog-behind"
    );
    expect(screen.getByText("Mock auth")).toBeTruthy();
    expect(screen.getByText("Mock inbox:")).toBeTruthy();
  });

  it("changes the password after verifying the current one", async () => {
    const change = vi
      .spyOn(mockAuth, "changePassword")
      .mockResolvedValue({ ok: true });
    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    fillChangePassword("Vangogh!Starry24", "NewPassword!23");
    fireEvent.click(screen.getByRole("button", { name: /save new password/i }));

    expect(await screen.findByRole("heading", { name: "Password updated" })).toBeTruthy();
    expect(change).toHaveBeenCalledWith("Vangogh!Starry24", "NewPassword!23");

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog", { name: "Change password" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Edit Profile" })).toBeTruthy();
  });

  it("rejects a wrong current password", async () => {
    vi.spyOn(mockAuth, "changePassword").mockResolvedValue({
      ok: false,
      code: "current_password_invalid",
    });
    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    fillChangePassword("wrong-password", "NewPassword!23");
    fireEvent.click(screen.getByRole("button", { name: /save new password/i }));

    expect(
      await screen.findByText("That current password is not correct.")
    ).toBeTruthy();
    expect(screen.getByText("The mock backend rejected the current password.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Password updated" })).toBeNull();
  });

  it("validates the new password and its confirmation before calling auth", () => {
    const change = vi.spyOn(mockAuth, "changePassword");
    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    fillChangePassword("Vangogh!Starry24", "short", "different");
    fireEvent.click(screen.getByRole("button", { name: /save new password/i }));

    expect(
      screen.getByText("Use 10+ characters with upper/lower case, plus a number or symbol.")
    ).toBeTruthy();
    expect(screen.getByText("The passwords do not match.")).toBeTruthy();
    expect(change).not.toHaveBeenCalled();
  });

  it("runs the OTP reset flow through the labelled demo inbox", async () => {
    const request = vi.spyOn(mockAuth, "requestOtp").mockResolvedValue({
      ok: true,
      maskedEmail: "j•••@e••••••.com",
      expiresAt: Date.now() + 5 * 60 * 1000,
      resendAt: Date.now() + 45 * 1000,
      inboxCode: "123456",
    });
    const verify = vi.spyOn(mockAuth, "verifyOtp").mockResolvedValue({ ok: true });
    const reset = vi.spyOn(mockAuth, "resetPassword").mockResolvedValue({ ok: true });

    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fireEvent.click(screen.getByRole("button", { name: "Forgot current password?" }));

    expect(await screen.findByText("Email verification")).toBeTruthy();
    expect(request).toHaveBeenCalled();
    expect(screen.getByText("j•••@e••••••.com")).toBeTruthy();
    expect(screen.getByText("123456")).toBeTruthy();
    expect(screen.getByText(/Resend in \d+s/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("One-time code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));

    expect(await screen.findByText("Email verified")).toBeTruthy();
    expect(verify).toHaveBeenCalledWith("123456");

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "ResetPassword!23" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "ResetPassword!23" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));

    expect(await screen.findByRole("heading", { name: "Password updated" })).toBeTruthy();
    expect(reset).toHaveBeenCalledWith("ResetPassword!23");
  });

  it("shows the remaining OTP attempts when the code is wrong", async () => {
    vi.spyOn(mockAuth, "requestOtp").mockResolvedValue({
      ok: true,
      maskedEmail: "j•••@e••••••.com",
      expiresAt: Date.now() + 5 * 60 * 1000,
      resendAt: Date.now() + 45 * 1000,
      inboxCode: "123456",
    });
    vi.spyOn(mockAuth, "verifyOtp").mockResolvedValue({
      ok: false,
      code: "otp_invalid",
      attemptsLeft: 4,
    });

    openProfile();
    renderProfile();
    openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    fireEvent.click(screen.getByRole("button", { name: "Forgot current password?" }));
    await screen.findByText("Email verification");

    fireEvent.change(screen.getByLabelText("One-time code"), {
      target: { value: "000000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));

    expect(await screen.findByText("That code is not right. 4 attempts left.")).toBeTruthy();
    expect(screen.queryByText("Email verified")).toBeNull();
  });

  it("swaps the search bar for Back and Edit Profile in the header", () => {
    const { container } = renderProfile();
    const header = () => container.querySelector(".app-header") as HTMLElement;

    expect(header().classList.contains("profile-mode")).toBe(false);
    // Back stays mounted like the search bar; profile-mode is what shows it.
    expect(container.querySelector("#profileBack")?.closest(".app-header")).toBe(header());

    fireEvent.click(screen.getByRole("button", { name: "Profile" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /profile/i }));

    expect(header().classList.contains("profile-mode")).toBe(true);
    const back = screen.getByRole("button", { name: /back/i });
    const edit = screen.getByRole("button", { name: /edit profile/i });
    expect(back.closest(".app-header")).toBe(header());
    expect(edit.closest(".app-header")).toBe(header());
    expect(header().querySelector(".search-bar")).toBeTruthy();
    expect(container.querySelector("#profileView #editProfile")).toBeNull();

    fireEvent.click(back);

    expect(header().classList.contains("profile-mode")).toBe(false);
    expect(getState().view).toBe("browse");
    expect(container.querySelector("#editProfile")?.closest(".app-header")).toBe(header());
  });

  it("closes back to the view it covered", () => {
    openProfile();
    renderProfile();

    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(getState().view).toBe("browse");
  });

  it("stays in the DOM but hidden when another view is showing", () => {
    openProfile();
    const { container } = render(<ProfileView hidden />);

    expect(container.querySelector("#profileView")?.classList.contains("hidden")).toBe(
      true
    );
    expect(screen.getByText("My Entertainment Universe")).toBeTruthy();
  });
});

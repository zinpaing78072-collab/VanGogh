import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activateDomain,
  activeSession,
  backToBrowse,
  browseTitle,
  cancelProfileEdit,
  closeCollection,
  closeFavorites,
  closeLibrary,
  closeMyMusic,
  closeProfile,
  closeProfilePassword,
  closeSettings,
  escapeProfile,
  failBrowse,
  failRefresh,
  failDetail,
  finishBrowse,
  finishDetail,
  beginCreateInProjectKind,
  cancelCreateDiscard,
  cancelRootConfirm,
  closeCreateArtifact,
  discardThen,
  failCreateUnavailable,
  failRootPick,
  finishCreateLoad,
  openRootConfirm,
  confirmCreateDiscard,
  finishArtifactLoad,
  guardCreateExit,
  markArtifactDirty,
  openArtifact,
  openCollection,
  openDetail,
  openFavorites,
  openLibrary,
  openMyMusic,
  accountConfirmed,
  accountSignedOut,
  openProfile,
  openProfilePassword,
  openProjects,
  openSettings,
  profileSaved,
  rememberView,
  resetSearches,
  saveScroll,
  setBrowseArtwork,
  setCollectionFilter,
  setDetailArt,
  setLibraryItemFilter,
  startBrowse,
  startHomeSearch,
  startProfileEdit,
  toggleAi,
  toggleCreateSeed,
  clearCreateSeeds,
} from "./actions";
import type { CreateSeedRef } from "./types";
import { getState, resetStore, setState } from "./store";

beforeEach(() => resetStore());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("session switching", () => {
  it("starts on Home with every session idle", () => {
    const state = getState();
    expect(state.activeDomain).toBe("movie");
    expect(state.view).toBe("home");
    expect(state.ai).toBe(false);
    expect(Object.values(state.sessions).map((session) => session.browse.status)).toEqual([
      "idle",
      "idle",
      "idle",
      "idle",
    ]);
  });

  it("keeps each form's cards when the user leaves it", () => {
    finishBrowse("movie", [{ id: 1 }]);
    finishBrowse("book", [{ workKey: "OL1W" }]);

    activateDomain("book");
    activateDomain("movie");

    expect(getState().sessions.movie.browse.items).toHaveLength(1);
    expect(getState().sessions.book.browse.items).toHaveLength(1);
  });

  it("reopens the detail a form was showing", () => {
    openDetail("game", { id: 7 });
    finishDetail("game", { id: 7 });
    activateDomain("movie");

    activateDomain("game");

    expect(getState().view).toBe("detail");
  });

  it("ignores a click on the form already showing", () => {
    activateDomain("movie");
    const before = getState();
    activateDomain("movie");
    expect(getState()).toBe(before);
  });

  it("leaves Settings when the user picks a form", () => {
    openSettings();
    activateDomain("book");
    expect(getState().view).toBe("browse");
    expect(getState().activeDomain).toBe("book");
  });
});

describe("browse transitions", () => {
  it("titles a load by kind", () => {
    expect(browseTitle("movie", "trending")).toBe("Trending Movies");
    expect(browseTitle("book", "search")).toBe("Search Results");
    expect(browseTitle("game", "recommend")).toBe("AI Recommendations");
  });

  it("clears the previous cards, artwork and detail when a load starts", () => {
    finishBrowse("movie", [{ id: 1 }]);
    setBrowseArtwork("movie", "1", "data:image/png;base64,AAA");
    openDetail("movie", { id: 1 });

    startBrowse("movie", "search", "dune");

    const session = getState().sessions.movie;
    expect(session.browse).toMatchObject({
      status: "loading",
      title: "Search Results",
      items: [],
      query: "dune",
      kind: "search",
      artwork: {},
      error: null,
    });
    expect(session.detail).toBeNull();
    expect(session.view).toBe("browse");
    expect(getState().view).toBe("browse");
  });

  it("records a failure with no cards", () => {
    finishBrowse("music", [{ id: "1" }]);
    failBrowse("music", "network down");

    expect(getState().sessions.music.browse).toMatchObject({
      status: "error",
      items: [],
      error: "network down",
    });
  });

  it("keeps the snapshot painted when a refresh fails", () => {
    finishBrowse("movie", [{ id: 1 }]);
    setBrowseArtwork("movie", "1", "data:image/png;base64,AAA");

    startBrowse("movie", "trending", "", true);
    failRefresh("movie", "network down");

    expect(getState().sessions.movie.browse).toMatchObject({
      status: "ready",
      items: [{ id: 1 }],
      artwork: { "1": "data:image/png;base64,AAA" },
      error: "network down",
      refresh: false,
    });
  });

  it("does not blank the grid while a refresh is in flight", () => {
    finishBrowse("movie", [{ id: 1 }]);

    startBrowse("movie", "trending", "", true);

    expect(getState().sessions.movie.browse).toMatchObject({
      status: "ready",
      items: [{ id: 1 }],
      refresh: true,
      error: null,
    });
  });

  it("falls back to the plain error state when a refresh has no cards to keep", () => {
    failRefresh("game", "network down");

    expect(getState().sessions.game.browse).toMatchObject({
      status: "error",
      items: [],
      error: "network down",
    });
  });

  it("shows the skeleton when a retry has no cards to keep", () => {
    startBrowse("game", "trending", "", true);

    expect(getState().sessions.game.browse).toMatchObject({
      status: "loading",
      items: [],
      refresh: true,
      error: null,
    });
  });

  it("drops artwork for a form the user already left", () => {
    activateDomain("book");
    setBrowseArtwork("movie", "1", "data:image/png;base64,AAA");
    expect(getState().sessions.movie.browse.artwork).toEqual({});

    setBrowseArtwork("book", "OL1W", "data:image/png;base64,BBB");
    expect(getState().sessions.book.browse.artwork).toEqual({
      "OL1W": "data:image/png;base64,BBB",
    });
  });

  it("ignores an empty artwork payload", () => {
    const before = getState();
    setBrowseArtwork("movie", "1", "");
    expect(getState()).toBe(before);
  });
});

describe("detail transitions", () => {
  it("opens a loading shell with a fresh nonce", () => {
    openDetail("book", { workKey: "OL1W" });

    const detail = getState().sessions.book.detail;
    expect(detail).toMatchObject({
      status: "loading",
      nonce: 1,
      item: { workKey: "OL1W" },
      detail: null,
      art: {},
      error: null,
    });
    expect(getState().view).toBe("detail");
  });

  it("bumps the nonce on every open so a retry re-fires", () => {
    openDetail("book", { workKey: "OL1W" });
    openDetail("book", { workKey: "OL1W" });
    expect(getState().sessions.book.detail?.nonce).toBe(2);
  });

  it("merges the reply artwork over the streamed slots", () => {
    openDetail("music", { id: "42" });
    setDetailArt("music", "art", "data:image/png;base64,STREAM");
    finishDetail("music", { id: "42" }, { art: "data:image/png;base64,REPLY" });

    const detail = getState().sessions.music.detail;
    expect(detail?.status).toBe("ready");
    expect(detail?.art).toEqual({ art: "data:image/png;base64,REPLY" });
    expect(detail?.nonce).toBe(1);
  });

  it("keeps the clicked item and artwork on failure", () => {
    openDetail("game", { id: 7, title: "Hades" });
    setDetailArt("game", "boxart", "data:image/png;base64,AAA");
    failDetail("game", "timeout");

    const detail = getState().sessions.game.detail;
    expect(detail).toMatchObject({
      status: "error",
      item: { id: 7, title: "Hades" },
      detail: null,
      error: "timeout",
      art: { boxart: "data:image/png;base64,AAA" },
    });
  });

  it("ignores a duplicate or empty slot", () => {
    openDetail("movie", { id: 1 });
    setDetailArt("movie", "poster", "data:image/png;base64,AAA");
    const afterFirst = getState();
    setDetailArt("movie", "poster", "data:image/png;base64,AAA");
    setDetailArt("movie", "still:0", "");
    expect(getState()).toBe(afterFirst);
  });

  it("returns to the grid without dropping the detail", () => {
    openDetail("movie", { id: 1 });
    finishDetail("movie", { id: 1 });
    backToBrowse("movie");

    expect(getState().view).toBe("browse");
    expect(getState().sessions.movie.view).toBe("browse");
    expect(getState().sessions.movie.detail?.status).toBe("ready");
  });
});

describe("settings round-trip", () => {
  it("returns to the detail it covered", () => {
    openDetail("movie", { id: 1 });
    openSettings();
    expect(getState().view).toBe("settings");
    expect(getState().settingsReturn).toBe("detail");

    closeSettings();
    expect(getState().view).toBe("detail");
  });

  it("returns to the grid when opened over browse", () => {
    activateDomain("movie");
    openSettings();
    closeSettings();
    expect(getState().view).toBe("browse");
  });

  it("is a no-op to close when not open", () => {
    const before = getState();
    closeSettings();
    expect(getState()).toBe(before);
  });
});

describe("profile round-trip", () => {
  it("returns to the detail it covered", () => {
    openDetail("movie", { id: 1 });
    openProfile();
    expect(getState().view).toBe("profile");
    expect(getState().profileReturn).toBe("detail");

    closeProfile();
    expect(getState().view).toBe("detail");
  });

  it("returns to the grid when opened over browse", () => {
    activateDomain("movie");
    openProfile();
    closeProfile();
    expect(getState().view).toBe("browse");
  });

  it("keeps the editor local and cancels it on Escape first", () => {
    activateDomain("movie");
    openProfile();
    startProfileEdit();
    expect(getState().profile.editing).toBe(true);

    escapeProfile();
    expect(getState().view).toBe("profile");
    expect(getState().profile.editing).toBe(false);

    escapeProfile();
    expect(getState().view).toBe("browse");
  });

  it("unwinds the password dialog before the editor and the page", () => {
    activateDomain("movie");
    openProfile();
    startProfileEdit();
    openProfilePassword();
    expect(getState().profile.passwordOpen).toBe(true);

    escapeProfile();
    expect(getState().profile.passwordOpen).toBe(false);
    expect(getState().profile.editing).toBe(true);
    expect(getState().view).toBe("profile");

    escapeProfile();
    expect(getState().profile.editing).toBe(false);
    expect(getState().view).toBe("profile");

    escapeProfile();
    expect(getState().view).toBe("browse");
  });

  it("stores the canonical account row returned by saveProfile and closes the editor", () => {
    openProfile();
    startProfileEdit();
    profileSaved({
      id: 1,
      name: "Vincent",
      username: "vincent",
      email: "vincent@example.com",
      createdAt: 1710408060,
      photo: "data:image/png;base64,AA",
      banner: "data:image/png;base64,BB",
    });

    const profile = getState().profile;
    expect(profile.name).toBe("Vincent");
    expect(profile.username).toBe("vincent");
    expect(profile.email).toBe("vincent@example.com");
    expect(profile.photo).toBe("data:image/png;base64,AA");
    expect(profile.banner).toBe("data:image/png;base64,BB");
    expect(profile.createdAt).toBe("2024-03-14T09:21:00.000Z");
    expect(profile.status).toBe("Active");
    expect(profile.editing).toBe(false);
  });

  it("also moves the signed-in account row the pill paints", () => {
    setState((state) => ({
      ...state,
      account: {
        ...state.account,
        status: "signed-in",
        user: {
          id: 1,
          name: "John",
          email: "john@example.com",
          createdAt: 1710408060,
          username: "john",
          photo: null,
          banner: null,
        },
      },
    }));
    openProfile();
    startProfileEdit();
    profileSaved({
      id: 1,
      name: "Vincent",
      email: "vincent@example.com",
      createdAt: 1710408060,
      username: "vincent",
      photo: null,
      banner: null,
    });

    expect(getState().profile.name).toBe("Vincent");
    expect(getState().account.user?.name).toBe("Vincent");
    expect(getState().account.user?.username).toBe("vincent");
  });

  it("aligns the editable sketch with the account that just confirmed", () => {
    accountConfirmed({
      id: 1,
      name: "Vincent",
      email: "vincent@example.com",
      createdAt: 1710408060,
      username: "vincent",
      photo: "data:image/png;base64,AA",
      banner: "data:image/jpeg;base64,BB",
    });

    const profile = getState().profile;
    expect(profile.name).toBe("Vincent");
    expect(profile.username).toBe("vincent");
    expect(profile.email).toBe("vincent@example.com");
    expect(profile.photo).toBe("data:image/png;base64,AA");
    expect(profile.banner).toBe("data:image/jpeg;base64,BB");
    expect(profile.createdAt).toBe("2024-03-14T09:21:00.000Z");
    expect(getState().account.status).toBe("signed-in");
  });

  it("clears the half-finished signup when the session ends", () => {
    setState((state) => ({
      ...state,
      account: {
        ...state.account,
        status: "verify",
        pendingEmail: "vincent@example.com",
        notice: "check your inbox for the code",
        error: "boom",
        busy: true,
      },
    }));

    accountSignedOut();

    expect(getState().account.status).toBe("signed-out");
    expect(getState().account.user).toBeNull();
    expect(getState().account.pendingEmail).toBe("");
    expect(getState().account.notice).toBe("");
    expect(getState().account.error).toBeNull();
    expect(getState().account.busy).toBe(false);
  });

  it("leaves a signed-out account alone when the saved row lands", () => {
    openProfile();
    startProfileEdit();
    profileSaved({
      id: 1,
      name: "Vincent",
      email: "vincent@example.com",
      createdAt: 1710408060,
      username: "vincent",
      photo: null,
      banner: null,
    });

    expect(getState().profile.name).toBe("Vincent");
    expect(getState().account.user).toBeNull();
  });

  it("cancels without touching the stored identity", () => {
    setState((state) => ({
      ...state,
      profile: {
        ...state.profile,
        name: "John",
        username: "john",
        email: "john@example.com",
        createdAt: "2024-03-14T09:21:00Z",
      },
    }));
    openProfile();
    startProfileEdit();
    openProfilePassword();
    cancelProfileEdit();

    expect(getState().profile).toMatchObject({
      name: "John",
      username: "john",
      email: "john@example.com",
      photo: null,
      banner: null,
      createdAt: "2024-03-14T09:21:00Z",
      status: "Active",
      editing: false,
      passwordOpen: false,
    });
  });

  it("closes both dialogs when leaving the page", () => {
    activateDomain("movie");
    openProfile();
    startProfileEdit();
    openProfilePassword();
    closeProfilePassword();
    openProfilePassword();
    closeProfile();

    expect(getState().view).toBe("browse");
    expect(getState().profile.editing).toBe(false);
    expect(getState().profile.passwordOpen).toBe(false);
  });

  it("leaves the page when the user picks a form", () => {
    openProfile();
    activateDomain("movie");
    expect(getState().view).toBe("browse");
  });

  it("is a no-op to close when not open", () => {
    const before = getState();
    closeProfile();
    expect(getState()).toBe(before);
  });
});

describe("my music", () => {
  it("opens as its own view and Escape returns to the grid", () => {
    openMyMusic();
    expect(getState().view).toBe("mymusic");

    closeMyMusic();
    expect(getState().view).toBe("browse");
  });

  it("leaves the view when the user picks a form", () => {
    openMyMusic();
    activateDomain("book");

    expect(getState().view).toBe("browse");
    expect(getState().activeDomain).toBe("book");
  });

  it("is a no-op to close when not open", () => {
    const before = getState();
    closeMyMusic();
    expect(getState()).toBe(before);
  });
});

describe("search reset", () => {
  it("drops every stored query and rewinds forms to trending", () => {
    startBrowse("movie", "search", "dune");
    startBrowse("book", "recommend", "Inception (Movie)");
    startHomeSearch("dune", "search");

    resetSearches();

    const state = getState();
    expect(state.sessions.movie.browse).toMatchObject({
      status: "idle",
      kind: "trending",
      query: "",
      items: [],
    });
    expect(state.sessions.book.browse).toMatchObject({
      status: "idle",
      kind: "trending",
      query: "",
    });
    expect(state.home).toMatchObject({ mode: "set", kind: "trending", query: "", detail: null });
    expect(state.searchReset).toBe(1);
  });

  it("leaves a form that is already on trending untouched", () => {
    finishBrowse("game", [{ id: 2 }]);
    const game = getState().sessions.game;

    resetSearches();

    expect(getState().sessions.game).toBe(game);
  });
});

describe("small transitions", () => {
  it("remembers a view and a scroll position", () => {
    rememberView("book", "detail");
    saveScroll("book", 640);

    const session = getState().sessions.book;
    expect(session.view).toBe("detail");
    expect(session.scrollY).toBe(640);
  });

  it("skips a no-op patch", () => {
    rememberView("book", "browse");
    const before = getState();
    rememberView("book", "browse");
    expect(getState()).toBe(before);
  });

  it("toggles the AI flag", () => {
    toggleAi();
    expect(getState().ai).toBe(true);
  });

  it("exposes the active session", () => {
    activateDomain("music");
    expect(activeSession()).toBe(getState().sessions.music);
  });
});

describe("the create seed picker", () => {
  function seed(id: string): CreateSeedRef {
    return {
      id,
      title: `Seed ${id}`,
      form: "movie",
      year: 2020,
      meta: "movie",
      overview: "",
      fields: [],
    };
  }

  it("deselects a picked seed when its chip is clicked again", () => {
    toggleCreateSeed(seed("movie:1"));
    expect(getState().create.seeds.map((picked) => picked.id)).toEqual(["movie:1"]);

    toggleCreateSeed(seed("movie:1"));
    expect(getState().create.seeds).toEqual([]);
  });

  it("holds five seeds and frees a slot when one is deselected", () => {
    for (let index = 0; index < 5; index += 1) toggleCreateSeed(seed(`movie:${index}`));
    toggleCreateSeed(seed("movie:5"));
    expect(getState().create.seeds).toHaveLength(5);
    expect(getState().create.notice).toBe("Five seeds maximum.");

    toggleCreateSeed(seed("movie:2"));
    toggleCreateSeed(seed("movie:5"));
    expect(getState().create.seeds).toHaveLength(5);
    expect(getState().create.notice).toBe("");
  });

  it("clears every picked seed at once and forgets the limit notice", () => {
    for (let index = 0; index < 5; index += 1) toggleCreateSeed(seed(`movie:${index}`));
    toggleCreateSeed(seed("movie:5"));

    clearCreateSeeds();
    const create = getState().create;
    expect(create.seeds).toEqual([]);
    expect(create.notice).toBe("");
    expect(create.noticeKind).toBe("");
  });
});

describe("the artifact's unsaved-changes guard", () => {
  function openDirty(): void {
    openArtifact("Field Notes/characters/mira-voss.md");
    finishArtifactLoad({
      path: "Field Notes/characters/mira-voss.md",
      project: "Field Notes",
      kind: "character",
      title: "Mira Voss",
      fields: [{ label: "Role", value: "Auditor" }],
      prose: ["One paragraph."],
      raw: "",
      seeds: [],
      angle: "",
      created: "2026-12-09T14:32:00Z",
      language: "en",
      modified: 1_766_000_000_000,
    });
    markArtifactDirty();
  }

  it("lets a clean artifact go without a prompt", () => {
    openArtifact("Field Notes/characters/mira-voss.md");
    finishArtifactLoad({
      path: "Field Notes/characters/mira-voss.md",
      project: "Field Notes",
      kind: "character",
      title: "Mira Voss",
      fields: [{ label: "Role", value: "Auditor" }],
      prose: ["One paragraph."],
      raw: "",
      seeds: [],
      angle: "",
      created: "2026-12-09T14:32:00Z",
      language: "en",
      modified: 1_766_000_000_000,
    });
    guardCreateExit(openProjects);
    expect(getState().create.discardOpen).toBe(false);
    expect(getState().view).toBe("projects");
  });

  it("holds a dirty artifact and asks instead of navigating", () => {
    openDirty();
    let ran = false;
    guardCreateExit(() => {
      ran = true;
    });
    expect(ran).toBe(false);
    expect(getState().view).toBe("artifact");
    expect(getState().create.discardOpen).toBe(true);
    expect(getState().create.artifact.dirty).toBe(true);
  });

  it("stays put and keeps the edits when the prompt is cancelled", () => {
    openDirty();
    guardCreateExit(openProjects);
    cancelCreateDiscard();
    expect(getState().view).toBe("artifact");
    expect(getState().create.discardOpen).toBe(false);
    expect(getState().create.artifact.dirty).toBe(true);
  });

  it("runs the held navigation once when the discard is confirmed", () => {
    openDirty();
    guardCreateExit(openProjects);
    confirmCreateDiscard();
    expect(getState().view).toBe("projects");
    expect(getState().create.discardOpen).toBe(false);

    confirmCreateDiscard();
    expect(getState().view).toBe("projects");
  });

  it("points a shelf's empty slot at that project and template", () => {
    beginCreateInProjectKind("Field Notes", "conflict");
    const create = getState().create;
    expect(getState().view).toBe("create");
    expect(create.destination).toBe("Field Notes");
    expect(create.existingProject).toBe(true);
    expect(create.template).toBe("conflict");
  });
});

describe("the concept folder", () => {
  const FIELD_NOTES = { name: "Field Notes", modified: 1_766_000_000_000, concepts: [] };

  function openArtifactAndEdit(): void {
    openArtifact("Field Notes/characters/mira-voss.md");
    finishArtifactLoad({
      path: "Field Notes/characters/mira-voss.md",
      project: "Field Notes",
      kind: "character",
      title: "Mira Voss",
      fields: [{ label: "Role", value: "Auditor" }],
      prose: ["One paragraph."],
      raw: "",
      seeds: [],
      angle: "",
      created: "2026-12-09T14:32:00Z",
      language: "en",
      modified: 1_766_000_000_000,
    });
    markArtifactDirty();
  }

  it("keeps the chosen folder and the default side by side", () => {
    finishCreateLoad("/Users/me/Writing/Concepts", "/Users/me/Documents/VanGogh", [FIELD_NOTES]);

    const create = getState().create;
    expect(create.status).toBe("ready");
    expect(create.root).toBe("/Users/me/Writing/Concepts");
    expect(create.defaultRoot).toBe("/Users/me/Documents/VanGogh");
    expect(create.projects).toHaveLength(1);
  });

  it("reports a missing folder instead of an empty library", () => {
    finishCreateLoad("/Users/me/Writing", "/Users/me/Documents/VanGogh", [FIELD_NOTES]);

    failCreateUnavailable("/Users/me/Writing", "/Users/me/Documents/VanGogh", null);

    const create = getState().create;
    expect(create.status).toBe("unavailable");
    expect(create.root).toBe("/Users/me/Writing");
    expect(create.projects).toEqual([]);
    expect(create.destination).toBe("");
  });

  it("closes the open artifact when the folder changes", () => {
    openArtifactAndEdit();
    closeCreateArtifact();
    expect(getState().create.artifact.path).toBe("");
    expect(getState().create.artifact.concept).toBeNull();
  });

  it("asks before closing a dirty artifact for a folder switch", () => {
    openArtifactAndEdit();
    let switched = false;
    discardThen(() => {
      switched = true;
    });

    expect(getState().create.discardOpen).toBe(true);
    expect(switched).toBe(false);

    confirmCreateDiscard();
    expect(switched).toBe(true);
  });

  it("drops a refused pick's path and keeps its reason", () => {
    openRootConfirm("/Volumes/Missing/Concepts");
    failRootPick("that folder cannot be written to");

    expect(getState().create.rootConfirm).toBe("");
    expect(getState().create.rootError).toBe("that folder cannot be written to");
  });

  it("clears the pending pick when the confirm is cancelled", () => {
    openRootConfirm("/Users/me/Writing");
    cancelRootConfirm();
    expect(getState().create.rootConfirm).toBe("");
  });
});

describe("collections and Profile navigation", () => {
  function syncFrames() {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    return vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  }

  it("returns a collection opened from Profile to Profile at the saved scroll", () => {
    const scrollTo = syncFrames();
    const scrollY = vi.spyOn(window, "scrollY", "get").mockReturnValue(140);
    activateDomain("movie");

    openProfile();
    expect(getState()).toMatchObject({
      view: "profile",
      profileReturn: "browse",
      profileReturnScroll: 140,
    });

    scrollY.mockReturnValue(360);
    openCollection(4);
    expect(getState()).toMatchObject({
      view: "collection",
      collectionId: 4,
      collectionReturn: "profile",
      profileScroll: 360,
    });
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

    closeCollection();
    expect(getState()).toMatchObject({ view: "profile", collectionId: null });
    expect(scrollTo).toHaveBeenLastCalledWith(0, 360);

    closeProfile();
    expect(getState().view).toBe("browse");
    expect(scrollTo).toHaveBeenLastCalledWith(0, 140);
  });

  it("keeps My Collections as the return and scroll for a sidebar-opened shelf", () => {
    const scrollTo = syncFrames();
    const scrollY = vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    openFavorites();
    scrollY.mockReturnValue(520);

    openCollection(2);
    expect(getState()).toMatchObject({
      view: "collection",
      collectionId: 2,
      collectionReturn: "favorites",
      favoritesScroll: 520,
    });

    closeCollection();
    expect(getState()).toMatchObject({ view: "favorites", collectionId: null });
    expect(scrollTo).toHaveBeenLastCalledWith(0, 520);
  });

  it("opens the library destinations for the Saved and Favorites stats", () => {
    openLibrary(false);
    expect(getState()).toMatchObject({
      view: "lists",
      library: { favoritesOnly: false },
    });

    openLibrary(true);
    expect(getState()).toMatchObject({
      view: "lists",
      library: { favoritesOnly: true },
    });
  });

  it("stores trimmed library filters and clears them on leave or reopen", () => {
    syncFrames();
    openLibrary();
    setLibraryItemFilter("  dune  ");
    expect(getState().library.itemFilter).toBe("dune");

    closeLibrary();
    expect(getState()).toMatchObject({ view: "browse", library: { itemFilter: "" } });

    setLibraryItemFilter("inception");
    openLibrary();
    expect(getState().library.itemFilter).toBe("");

    openFavorites();
    setCollectionFilter("  reads ");
    expect(getState().library.collectionFilter).toBe("reads");

    openCollection(2);
    expect(getState()).toMatchObject({
      view: "collection",
      library: { collectionFilter: "" },
    });

    closeCollection();
    setCollectionFilter("noir");
    closeFavorites();
    expect(getState()).toMatchObject({ view: "browse", library: { collectionFilter: "" } });

    setCollectionFilter("noir");
    openFavorites();
    expect(getState().library.collectionFilter).toBe("");
  });
});

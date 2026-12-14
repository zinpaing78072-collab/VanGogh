import { beforeEach, describe, expect, it } from "vitest";
import {
  pollArt,
  pollBrowse,
  pollDetail,
  pollDetailArt,
  refreshArt,
  requestBrowse,
  requestDetail,
} from "./commands";
import type { Book, Game, Movie, Song } from "./types";

/**
 * The command names and payload keys below are the Java side's contract
 * (`@KremaCommand` methods and record parameter names). A rename here without
 * the matching Java change is a silent broken IPC call, so it is pinned.
 */

const calls: Array<{ command: string; args: unknown }> = [];

beforeEach(() => {
  calls.length = 0;
  window.krema = {
    invoke: async (command: string, args?: unknown) => {
      calls.push({ command, args });
      return 0;
    },
  };
});

describe("requestBrowse", () => {
  it("maps each form to its request command and carries the refresh flag", async () => {
    await requestBrowse("movie", "trending", "", false);
    await requestBrowse("game", "search", "hades", true);
    await requestBrowse("music", "recommend", "rainy day", false);
    await requestBrowse("book", "search", "dune", true);

    expect(calls).toEqual([
      { command: "requestMovies", args: { kind: "trending", query: "", refresh: false } },
      { command: "requestGames", args: { kind: "search", query: "hades", refresh: true } },
      {
        command: "requestGeniusMusic",
        args: { kind: "recommend", query: "rainy day", refresh: false },
      },
      { command: "requestBooks", args: { kind: "search", query: "dune", refresh: true } },
    ]);
  });
});

describe("pollBrowse", () => {
  it("maps each form to its data drain", async () => {
    await pollBrowse("movie", 1);
    await pollBrowse("game", 2);
    await pollBrowse("music", 3);
    await pollBrowse("book", 4);

    expect(calls.map((call) => call.command)).toEqual([
      "pollMovieData",
      "pollGameData",
      "pollGeniusMusicData",
      "pollBookData",
    ]);
    expect(calls.map((call) => call.args)).toEqual([
      { generation: 1 },
      { generation: 2 },
      { generation: 3 },
      { generation: 4 },
    ]);
  });
});

describe("pollArt", () => {
  it("maps each form to its artwork drain", async () => {
    await pollArt("movie");
    await pollArt("game");
    await pollArt("music");
    await pollArt("book");

    expect(calls.map((call) => call.command)).toEqual([
      "pollMoviePosters",
      "pollGamePosters",
      "pollGeniusMusicPosters",
      "pollBookCovers",
    ]);
  });
});

describe("refreshArt", () => {
  it("maps each form to the re-arm of its current result set", async () => {
    await refreshArt("movie");
    await refreshArt("game");
    await refreshArt("music");
    await refreshArt("book");

    expect(calls.map((call) => call.command)).toEqual([
      "refreshMoviePosters",
      "refreshGamePosters",
      "refreshGeniusMusicPosters",
      "refreshBookCovers",
    ]);
    expect(calls.map((call) => call.args)).toEqual([{}, {}, {}, {}]);
  });
});

describe("requestDetail", () => {
  it("sends the identity field each Java handler expects", async () => {
    await requestDetail("movie", { id: 603 } as Movie);
    await requestDetail("game", { id: 42 } as Game);
    await requestDetail("music", { id: "7788" } as Song);
    await requestDetail("book", { workKey: "OL45804W" } as Book);

    expect(calls).toEqual([
      { command: "requestMovieDetail", args: { id: 603 } },
      { command: "requestGameDetail", args: { id: 42 } },
      { command: "requestSongDetail", args: { id: "7788" } },
      { command: "requestBookDetail", args: { workKey: "OL45804W" } },
    ]);
  });

  it("coerces a string id for the numeric handlers", async () => {
    await requestDetail("movie", { id: "603" } as unknown as Movie);
    expect(calls[0]?.args).toEqual({ id: 603 });
  });
});

describe("pollDetail", () => {
  it("maps each form to its detail drain", async () => {
    await pollDetail("movie", 1);
    await pollDetail("game", 2);
    await pollDetail("music", 3);
    await pollDetail("book", 4);

    expect(calls.map((call) => call.command)).toEqual([
      "pollMovieDetail",
      "pollGameDetail",
      "pollSongDetail",
      "pollBookDetail",
    ]);
  });
});

describe("pollDetailArt", () => {
  it("maps each form to its detail-art drain", async () => {
    await pollDetailArt("movie");
    await pollDetailArt("game");
    await pollDetailArt("book");
    await pollDetailArt("music");

    expect(calls.map((call) => call.command)).toEqual([
      "pollMovieDetailArt",
      "pollGameDetailArt",
      "pollBookDetailArt",
      "pollSongDetailArt",
    ]);
  });
});

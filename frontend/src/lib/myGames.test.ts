import { describe, expect, it } from "vitest";
import type { GameDetail, LocalGame, LocalGameLaunchFile } from "../bridge/types";
import {
  baseName,
  dateLabel,
  draftOfGame,
  folderKey,
  gameKey,
  launchLabel,
  monogram,
  playedLabel,
  playtimeLabel,
  sessionLabel,
  sortGames,
} from "./myGames";

function game(overrides: Partial<LocalGame>): LocalGame {
  return {
    key: "thegamesdb:1",
    title: "A Game",
    year: 0,
    genre: "",
    coverUrl: "",
    folder: null,
    executable: null,
    addedAt: 0,
    lastPlayedAt: 0,
    playtimeSeconds: 0,
    state: "unlinked",
    running: false,
    ...overrides,
  };
}

function detail(overrides: Partial<GameDetail>): GameDetail {
  return {
    id: 9,
    title: "  Hollow Knight  ",
    releaseDate: "2017-02-24",
    year: 2017,
    rating: "E - Everyone",
    players: 1,
    genres: ["Metroidvania", "Platformer", "Adventure"],
    platforms: ["PC"],
    publishers: ["Team Cherry"],
    developers: [],
    overview: "",
    youtubeUrl: "",
    recordUrl: "",
    boxartUrl: "https://images.example/hollow.jpg",
    heroUrl: "",
    stillUrls: [],
    facts: [],
    relatedSource: "",
    related: [],
    ...overrides,
  };
}

function launch(overrides: Partial<LocalGameLaunchFile>): LocalGameLaunchFile {
  return {
    path: "C:/Games/Hollow/hollow.exe",
    name: "hollow.exe",
    relative: "hollow.exe",
    custom: false,
    selected: false,
    recommended: false,
    ...overrides,
  };
}

describe("my games keys", () => {
  it("names a catalogue row by its source id", () => {
    expect(gameKey(9)).toBe("thegamesdb:9");
    expect(gameKey("9")).toBe("thegamesdb:9");
  });

  it("names a folder import by its absolute path", () => {
    expect(folderKey("C:/Games/Hollow")).toBe("folder:C:/Games/Hollow");
  });
});

describe("draftOfGame", () => {
  it("keeps the catalogue title, year, two genres and boxart", () => {
    expect(draftOfGame(detail({}))).toEqual({
      key: "thegamesdb:9",
      title: "Hollow Knight",
      year: 2017,
      genre: "Metroidvania · Platformer",
      coverUrl: "https://images.example/hollow.jpg",
    });
  });

  it("falls back to a title rather than sending a blank one", () => {
    expect(draftOfGame(detail({ title: "   " })).title).toBe("Untitled game");
  });

  it("survives a record with no artwork or genres", () => {
    const draft = draftOfGame(detail({ boxartUrl: "", genres: [] }));
    expect(draft.coverUrl).toBe("");
    expect(draft.genre).toBe("");
  });
});

describe("launchLabel", () => {
  it("shows the relative path and flags the detected best guess", () => {
    expect(launchLabel(launch({ relative: "bin/hollow.exe", recommended: true }))).toBe(
      "bin/hollow.exe · suggested"
    );
  });

  it("marks a file added by a drop or the picker", () => {
    expect(
      launchLabel(
        launch({ relative: "Desktop/Hollow.lnk", name: "Hollow.lnk", custom: true })
      )
    ).toBe("Desktop/Hollow.lnk · added");
  });

  it("keeps both notes when an added file is also the best guess", () => {
    expect(launchLabel(launch({ recommended: true, custom: true }))).toBe(
      "hollow.exe · suggested · added"
    );
  });

  it("falls back to the file name when there is no relative path", () => {
    expect(launchLabel(launch({ relative: "", name: "hollow.exe" }))).toBe("hollow.exe");
  });
});

describe("baseName", () => {  it("takes the last segment of a Windows or POSIX path", () => {
    expect(baseName("C:\\Games\\Hollow\\hollow.exe")).toBe("hollow.exe");
    expect(baseName("/games/hollow/hollow")).toBe("hollow");
  });

  it("tolerates a trailing separator and an empty value", () => {
    expect(baseName("C:/Games/Hollow/")).toBe("Hollow");
    expect(baseName(null)).toBe("");
  });
});

describe("playedLabel", () => {
  it("says so when the row was never played", () => {
    expect(playedLabel(0)).toBe("Not played yet");
  });

  it("formats epoch seconds as a short date", () => {
    // Noon UTC: the assertion holds in every timezone the app runs in.
    expect(playedLabel(1_772_020_800)).toBe("Played Feb 25, 2026");
  });
});

describe("playtimeLabel", () => {
  it("says there is no playtime before the first launch", () => {
    expect(playtimeLabel(0)).toBe("No playtime yet");
    expect(playtimeLabel(-12)).toBe("No playtime yet");
  });

  it("speaks in minutes below an hour", () => {
    expect(playtimeLabel(30)).toBe("< 1 minute");
    expect(playtimeLabel(60)).toBe("1 minute");
    expect(playtimeLabel(59 * 60)).toBe("59 minutes");
  });

  it("speaks in hours like a library counter", () => {
    expect(playtimeLabel(3600)).toBe("1 hour");
    expect(playtimeLabel(3.4 * 3600)).toBe("3.4 hours");
    expect(playtimeLabel(12.6 * 3600)).toBe("13 hours");
    expect(playtimeLabel(120 * 3600)).toBe("120 hours");
  });
});

describe("dateLabel", () => {
  it("is the stat-tile form of a date, with a dash for nothing", () => {
    expect(dateLabel(1_772_020_800)).toBe("Feb 25, 2026");
    expect(dateLabel(0)).toBe("–");
  });
});

describe("sessionLabel", () => {
  it("counts a session in minutes and seconds", () => {
    expect(sessionLabel(0)).toBe("0:00");
    expect(sessionLabel(7)).toBe("0:07");
    expect(sessionLabel(65)).toBe("1:05");
    expect(sessionLabel(59 * 60 + 59)).toBe("59:59");
  });

  it("adds the hour past 60 minutes", () => {
    expect(sessionLabel(3600)).toBe("1:00:00");
    expect(sessionLabel(75 * 60 + 5)).toBe("1:15:05");
  });

  it("never counts backwards on a broken value", () => {
    expect(sessionLabel(-30)).toBe("0:00");
    expect(sessionLabel(Number.NaN)).toBe("0:00");
  });
});

describe("monogram", () => {
  it("uses the first letter, and a question mark for a blank title", () => {
    expect(monogram("hollow knight")).toBe("H");
    expect(monogram("   ")).toBe("?");
  });
});

describe("sortGames", () => {
  it("puts playable installs first, then the rows needing setup by newest add", () => {
    const rows = [
      game({ key: "a", state: "missing", addedAt: 10 }),
      game({ key: "b", state: "unlinked", addedAt: 20 }),
      game({ key: "c", state: "ready", addedAt: 1 }),
      game({ key: "d", state: "ready", addedAt: 30 }),
      game({ key: "e", state: "nofile", addedAt: 5 }),
    ];

    expect(sortGames(rows).map((row) => row.key)).toEqual(["d", "c", "e", "b", "a"]);
  });

  it("does not reorder the stored array in place", () => {
    const rows = [game({ key: "a", state: "unlinked" }), game({ key: "b", state: "ready" })];
    const sorted = sortGames(rows);
    expect(rows.map((row) => row.key)).toEqual(["a", "b"]);
    expect(sorted.map((row) => row.key)).toEqual(["b", "a"]);
  });
});

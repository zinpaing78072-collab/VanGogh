import { describe, expect, it } from "vitest";
import {
  albumGroups,
  filterTracks,
  findLocalMatches,
  formatDuration,
  formatRuntime,
  normalizeTitle,
  sortTracks,
  totalDuration,
  type Track,
} from "./music";

function track(patch: Partial<Track> & Pick<Track, "id">): Track {
  return {
    title: patch.id,
    artist: "Artist",
    album: "Album",
    genre: "Genre",
    year: 2024,
    duration: 200,
    path: "",
    demo: true,
    ...patch,
  };
}

const TRACKS: Track[] = [
  track({ id: "a", title: "Neon Rain", artist: "Kairo Signal", album: "Afterimage", duration: 214 }),
  track({ id: "b", title: "Salt Air", artist: "Paper Meridian", album: "Low Tide Theory", duration: 186 }),
  track({ id: "c", title: "Afterimage", artist: "Kairo Signal", album: "Afterimage", duration: 240 }),
  track({ id: "d", title: "Blue Note Avenue", artist: "Miro Vale", album: "Copper Skies", duration: 150 }),
];

describe("formatDuration", () => {
  it("formats a real length and refuses an unknown one", () => {
    expect(formatDuration(214)).toBe("3:34");
    expect(formatDuration(0)).toBe("—");
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(undefined)).toBe("—");
  });

  it("rounds fractional clock seconds", () => {
    expect(formatDuration(59.6)).toBe("1:00");
  });
});

describe("formatRuntime", () => {
  it("uses hours only once there is an hour", () => {
    expect(formatRuntime(42 * 60)).toBe("42m");
    expect(formatRuntime(3 * 3600 + 12 * 60)).toBe("3h 12m");
    expect(formatRuntime(0)).toBe("0m");
  });
});

describe("filterTracks", () => {
  it("searches title, artist, album, genre and year", () => {
    expect(filterTracks(TRACKS, "kairo").map((row) => row.id)).toEqual(["a", "c"]);
    expect(filterTracks(TRACKS, "copper").map((row) => row.id)).toEqual(["d"]);
    expect(filterTracks(TRACKS, "2024")).toHaveLength(4);
  });

  it("narrows by album as well as the search term", () => {
    expect(filterTracks(TRACKS, "", "Afterimage").map((row) => row.id)).toEqual(["a", "c"]);
    expect(filterTracks(TRACKS, "blue", "Afterimage")).toEqual([]);
  });

  it("treats blank input as no filter", () => {
    expect(filterTracks(TRACKS, "   ")).toHaveLength(4);
  });
});

describe("sortTracks", () => {
  it("sorts a copy, leaving the caller's list alone", () => {
    const sorted = sortTracks(TRACKS, "title");
    expect(sorted.map((row) => row.title)).toEqual([
      "Afterimage",
      "Blue Note Avenue",
      "Neon Rain",
      "Salt Air",
    ]);
    expect(TRACKS.map((row) => row.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("honours the direction and breaks ties by title", () => {
    expect(sortTracks(TRACKS, "artist").map((row) => row.id)).toEqual(["c", "a", "d", "b"]);
    expect(sortTracks(TRACKS, "duration", "desc").map((row) => row.id)).toEqual(["c", "a", "b", "d"]);
  });
});

describe("albumGroups", () => {
  it("counts each album once, alphabetically", () => {
    expect(albumGroups(TRACKS)).toEqual([
      { album: "Afterimage", artist: "Kairo Signal", count: 2 },
      { album: "Copper Skies", artist: "Miro Vale", count: 1 },
      { album: "Low Tide Theory", artist: "Paper Meridian", count: 1 },
    ]);
  });
});

describe("totalDuration", () => {
  it("adds the known lengths and ignores nothing silently", () => {
    expect(totalDuration(TRACKS)).toBe(790);
  });
});

describe("findLocalMatches", () => {
  const LOCAL: Track[] = [
    track({ id: "l1", title: "Dreams", artist: "Fleetwood Mac" }),
    track({ id: "l2", title: "Dreams (2004 Remaster)", artist: "Fleetwood Mac" }),
    track({ id: "l3", title: "Dreams", artist: "The Cranberries" }),
    track({ id: "l4", title: "Dreaming", artist: "Someone Else" }),
  ];

  it("folds case, accents and punctuation", () => {
    expect(normalizeTitle("  Déjà-Vu (Live!) ")).toBe("deja vu live");
  });

  it("matches a tag that contains the title or carries the extra suffix", () => {
    expect(findLocalMatches(LOCAL, "Dreams").map((row) => row.id)).toEqual([
      "l1",
      "l3",
      "l2",
    ]);
    expect(findLocalMatches(LOCAL, "DREAMS (2004 Remaster)").map((row) => row.id)).toEqual([
      "l2",
      "l1",
      "l3",
    ]);
  });

  it("ranks the same artist above another artist's exact title", () => {
    expect(findLocalMatches(LOCAL, "Dreams", "Fleetwood Mac").map((row) => row.id)).toEqual([
      "l1",
      "l2",
      "l3",
    ]);
  });

  it("returns nothing when the library has no such title", () => {
    expect(findLocalMatches(LOCAL, "Rumours")).toEqual([]);
    expect(findLocalMatches(LOCAL, "   ")).toEqual([]);
  });
});

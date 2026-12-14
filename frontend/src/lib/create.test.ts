import { describe, expect, it } from "vitest";
import type { CreateConcept, CreateSeedRef } from "../app/types";
import {
  CREATE_KINDS,
  CREATE_LANGUAGES,
  folderName,
  languageLabel,
  kindMeta,
  seedMeta,
  dateLabel,
  relativeTime,
  isRawConcept,
  saveDraftFrom,
} from "./create";

function concept(patch: Partial<CreateConcept> = {}): CreateConcept {
  return {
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
    ...patch,
  };
}

describe("concept languages", () => {
  it("offers English and Burmese, each labelled in its own script", () => {
    expect(CREATE_LANGUAGES.map((language) => language.id)).toEqual(["en", "my"]);
    expect(languageLabel("my")).toBe("မြန်မာ");
  });

  it("falls back to English for an unknown id", () => {
    expect(languageLabel("")).toBe("English");
    expect(languageLabel("fr")).toBe("English");
  });
});

function seed(patch: Partial<CreateSeedRef> = {}): CreateSeedRef {
  return {
    id: "dune",
    title: "Dune",
    form: "book",
    year: 1965,
    meta: "Frank Herbert",
    overview: "",
    fields: [],
    ...patch,
  };
}

describe("kindMeta", () => {
  it("carries the shelf order the project screen paints", () => {
    expect(CREATE_KINDS.map((kind) => kind.id)).toEqual([
      "world",
      "faction",
      "character",
      "storyline",
      "conflict",
    ]);
  });

  it("resolves every known id and falls back to the first", () => {
    expect(kindMeta("storyline").folder).toBe("storylines");
    expect(kindMeta("conflict").fields).toContain("Flashpoint");
    expect(kindMeta("nonsense").id).toBe("world");
  });
});

describe("seedMeta", () => {
  it("names a typed seed and a concept seed", () => {
    expect(seedMeta(seed({ form: "typed" }))).toBe("Typed seed");
    expect(seedMeta(seed({ form: "concept", meta: "faction" }))).toBe("Concept · Faction");
  });

  it("shows a saved work's form and year, dropping the year when absent", () => {
    expect(seedMeta(seed())).toBe("Book · 1965");
    expect(seedMeta(seed({ form: "movie", year: 0 }))).toBe("Movie");
  });
});

describe("dateLabel", () => {
  it("formats a frontmatter timestamp", () => {
    // Local wall-clock, so the assertion holds in any timezone.
    expect(dateLabel("2026-12-09T14:32:00")).toBe("9 Dec 2026, 14:32");
  });

  it("keeps junk rather than inventing a date", () => {
    expect(dateLabel("")).toBe("unknown");
    expect(dateLabel("not a date")).toBe("not a date");
  });
});

describe("relativeTime", () => {
  it("steps through minutes, hours and days", () => {
    const now = Date.now();
    expect(relativeTime(0)).toBe("not yet");
    expect(relativeTime(now)).toBe("just now");
    expect(relativeTime(now - 12 * 60000)).toBe("12 min ago");
    expect(relativeTime(now - 3 * 3600000)).toBe("3 h ago");
    expect(relativeTime(now - 4 * 86400000)).toBe("4 d ago");
  });
});

describe("isRawConcept", () => {
  it("is true only with no fields and a body", () => {
    expect(isRawConcept(concept({ fields: [], raw: "# Notes" }))).toBe(true);
    expect(isRawConcept(concept({ fields: [], raw: "   " }))).toBe(false);
    expect(isRawConcept(concept({ raw: "# Notes" }))).toBe(false);
  });
});

describe("saveDraftFrom", () => {
  it("drops empty fields and paragraphs but keeps the path and title", () => {
    const draft = saveDraftFrom(
      concept({
        fields: [
          { label: "Role", value: "Auditor" },
          { label: "Want", value: "  " },
        ],
        prose: ["One paragraph.", "", "   ", "Two."],
      })
    );
    expect(draft.path).toBe("Field Notes/characters/mira-voss.md");
    expect(draft.title).toBe("Mira Voss");
    expect(draft.fields).toEqual([{ label: "Role", value: "Auditor" }]);
    expect(draft.prose).toEqual(["One paragraph.", "Two."]);
    expect(draft.raw).toBe("");
    expect(draft.expectedModified).toBe(1_766_000_000_000);
    expect(draft.force).toBe(false);
  });

  it("sends raw only in raw mode", () => {
    expect(saveDraftFrom(concept({ fields: [], raw: "# Notes" })).raw).toBe("# Notes");
  });

  it("forces a save by clearing the mtime guard", () => {
    const draft = saveDraftFrom(concept(), true);
    expect(draft.expectedModified).toBe(0);
    expect(draft.force).toBe(true);
  });
});

describe("folderName", () => {
  it("keeps the last segment of a POSIX path", () => {
    expect(folderName("/Users/me/Writing/Concepts")).toBe("Concepts");
  });

  it("reads a Windows path the same way", () => {
    expect(folderName("C:\\Users\\me\\Documents\\Vault\\Concepts")).toBe("Concepts");
  });

  it("ignores a trailing separator", () => {
    expect(folderName("/Users/me/Writing/Concepts/")).toBe("Concepts");
    expect(folderName("C:\\Vault\\Concepts\\")).toBe("Concepts");
  });

  it("keeps a root-only path readable", () => {
    expect(folderName("/")).toBe("/");
  });

  it("returns a bare name unchanged", () => {
    expect(folderName("Concepts")).toBe("Concepts");
  });
});
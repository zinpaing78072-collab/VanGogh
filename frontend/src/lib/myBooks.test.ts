import { describe, expect, it } from "vitest";
import type { BookDetail, LocalBook, LocalBookFile } from "../bridge/types";
import {
  baseName,
  bookKey,
  dateLabel,
  draftOfBook,
  fileKey,
  fileLabel,
  folderKey,
  monogram,
  percentLabel,
  progressLabel,
  readLabel,
  readerUrl,
  resumePage,
  sortBooks,
} from "./myBooks";

function book(overrides: Partial<LocalBook>): LocalBook {
  return {
    key: "openlibrary:OL1W",
    title: "A Book",
    author: "",
    year: 0,
    coverUrl: "",
    folder: null,
    file: null,
    addedAt: 0,
    lastReadAt: 0,
    lastPage: 0,
    pageCount: 0,
    progress: 0,
    state: "unlinked",
    ...overrides,
  };
}

function detail(overrides: Partial<BookDetail>): BookDetail {
  return {
    workKey: "OL1W",
    title: "  The Left Hand of Darkness  ",
    year: 1969,
    pages: 304,
    editionCount: 4,
    rating: 4.2,
    ratingCount: 90,
    description: "",
    sampleUrl: "",
    subjects: [],
    setting: "",
    coverUrl: "https://covers.example/darkness.jpg",
    openLibraryUrl: "",
    facts: [],
    editions: [],
    author: {
      name: "Ursula K. Le Guin",
      dates: "",
      bio: "",
      photoUrl: "",
      wikipediaUrl: "",
      openLibraryUrl: "",
    },
    similar: [],
    ...overrides,
  };
}

function pickerFile(overrides: Partial<LocalBookFile>): LocalBookFile {
  return {
    path: "C:/Books/Le Guin/darkness.pdf",
    name: "darkness.pdf",
    relative: "darkness.pdf",
    custom: false,
    selected: false,
    recommended: false,
    ...overrides,
  };
}

describe("my books keys", () => {
  it("names a catalogue row by its work key", () => {
    expect(bookKey("OL1W")).toBe("openlibrary:OL1W");
  });

  it("names file and folder imports by their absolute paths", () => {
    expect(fileKey("C:/Books/darkness.pdf")).toBe("file:C:/Books/darkness.pdf");
    expect(folderKey("C:/Books/Le Guin")).toBe("folder:C:/Books/Le Guin");
  });
});

describe("draftOfBook", () => {
  it("keeps the catalogue title, author, year and cover", () => {
    expect(draftOfBook(detail({}))).toEqual({
      key: "openlibrary:OL1W",
      title: "The Left Hand of Darkness",
      author: "Ursula K. Le Guin",
      year: 1969,
      coverUrl: "https://covers.example/darkness.jpg",
    });
  });

  it("falls back to a title rather than sending a blank one", () => {
    expect(draftOfBook(detail({ title: "   " })).title).toBe("Untitled book");
  });

  it("survives a record with no author or artwork", () => {
    const draft = draftOfBook(detail({ coverUrl: "", author: undefined as never }));
    expect(draft.coverUrl).toBe("");
    expect(draft.author).toBe("");
  });
});

describe("fileLabel", () => {
  it("shows the relative path and flags the detected best guess", () => {
    expect(fileLabel(pickerFile({ relative: "series/one.pdf", recommended: true }))).toBe(
      "series/one.pdf · suggested"
    );
  });

  it("marks a single picked file", () => {
    expect(fileLabel(pickerFile({ custom: true, relative: "" }))).toBe(
      "darkness.pdf · single file"
    );
  });

  it("does not call the selected file suggested", () => {
    expect(fileLabel(pickerFile({ recommended: true, selected: true }))).toBe("darkness.pdf");
  });
});

describe("baseName and monogram", () => {
  it("takes the last segment of a path", () => {
    expect(baseName("C:\\Books\\Le Guin\\darkness.pdf")).toBe("darkness.pdf");
    expect(baseName("/books/darkness.pdf")).toBe("darkness.pdf");
    expect(baseName(null)).toBe("");
  });

  it("uses the first letter of a title", () => {
    expect(monogram("the dispossessed")).toBe("T");
    expect(monogram("   ")).toBe("?");
  });
});

describe("reading labels", () => {
  it("says so when the row was never read", () => {
    expect(readLabel(0)).toBe("Not read yet");
  });

  it("formats a read date", () => {
    expect(readLabel(1_772_020_800)).toBe("Read Feb 25, 2026");
  });

  it("is the stat-tile form of a date, with a dash for nothing", () => {
    expect(dateLabel(1_772_020_800)).toBe("Feb 25, 2026");
    expect(dateLabel(0)).toBe("–");
  });

  it("speaks progress in pages or percent", () => {
    expect(progressLabel(book({ lastPage: 42, pageCount: 320 }))).toBe("Page 42 of 320");
    expect(progressLabel(book({ pageCount: 320 }))).toBe("320 pages");
    expect(progressLabel(book({}))).toBe("Not started");
    expect(percentLabel(0.426)).toBe("43%");
    expect(percentLabel(2)).toBe("100%");
  });

  it("resumes inside the known page count", () => {
    expect(resumePage(book({ lastPage: 42, pageCount: 320 }))).toBe(42);
    expect(resumePage(book({ lastPage: 900, pageCount: 320 }))).toBe(320);
    expect(resumePage(book({ lastPage: 0, pageCount: 320 }))).toBe(1);
  });
});

describe("readerUrl", () => {
  it("adds the encoded path to the tokenized base URL", () => {
    const url = readerUrl("http://127.0.0.1:9000/book?token=abc", "C:/Books/Le Guin/a b.pdf");
    expect(url).toBe(
      "http://127.0.0.1:9000/book?token=abc&path=C%3A%2FBooks%2FLe%20Guin%2Fa%20b.pdf"
    );
  });

  it("returns nothing when the server did not start", () => {
    expect(readerUrl("", "C:/Books/a.pdf")).toBe("");
    expect(readerUrl("http://127.0.0.1:9000/book?token=abc", "")).toBe("");
  });
});

describe("sortBooks", () => {
  it("puts readable PDFs first, then the rows needing setup by newest add", () => {
    const rows = [
      book({ key: "a", state: "missing", addedAt: 10 }),
      book({ key: "b", state: "unlinked", addedAt: 20 }),
      book({ key: "c", state: "ready", addedAt: 1 }),
      book({ key: "d", state: "ready", addedAt: 30 }),
      book({ key: "e", state: "nofile", addedAt: 5 }),
    ];

    expect(sortBooks(rows).map((row) => row.key)).toEqual(["d", "c", "e", "b", "a"]);
  });

  it("does not reorder the stored array in place", () => {
    const rows = [book({ key: "a", state: "unlinked" }), book({ key: "b", state: "ready" })];
    const sorted = sortBooks(rows);
    expect(rows.map((row) => row.key)).toEqual(["a", "b"]);
    expect(sorted.map((row) => row.key)).toEqual(["b", "a"]);
  });
});

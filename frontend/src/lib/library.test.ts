import { describe, expect, it } from "vitest";
import type { Book, Game, Movie, Song } from "../bridge/types";
import type { Collection, LibraryItem } from "../app/types";
import {
  bookCardDraft,
  filterCollections,
  filterSavedItems,
  gameCardDraft,
  movieCardDraft,
  songCardDraft,
} from "./library";

const MOVIE: Movie = {
  id: 157336,
  title: "Interstellar",
  year: 2014,
  rating: 8.4,
  genre: "Adventure",
  overview: "A team of explorers travel through a wormhole.",
  posterUrl: "https://image.tmdb.org/t/p/w500/interstellar.jpg",
};

const GAME: Game = {
  id: 10225,
  game_title: "Minecraft",
  release_date: "2011-11-18",
  ageRating: "E10+ - Everyone 10+",
  genre: "Sandbox",
  overview: "Build, explore and survive.",
  posterUrl: "https://cdn.thegamesdb.net/images/medium/boxart/10225.jpg",
};

const SONG: Song = {
  id: "8434253",
  title: "Anti-Hero",
  artist: "Taylor Swift",
  year: 2022,
  primaryType: "Song",
  genre: "Pop",
  posterUrl: "https://images.genius.com/anti-hero.jpg",
};

const BOOK: Book = {
  workKey: "OL893414W",
  title: "Dune",
  author: "Frank Herbert",
  year: 1965,
  rating: 4.2,
  subjects: "Science fiction",
  firstSentence: "A beginning is the time for taking the most delicate care.",
  pages: 592,
  editionCount: 12,
  coverUrl: "https://covers.openlibrary.org/b/id/11481354-L.jpg",
};

describe("browse card → library row", () => {
  it("keeps the movie card's title, year, genre, score and poster", () => {
    expect(movieCardDraft(MOVIE)).toEqual({
      id: "157336",
      form: "movie",
      title: "Interstellar",
      creator: "",
      year: 2014,
      meta: "Adventure",
      rating: "8.4",
      artUrl: MOVIE.posterUrl,
      overview: MOVIE.overview,
    });
  });

  it("keeps the game's release year, genre and age rating", () => {
    expect(gameCardDraft(GAME)).toEqual({
      id: "10225",
      form: "game",
      title: "Minecraft",
      creator: "",
      year: 2011,
      meta: "Sandbox",
      rating: "E10+ - Everyone 10+",
      artUrl: GAME.posterUrl,
      overview: GAME.overview,
    });
  });

  it("keeps the song's artist and type · genre line", () => {
    expect(songCardDraft(SONG)).toEqual({
      id: "8434253",
      form: "music",
      title: "Anti-Hero",
      creator: "Taylor Swift",
      year: 2022,
      meta: "Song · Pop",
      rating: "",
      artUrl: SONG.posterUrl,
      overview: "",
    });
  });

  it("keeps the book's author, page count, score and cover", () => {
    expect(bookCardDraft(BOOK)).toEqual({
      id: "OL893414W",
      form: "book",
      title: "Dune",
      creator: "Frank Herbert",
      year: 1965,
      meta: "592 pages",
      rating: "4.2",
      artUrl: BOOK.coverUrl,
      overview: BOOK.firstSentence,
    });
  });

  it("falls back to subjects when the card has no page count", () => {
    expect(bookCardDraft({ ...BOOK, pages: 0 }).meta).toBe("Science fiction");
  });
});

function saved(id: string, title: string, creator = "Creator"): LibraryItem {
  return {
    id,
    form: "movie",
    title,
    creator,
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
  };
}

function collection(id: number, name: string): Collection {
  return { id, name, accent: "pink", blurb: "", memberIds: [] };
}

describe("local library filters", () => {
  const items = [
    saved("1", "Dune", "Frank Herbert"),
    saved("2", "Inception", "Christopher Nolan"),
    saved("3", "Late-Night Dune"),
  ];

  it("filters saved items by trimmed, case-insensitive title substring", () => {
    expect(filterSavedItems(items, "  dUnE  ").map((item) => item.id)).toEqual(["1", "3"]);
    expect(filterSavedItems(items, "nolan")).toEqual([]);
  });

  it("shows every saved item for an empty or blank filter", () => {
    expect(filterSavedItems(items, "")).toBe(items);
    expect(filterSavedItems(items, "   ")).toBe(items);
  });

  it("filters collections by trimmed, case-insensitive name substring", () => {
    const shelves = [
      collection(1, "Neon Noir"),
      collection(2, "Late-Night Reads"),
    ];
    expect(filterCollections(shelves, "  night ").map((shelf) => shelf.id)).toEqual([2]);
    expect(filterCollections(shelves, "zzz")).toEqual([]);
    expect(filterCollections(shelves, "")).toBe(shelves);
  });
});

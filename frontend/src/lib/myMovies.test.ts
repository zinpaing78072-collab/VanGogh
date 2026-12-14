import { describe, expect, it } from "vitest";
import type { MovieDetail } from "../bridge/types";
import { catalogueKey, draftOfMovie } from "./myMovies";

function detail(overrides: Partial<MovieDetail>): MovieDetail {
  return {
    id: 27205,
    title: "  Inception  ",
    tagline: "",
    overview: "",
    releaseDate: "2010-07-16",
    year: 2010,
    runtimeMinutes: 148,
    certification: "PG-13",
    rating: 8.4,
    voteCount: 2_340_000,
    genres: [],
    keywords: [],
    posterUrl: "https://image.tmdb.org/t/p/w500/poster.jpg",
    tmdbUrl: "https://www.themoviedb.org/movie/27205",
    trailerUrl: "",
    facts: [],
    cast: [],
    stills: [],
    similar: [],
    ...overrides,
  };
}

describe("my movies keys", () => {
  it("names a catalogue film by its TMDB id", () => {
    expect(catalogueKey(27205)).toBe("tmdb:27205");
    expect(catalogueKey("27205")).toBe("tmdb:27205");
  });
});

describe("draftOfMovie", () => {
  it("keeps the catalogue key and trims the title", () => {
    expect(draftOfMovie(detail({}))).toEqual({
      key: "tmdb:27205",
      title: "Inception",
    });
  });

  it("falls back to a title rather than sending a blank one", () => {
    expect(draftOfMovie(detail({ title: "   " })).title).toBe("Untitled movie");
  });
});

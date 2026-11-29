import type { Book, Game, LibraryItem, Movie, Song } from "../bridge/types";

/**
 * My Lists row → the card record its detail view expects.
 *
 * `openDetail` hands the clicked record to the detail hook as the loading
 * shell, and the detail commands read one identity field from it (`id` for
 * films, songs and games, `workKey` for books). A saved row keeps the source's
 * own key, so this rebuilds just enough of the browse shape to open it.
 */
export function libraryCard(item: LibraryItem): Movie | Game | Song | Book {
  switch (item.form) {
    case "game":
      return {
        id: Number(item.id),
        game_title: item.title,
        release_date: String(item.year),
        ageRating: item.rating,
        genre: item.meta,
        overview: item.overview,
        posterUrl: item.artUrl,
      };
    case "music":
      return {
        id: item.id,
        title: item.title,
        artist: item.creator,
        year: item.year,
        primaryType: "Song",
        genre: item.meta,
        posterUrl: item.artUrl,
      };
    case "book":
      return {
        workKey: item.id,
        title: item.title,
        author: item.creator,
        year: item.year,
        rating: Number(item.rating) || 0,
        subjects: item.meta,
        firstSentence: "",
        pages: 0,
        editionCount: 0,
        coverUrl: item.artUrl,
      };
    default:
      return {
        id: Number(item.id),
        title: item.title,
        year: item.year,
        rating: Number(item.rating) || 0,
        genre: item.meta,
        overview: item.overview,
        posterUrl: item.artUrl,
      };
  }
}

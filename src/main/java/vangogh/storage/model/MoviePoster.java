package vangogh.storage.model;

/**
 * One {@code local_movie_poster} row: the TMDB title match cached for a local
 * movie, holding the poster URL and MIME type while the image bytes live as a
 * file under {@code ~/.van-gogh/my-movie-posters}.
 */
public record MoviePoster(int tmdbId, String url, String mime) {
}

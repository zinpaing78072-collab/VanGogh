package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import org.jooq.DSLContext;
import org.jooq.Field;
import org.jooq.Record;
import org.jooq.Table;
import org.jooq.impl.DSL;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalSong;
import vangogh.storage.model.LocalSongTags;

import java.nio.file.Path;

import static vangogh.db.Tables.LOCAL_ALBUM;
import static vangogh.db.Tables.LOCAL_ARTIST;
import static vangogh.db.Tables.LOCAL_FOLDER;
import static vangogh.db.Tables.LOCAL_GENRE;
import static vangogh.db.Tables.LOCAL_SONG;
import static org.jooq.impl.DSL.name;
import static org.jooq.impl.DSL.table;

/**
 * The local music file index: {@code local_song.uri} is an absolute path on
 * this machine and {@code local_song.user_id} is the user who imported it.
 *
 * <p>Rows start as just a path. The page reads the file's tags with
 * music-metadata and saves them through {@link #saveTags}, so a later launch
 * builds My Music from these rows without reopening every file.
 * {@code tags_read_at} records whether that read happened; 0 means the page
 * still has to read the file. Editing a tag in another app therefore does not
 * show up until the page reads and saves that file again.
 *
 * <p>Repeated tag values live once per user in the lookup tables
 * ({@code local_artist}, {@code local_album}, {@code local_genre} and
 * {@code local_folder}); {@code local_song} stores a foreign key for each tag
 * instead of copied text. Album artist and year travel with the album, so a
 * song's album lookup owns both.
 *
 * <p>{@code UNIQUE(user_id, uri)} makes importing the same folder twice
 * idempotent for one user: the second scan inserts nothing and leaves the
 * existing rows (and their cached tags) alone. Another user may still index the
 * same path. Metadata is a cache, not an identity: two files with the same tags
 * remain two rows, sharing the lookup rows.
 */
public final class LocalSongRepository {

    private final Database database;

    public LocalSongRepository(Database database) {
        this.database = database;
    }

    /** Every indexed row for {@code userId}, ordered by path. */
    public Either<FetchError, List<LocalSong>> list(long userId) {
        return Database.attempt("localSong.list", () -> database.read(context -> {
            Table<Record> artist = table(name("local_artist")).as("artist");
            Table<Record> album = table(name("local_album")).as("album");
            Table<Record> albumArtist = table(name("local_artist")).as("album_artist");
            Table<Record> genre = table(name("local_genre")).as("genre");
            Table<Record> folder = table(name("local_folder")).as("folder");
            return List.ofAll(context.select(
                            LOCAL_SONG.URI,
                            LOCAL_SONG.TITLE,
                            col("artist", "name", String.class).as("artist_name"),
                            col("album", "title", String.class).as("album_title"),
                            col("album_artist", "name", String.class).as("album_artist_name"),
                            col("genre", "name", String.class).as("genre_name"),
                            col("album", "year", Integer.class).as("album_year"),
                            LOCAL_SONG.DURATION_MS,
                            LOCAL_SONG.TRACK_NO,
                            col("folder", "path", String.class).as("folder_path"),
                            LOCAL_SONG.TAGS_READ_AT)
                    .from(LOCAL_SONG)
                    .leftJoin(artist)
                    .on(col("artist", "local_artist_id", Integer.class).eq(LOCAL_SONG.ARTIST_ID))
                    .leftJoin(album)
                    .on(col("album", "local_album_id", Integer.class).eq(LOCAL_SONG.ALBUM_ID))
                    .leftJoin(albumArtist)
                    .on(col("album_artist", "local_artist_id", Integer.class)
                            .eq(col("album", "album_artist_id", Integer.class)))
                    .leftJoin(genre)
                    .on(col("genre", "local_genre_id", Integer.class).eq(LOCAL_SONG.GENRE_ID))
                    .leftJoin(folder)
                    .on(col("folder", "local_folder_id", Integer.class).eq(LOCAL_SONG.FOLDER_ID))
                    .where(LOCAL_SONG.USER_ID.eq((int) userId))
                    .orderBy(LOCAL_SONG.URI.asc())
                    .fetch(LocalSongRepository::song));
        }));
    }

    /** Inserts every path that is not already indexed for {@code userId}. */
    public Either<FetchError, Integer> addAll(long userId, List<String> uris) {
        return Database.attempt("localSong.addAll", () -> database.write(context -> {
            int inserted = 0;
            for (String uri : uris) {
                inserted += context.insertInto(LOCAL_SONG)
                        .set(LOCAL_SONG.USER_ID, (int) userId)
                        .set(LOCAL_SONG.URI, uri)
                        .onConflict(LOCAL_SONG.USER_ID, LOCAL_SONG.URI)
                        .doNothing()
                        .execute();
            }
            return inserted;
        }));
    }

    /**
     * Writes the tags the page read, in one transaction. Repeated artist,
     * album, genre and folder values reuse one lookup row per user. A URI that
     * is not indexed for this user updates nothing and is not an error: the row
     * may have been removed while the page was reading.
     */
    public Either<FetchError, Integer> saveTags(
            long userId, List<LocalSongTags> tags, long readAt) {
        return Database.attempt("localSong.saveTags", () -> database.write(context -> {
            int updated = 0;
            int owner = (int) userId;
            for (LocalSongTags tag : tags) {
                if (tag == null || tag.uri() == null || tag.uri().isBlank()) {
                    continue;
                }
                Integer artistId = artistId(context, owner, tag.artist());
                String albumArtistName = tag.albumArtist() != null
                        ? tag.albumArtist() : tag.artist();
                Integer albumArtistId = artistId(context, owner, albumArtistName);
                Integer albumId = albumId(context, owner, tag.album(), albumArtistId, tag.year());
                Integer genreId = genreId(context, owner, tag.genre());
                Integer folderId = folderId(context, owner, folderOf(tag.uri()));
                updated += context.update(LOCAL_SONG)
                        .set(LOCAL_SONG.TITLE, tag.title())
                        .set(LOCAL_SONG.ARTIST_ID, artistId)
                        .set(LOCAL_SONG.ALBUM_ID, albumId)
                        .set(LOCAL_SONG.GENRE_ID, genreId)
                        .set(LOCAL_SONG.DURATION_MS, tag.durationMs())
                        .set(LOCAL_SONG.TRACK_NO, tag.trackNo())
                        .set(LOCAL_SONG.FOLDER_ID, folderId)
                        .set(LOCAL_SONG.TAGS_READ_AT, (int) readAt)
                        .where(LOCAL_SONG.USER_ID.eq(owner))
                        .and(LOCAL_SONG.URI.eq(tag.uri()))
                        .execute();
            }
            return updated;
        }));
    }

    public Either<FetchError, Integer> remove(long userId, String uri) {
        return Database.attempt("localSong.remove", () -> database.write(context ->
                context.deleteFrom(LOCAL_SONG)
                        .where(LOCAL_SONG.USER_ID.eq((int) userId))
                        .and(LOCAL_SONG.URI.eq(uri))
                        .execute()));
    }

    public Either<FetchError, Integer> clear(long userId) {
        return Database.attempt("localSong.clear", () -> database.write(context ->
                context.deleteFrom(LOCAL_SONG)
                        .where(LOCAL_SONG.USER_ID.eq((int) userId))
                        .execute()));
    }

    // ------------------------------------------------------------- lookups

    private static Integer artistId(DSLContext context, int userId, String name) {
        if (name == null) {
            return null;
        }
        context.insertInto(LOCAL_ARTIST)
                .set(LOCAL_ARTIST.USER_ID, userId)
                .set(LOCAL_ARTIST.NAME, name)
                .onConflict(LOCAL_ARTIST.USER_ID, LOCAL_ARTIST.NAME)
                .doNothing()
                .execute();
        return context.select(LOCAL_ARTIST.LOCAL_ARTIST_ID)
                .from(LOCAL_ARTIST)
                .where(LOCAL_ARTIST.USER_ID.eq(userId))
                .and(LOCAL_ARTIST.NAME.eq(name))
                .fetchOne(LOCAL_ARTIST.LOCAL_ARTIST_ID);
    }

    private static Integer albumId(DSLContext context, int userId, String title,
                                   Integer albumArtistId, int year) {
        if (title == null) {
            return null;
        }
        Integer existing = selectAlbumId(context, userId, title, albumArtistId, year);
        if (existing != null) {
            return existing;
        }
        context.insertInto(LOCAL_ALBUM)
                .set(LOCAL_ALBUM.USER_ID, userId)
                .set(LOCAL_ALBUM.TITLE, title)
                .set(LOCAL_ALBUM.ALBUM_ARTIST_ID, albumArtistId)
                .set(LOCAL_ALBUM.YEAR, year)
                .execute();
        return selectAlbumId(context, userId, title, albumArtistId, year);
    }

    private static Integer selectAlbumId(DSLContext context, int userId, String title,
                                         Integer albumArtistId, int year) {
        return context.select(LOCAL_ALBUM.LOCAL_ALBUM_ID)
                .from(LOCAL_ALBUM)
                .where(LOCAL_ALBUM.USER_ID.eq(userId))
                .and(LOCAL_ALBUM.TITLE.eq(title))
                .and(albumArtistId == null
                        ? LOCAL_ALBUM.ALBUM_ARTIST_ID.isNull()
                        : LOCAL_ALBUM.ALBUM_ARTIST_ID.eq(albumArtistId))
                .and(LOCAL_ALBUM.YEAR.eq(year))
                .orderBy(LOCAL_ALBUM.LOCAL_ALBUM_ID.asc())
                .limit(1)
                .fetchOne(LOCAL_ALBUM.LOCAL_ALBUM_ID);
    }

    private static Integer genreId(DSLContext context, int userId, String name) {
        if (name == null) {
            return null;
        }
        context.insertInto(LOCAL_GENRE)
                .set(LOCAL_GENRE.USER_ID, userId)
                .set(LOCAL_GENRE.NAME, name)
                .onConflict(LOCAL_GENRE.USER_ID, LOCAL_GENRE.NAME)
                .doNothing()
                .execute();
        return context.select(LOCAL_GENRE.LOCAL_GENRE_ID)
                .from(LOCAL_GENRE)
                .where(LOCAL_GENRE.USER_ID.eq(userId))
                .and(LOCAL_GENRE.NAME.eq(name))
                .fetchOne(LOCAL_GENRE.LOCAL_GENRE_ID);
    }

    private static Integer folderId(DSLContext context, int userId, String path) {
        context.insertInto(LOCAL_FOLDER)
                .set(LOCAL_FOLDER.USER_ID, userId)
                .set(LOCAL_FOLDER.PATH, path)
                .onConflict(LOCAL_FOLDER.USER_ID, LOCAL_FOLDER.PATH)
                .doNothing()
                .execute();
        return context.select(LOCAL_FOLDER.LOCAL_FOLDER_ID)
                .from(LOCAL_FOLDER)
                .where(LOCAL_FOLDER.USER_ID.eq(userId))
                .and(LOCAL_FOLDER.PATH.eq(path))
                .fetchOne(LOCAL_FOLDER.LOCAL_FOLDER_ID);
    }

    // ------------------------------------------------------------- mapping

    private static LocalSong song(Record record) {
        return new LocalSong(
                record.get(LOCAL_SONG.URI),
                record.get(LOCAL_SONG.TITLE),
                record.get("artist_name", String.class),
                record.get("album_title", String.class),
                record.get("album_artist_name", String.class),
                record.get("genre_name", String.class),
                number(record.get("album_year", Integer.class)),
                number(record.get(LOCAL_SONG.DURATION_MS)),
                number(record.get(LOCAL_SONG.TRACK_NO)),
                record.get("folder_path", String.class),
                number(record.get(LOCAL_SONG.TAGS_READ_AT)));
    }

    private static <T> Field<T> col(String table, String column, Class<T> type) {
        return DSL.field(name(table, column), type);
    }

    private static int number(Integer value) {
        return value == null ? 0 : value;
    }

    /** The parent path, derived rather than trusted from the page. */
    private static String folderOf(String uri) {
        try {
            Path parent = Path.of(uri).toAbsolutePath().normalize().getParent();
            return parent == null ? "" : parent.toString();
        } catch (RuntimeException badPath) {
            return "";
        }
    }
}

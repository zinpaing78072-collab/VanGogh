package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import org.jooq.Record;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalGame;
import vangogh.storage.model.LocalGameDraft;

import static vangogh.db.Tables.LOCAL_GAME;
import static vangogh.db.Tables.LOCAL_GAME_LAUNCH;

/**
 * The My Games index: one {@code local_game} row per user and game key.
 *
 * <p>The row is metadata plus a reference to an install. {@code folder} and
 * {@code executable} are absolute paths, never copies. The partial unique index
 * on {@code (user_id, folder)} keeps two rows from claiming the same install
 * while unlinked rows (a null folder) stay unaffected.
 *
 * <p>{@code UNIQUE(user_id, game_key)} makes adding the same catalogue game or
 * the same folder idempotent; the existing row and its link are left alone.
 */
public final class LocalGameRepository {

    private final Database database;

    public LocalGameRepository(Database database) {
        this.database = database;
    }

    /** Every row for {@code userId}, newest addition first. */
    public Either<FetchError, List<LocalGame>> list(long userId) {
        return Database.attempt("localGame.list", () -> database.read(context ->
                List.ofAll(context.selectFrom(LOCAL_GAME)
                        .where(LOCAL_GAME.USER_ID.eq((int) userId))
                        .orderBy(LOCAL_GAME.ADDED_AT.desc(), LOCAL_GAME.TITLE.asc())
                        .fetch(LocalGameRepository::game))));
    }

    public Either<FetchError, Option<LocalGame>> find(long userId, String key) {
        return Database.attempt("localGame.find", () -> database.read(context ->
                Option.of(context.selectFrom(LOCAL_GAME)
                                .where(LOCAL_GAME.USER_ID.eq((int) userId))
                                .and(LOCAL_GAME.GAME_KEY.eq(key))
                                .fetchOne())
                        .map(LocalGameRepository::game)));
    }

    /** The row already linked to {@code folder}, if one exists. */
    public Either<FetchError, Option<LocalGame>> byFolder(long userId, String folder) {
        return Database.attempt("localGame.byFolder", () -> database.read(context ->
                Option.of(context.selectFrom(LOCAL_GAME)
                                .where(LOCAL_GAME.USER_ID.eq((int) userId))
                                .and(LOCAL_GAME.FOLDER.eq(folder))
                                .fetchOne())
                        .map(LocalGameRepository::game)));
    }

    /**
     * Inserts the draft unless this user already has its key. A folder import
     * arrives already linked, so {@code folder}/{@code executable} are written
     * in the same insert; a catalogue add passes nulls and links later.
     */
    public Either<FetchError, Integer> add(long userId, LocalGameDraft draft,
                                           String folder, String executable, long now) {
        return Database.attempt("localGame.add", () -> database.write(context ->
                context.insertInto(LOCAL_GAME)
                        .set(LOCAL_GAME.USER_ID, (int) userId)
                        .set(LOCAL_GAME.GAME_KEY, draft.key())
                        .set(LOCAL_GAME.TITLE, draft.title())
                        .set(LOCAL_GAME.YEAR, draft.year())
                        .set(LOCAL_GAME.GENRE, draft.genre())
                        .set(LOCAL_GAME.COVER_URL, draft.coverUrl())
                        .set(LOCAL_GAME.FOLDER, folder)
                        .set(LOCAL_GAME.EXECUTABLE, executable)
                        .set(LOCAL_GAME.ADDED_AT, (int) now)
                        .onConflict(LOCAL_GAME.USER_ID, LOCAL_GAME.GAME_KEY)
                        .doNothing()
                        .execute()));
    }

    /** Points one row at an install folder and the game file found inside it. */
    public Either<FetchError, Integer> link(long userId, String key,
                                            String folder, String executable) {
        return Database.attempt("localGame.link", () -> database.write(context ->
                context.update(LOCAL_GAME)
                        .set(LOCAL_GAME.FOLDER, folder)
                        .set(LOCAL_GAME.EXECUTABLE, executable)
                        .where(LOCAL_GAME.USER_ID.eq((int) userId))
                        .and(LOCAL_GAME.GAME_KEY.eq(key))
                        .execute()));
    }

    /** Makes one recorded file the one Play starts. */
    public Either<FetchError, Integer> setExecutable(long userId, String key, String executable) {
        return Database.attempt("localGame.setExecutable", () -> database.write(context ->
                context.update(LOCAL_GAME)
                        .set(LOCAL_GAME.EXECUTABLE, executable)
                        .where(LOCAL_GAME.USER_ID.eq((int) userId))
                        .and(LOCAL_GAME.GAME_KEY.eq(key))
                        .execute()));
    }

    /** Extra launch files the user added for {@code key}, oldest first. */
    public Either<FetchError, List<String>> launches(long userId, String key) {
        return Database.attempt("localGame.launches", () -> database.read(context ->
                List.ofAll(context.select(LOCAL_GAME_LAUNCH.PATH)
                        .from(LOCAL_GAME_LAUNCH)
                        .where(LOCAL_GAME_LAUNCH.USER_ID.eq((int) userId))
                        .and(LOCAL_GAME_LAUNCH.GAME_KEY.eq(key))
                        .orderBy(LOCAL_GAME_LAUNCH.ADDED_AT.asc())
                        .fetch(LOCAL_GAME_LAUNCH.PATH))));
    }

    /** Adds one launch file to a row; adding the same path twice is a no-op. */
    public Either<FetchError, Integer> addLaunch(long userId, String key, String path, long now) {
        return Database.attempt("localGame.addLaunch", () -> database.write(context ->
                context.insertInto(LOCAL_GAME_LAUNCH)
                        .set(LOCAL_GAME_LAUNCH.USER_ID, (int) userId)
                        .set(LOCAL_GAME_LAUNCH.GAME_KEY, key)
                        .set(LOCAL_GAME_LAUNCH.PATH, path)
                        .set(LOCAL_GAME_LAUNCH.ADDED_AT, (int) now)
                        .onConflict(LOCAL_GAME_LAUNCH.USER_ID, LOCAL_GAME_LAUNCH.GAME_KEY,
                                LOCAL_GAME_LAUNCH.PATH)
                        .doNothing()
                        .execute()));
    }

    /** Records one successful launch; the page shows the newest first. */
    public Either<FetchError, Integer> touchPlayed(long userId, String key, long now) {
        return Database.attempt("localGame.touchPlayed", () -> database.write(context ->
                context.update(LOCAL_GAME)
                        .set(LOCAL_GAME.LAST_PLAYED_AT, (int) now)
                        .where(LOCAL_GAME.USER_ID.eq((int) userId))
                        .and(LOCAL_GAME.GAME_KEY.eq(key))
                        .execute()));
    }

    /**
     * Adds elapsed seconds to one row's total. Called in small increments while
     * a game runs, so an abrupt close loses at most the last interval.
     */
    public Either<FetchError, Integer> addPlaytime(long userId, String key, long seconds) {
        if (seconds <= 0) {
            return Either.right(0);
        }
        return Database.attempt("localGame.addPlaytime", () -> database.write(context ->
                context.update(LOCAL_GAME)
                        .set(LOCAL_GAME.PLAYTIME_SECONDS,
                                LOCAL_GAME.PLAYTIME_SECONDS.plus((int) seconds))
                        .where(LOCAL_GAME.USER_ID.eq((int) userId))
                        .and(LOCAL_GAME.GAME_KEY.eq(key))
                        .execute()));
    }

    /** Drops the row; the game files on disk are untouched. */
    public Either<FetchError, Integer> remove(long userId, String key) {
        return Database.attempt("localGame.remove", () -> database.write(context ->
                context.deleteFrom(LOCAL_GAME)
                        .where(LOCAL_GAME.USER_ID.eq((int) userId))
                        .and(LOCAL_GAME.GAME_KEY.eq(key))
                        .execute()));
    }

    public Either<FetchError, Integer> clear(long userId) {
        return Database.attempt("localGame.clear", () -> database.write(context ->
                context.deleteFrom(LOCAL_GAME)
                        .where(LOCAL_GAME.USER_ID.eq((int) userId))
                        .execute()));
    }

    private static LocalGame game(Record record) {
        return new LocalGame(
                record.get(LOCAL_GAME.GAME_KEY),
                record.get(LOCAL_GAME.TITLE),
                number(record.get(LOCAL_GAME.YEAR)),
                text(record.get(LOCAL_GAME.GENRE)),
                text(record.get(LOCAL_GAME.COVER_URL)),
                record.get(LOCAL_GAME.FOLDER),
                record.get(LOCAL_GAME.EXECUTABLE),
                number(record.get(LOCAL_GAME.ADDED_AT)),
                number(record.get(LOCAL_GAME.LAST_PLAYED_AT)),
                number(record.get(LOCAL_GAME.PLAYTIME_SECONDS)));
    }

    private static int number(Integer value) {
        return value == null ? 0 : value;
    }

    private static String text(String value) {
        return value == null ? "" : value;
    }
}

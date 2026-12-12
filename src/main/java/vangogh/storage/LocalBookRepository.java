package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import org.jooq.Record;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalBook;
import vangogh.storage.model.LocalBookDraft;

import static vangogh.db.Tables.LOCAL_BOOK;

/**
 * The My Books index: one {@code local_book} row per user and book key.
 *
 * <p>The row is metadata plus a reference to a PDF. {@code folder} and
 * {@code file} are absolute paths, never copies. The partial unique index on
 * {@code (user_id, file)} keeps two rows from claiming the same PDF while
 * unlinked rows (a null file) stay unaffected; a folder can be referenced by
 * several rows because a folder import and a single-file import may meet in the
 * same directory.
 *
 * <p>{@code UNIQUE(user_id, book_key)} makes adding the same catalogue book,
 * file or folder idempotent; the existing row and its link are left alone.
 */
public final class LocalBookRepository {

    private final Database database;

    public LocalBookRepository(Database database) {
        this.database = database;
    }

    /** Every row for {@code userId}, newest addition first. */
    public Either<FetchError, List<LocalBook>> list(long userId) {
        return Database.attempt("localBook.list", () -> database.read(context ->
                List.ofAll(context.selectFrom(LOCAL_BOOK)
                        .where(LOCAL_BOOK.USER_ID.eq((int) userId))
                        .orderBy(LOCAL_BOOK.ADDED_AT.desc(), LOCAL_BOOK.TITLE.asc())
                        .fetch(LocalBookRepository::book))));
    }

    public Either<FetchError, Option<LocalBook>> find(long userId, String key) {
        return Database.attempt("localBook.find", () -> database.read(context ->
                Option.of(context.selectFrom(LOCAL_BOOK)
                                .where(LOCAL_BOOK.USER_ID.eq((int) userId))
                                .and(LOCAL_BOOK.BOOK_KEY.eq(key))
                                .fetchOne())
                        .map(LocalBookRepository::book)));
    }

    /** The row already reading {@code file}, if one exists. */
    public Either<FetchError, Option<LocalBook>> byFile(long userId, String file) {
        return Database.attempt("localBook.byFile", () -> database.read(context ->
                Option.of(context.selectFrom(LOCAL_BOOK)
                                .where(LOCAL_BOOK.USER_ID.eq((int) userId))
                                .and(LOCAL_BOOK.FILE.eq(file))
                                .fetchOne())
                        .map(LocalBookRepository::book)));
    }

    /**
     * Inserts the draft unless this user already has its key. A file or folder
     * import arrives already linked, so {@code folder}/{@code file} are written
     * in the same insert; a catalogue add passes nulls and links later.
     */
    public Either<FetchError, Integer> add(long userId, LocalBookDraft draft,
                                           String folder, String file, long now) {
        return Database.attempt("localBook.add", () -> database.write(context ->
                context.insertInto(LOCAL_BOOK)
                        .set(LOCAL_BOOK.USER_ID, (int) userId)
                        .set(LOCAL_BOOK.BOOK_KEY, draft.key())
                        .set(LOCAL_BOOK.TITLE, draft.title())
                        .set(LOCAL_BOOK.AUTHOR, draft.author())
                        .set(LOCAL_BOOK.YEAR, draft.year())
                        .set(LOCAL_BOOK.COVER_URL, draft.coverUrl())
                        .set(LOCAL_BOOK.FOLDER, folder)
                        .set(LOCAL_BOOK.FILE, file)
                        .set(LOCAL_BOOK.ADDED_AT, (int) now)
                        .onConflict(LOCAL_BOOK.USER_ID, LOCAL_BOOK.BOOK_KEY)
                        .doNothing()
                        .execute()));
    }

    /** Points one row at a folder and the PDF selected inside it. */
    public Either<FetchError, Integer> link(long userId, String key,
                                            String folder, String file) {
        return Database.attempt("localBook.link", () -> database.write(context ->
                context.update(LOCAL_BOOK)
                        .set(LOCAL_BOOK.FOLDER, folder)
                        .set(LOCAL_BOOK.FILE, file)
                        .where(LOCAL_BOOK.USER_ID.eq((int) userId))
                        .and(LOCAL_BOOK.BOOK_KEY.eq(key))
                        .execute()));
    }

    /** Makes one PDF the one the reader opens. */
    public Either<FetchError, Integer> setFile(long userId, String key, String file) {
        return Database.attempt("localBook.setFile", () -> database.write(context ->
                context.update(LOCAL_BOOK)
                        .set(LOCAL_BOOK.FILE, file)
                        .where(LOCAL_BOOK.USER_ID.eq((int) userId))
                        .and(LOCAL_BOOK.BOOK_KEY.eq(key))
                        .execute()));
    }

    /** Records the page the reader last showed; progress is derived here. */
    public Either<FetchError, Integer> saveProgress(long userId, String key,
                                                    int page, int pageCount, long now) {
        int safePages = Math.max(0, pageCount);
        int safePage = Math.max(1, Math.min(page, Math.max(1, safePages)));
        double progress = safePages > 0 ? (double) safePage / safePages : 0.0;
        return Database.attempt("localBook.saveProgress", () -> database.write(context ->
                context.update(LOCAL_BOOK)
                        .set(LOCAL_BOOK.LAST_READ_AT, (int) now)
                        .set(LOCAL_BOOK.LAST_PAGE, safePages > 0 ? safePage : 0)
                        .set(LOCAL_BOOK.PAGE_COUNT, safePages)
                        .set(LOCAL_BOOK.PROGRESS, (float) progress)
                        .where(LOCAL_BOOK.USER_ID.eq((int) userId))
                        .and(LOCAL_BOOK.BOOK_KEY.eq(key))
                        .execute()));
    }

    /** Drops the row; the PDF on disk is untouched. */
    public Either<FetchError, Integer> remove(long userId, String key) {
        return Database.attempt("localBook.remove", () -> database.write(context ->
                context.deleteFrom(LOCAL_BOOK)
                        .where(LOCAL_BOOK.USER_ID.eq((int) userId))
                        .and(LOCAL_BOOK.BOOK_KEY.eq(key))
                        .execute()));
    }

    public Either<FetchError, Integer> clear(long userId) {
        return Database.attempt("localBook.clear", () -> database.write(context ->
                context.deleteFrom(LOCAL_BOOK)
                        .where(LOCAL_BOOK.USER_ID.eq((int) userId))
                        .execute()));
    }

    private static LocalBook book(Record record) {
        return new LocalBook(
                record.get(LOCAL_BOOK.BOOK_KEY),
                record.get(LOCAL_BOOK.TITLE),
                text(record.get(LOCAL_BOOK.AUTHOR)),
                number(record.get(LOCAL_BOOK.YEAR)),
                text(record.get(LOCAL_BOOK.COVER_URL)),
                record.get(LOCAL_BOOK.FOLDER),
                record.get(LOCAL_BOOK.FILE),
                number(record.get(LOCAL_BOOK.ADDED_AT)),
                number(record.get(LOCAL_BOOK.LAST_READ_AT)),
                number(record.get(LOCAL_BOOK.LAST_PAGE)),
                number(record.get(LOCAL_BOOK.PAGE_COUNT)),
                decimal(record.get(LOCAL_BOOK.PROGRESS)));
    }

    private static int number(Integer value) {
        return value == null ? 0 : value;
    }

    private static double decimal(Number value) {
        return value == null ? 0.0 : value.doubleValue();
    }

    private static String text(String value) {
        return value == null ? "" : value;
    }
}

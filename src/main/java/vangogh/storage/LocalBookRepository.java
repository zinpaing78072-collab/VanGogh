package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import org.jooq.Condition;
import org.jooq.DSLContext;
import org.jooq.Field;
import org.jooq.Record;
import org.jooq.Table;
import org.jooq.impl.DSL;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalBook;
import vangogh.storage.model.LocalBookDraft;

import static org.jooq.impl.DSL.name;
import static org.jooq.impl.DSL.table;
import static vangogh.db.Tables.LOCAL_AUTHOR;
import static vangogh.db.Tables.LOCAL_BOOK;
import static vangogh.db.Tables.LOCAL_FOLDER;

/**
 * The My Books index: one {@code local_book} row per user and book key.
 *
 * <p>The row is metadata plus a reference to a PDF. {@code folder_id} and
 * {@code file} are absolute paths, never copies. The partial unique index on
 * {@code (user_id, file)} keeps two rows from claiming the same PDF while
 * unlinked rows (a null file) stay unaffected; a folder can be referenced by
 * several rows because a folder import and a single-file import may meet in the
 * same directory.
 *
 * <p>Repeated author names live once per user in {@code local_author}, and
 * repeated folder paths share {@code local_folder} with My Music.
 * {@code local_book} references both by foreign key; an empty author is no
 * lookup row, and reads keep the empty-string author and null folder shape.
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
                select(context, LOCAL_BOOK.USER_ID.eq((int) userId), true)));
    }

    public Either<FetchError, Option<LocalBook>> find(long userId, String key) {
        return Database.attempt("localBook.find", () -> database.read(context ->
                select(context,
                        LOCAL_BOOK.USER_ID.eq((int) userId)
                                .and(LOCAL_BOOK.BOOK_KEY.eq(key)),
                        false)
                        .headOption()));
    }

    /** The row already reading {@code file}, if one exists. */
    public Either<FetchError, Option<LocalBook>> byFile(long userId, String file) {
        return Database.attempt("localBook.byFile", () -> database.read(context ->
                select(context,
                        LOCAL_BOOK.USER_ID.eq((int) userId)
                                .and(LOCAL_BOOK.FILE.eq(file)),
                        false)
                        .headOption()));
    }

    /**
     * Inserts the draft unless this user already has its key. A file or folder
     * import arrives already linked, so {@code folder}/{@code file} are written
     * in the same insert; a catalogue add passes nulls and links later.
     */
    public Either<FetchError, Integer> add(long userId, LocalBookDraft draft,
                                           String folder, String file, long now) {
        return Database.attempt("localBook.add", () -> database.write(context -> {
            int owner = (int) userId;
            Integer authorId = authorId(context, owner, draft.author());
            Integer folderId = folderId(context, owner, folder);
            return context.insertInto(LOCAL_BOOK)
                    .set(LOCAL_BOOK.USER_ID, owner)
                    .set(LOCAL_BOOK.BOOK_KEY, draft.key())
                    .set(LOCAL_BOOK.TITLE, draft.title())
                    .set(LOCAL_BOOK.AUTHOR_ID, authorId)
                    .set(LOCAL_BOOK.YEAR, draft.year())
                    .set(LOCAL_BOOK.COVER_URL, draft.coverUrl())
                    .set(LOCAL_BOOK.FOLDER_ID, folderId)
                    .set(LOCAL_BOOK.FILE, file)
                    .set(LOCAL_BOOK.ADDED_AT, (int) now)
                    .onConflict(LOCAL_BOOK.USER_ID, LOCAL_BOOK.BOOK_KEY)
                    .doNothing()
                    .execute();
        }));
    }

    /** Points one row at a folder and the PDF selected inside it. */
    public Either<FetchError, Integer> link(long userId, String key,
                                            String folder, String file) {
        return Database.attempt("localBook.link", () -> database.write(context -> {
            int owner = (int) userId;
            Integer folderId = folderId(context, owner, folder);
            return context.update(LOCAL_BOOK)
                    .set(LOCAL_BOOK.FOLDER_ID, folderId)
                    .set(LOCAL_BOOK.FILE, file)
                    .where(LOCAL_BOOK.USER_ID.eq(owner))
                    .and(LOCAL_BOOK.BOOK_KEY.eq(key))
                    .execute();
        }));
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

    // ------------------------------------------------------------- lookups

    private static Integer authorId(DSLContext context, int userId, String name) {
        if (name == null || name.isEmpty()) {
            return null;
        }
        context.insertInto(LOCAL_AUTHOR)
                .set(LOCAL_AUTHOR.USER_ID, userId)
                .set(LOCAL_AUTHOR.NAME, name)
                .onConflict(LOCAL_AUTHOR.USER_ID, LOCAL_AUTHOR.NAME)
                .doNothing()
                .execute();
        return context.select(LOCAL_AUTHOR.LOCAL_AUTHOR_ID)
                .from(LOCAL_AUTHOR)
                .where(LOCAL_AUTHOR.USER_ID.eq(userId))
                .and(LOCAL_AUTHOR.NAME.eq(name))
                .fetchOne(LOCAL_AUTHOR.LOCAL_AUTHOR_ID);
    }

    private static Integer folderId(DSLContext context, int userId, String path) {
        if (path == null) {
            return null;
        }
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

    private static List<LocalBook> select(DSLContext context, Condition condition,
                                          boolean newestFirst) {
        Table<Record> author = table(name("local_author")).as("author");
        Table<Record> folder = table(name("local_folder")).as("folder");
        var query = context.select(
                        LOCAL_BOOK.BOOK_KEY,
                        LOCAL_BOOK.TITLE,
                        col("author", "name", String.class).as("author_name"),
                        LOCAL_BOOK.YEAR,
                        LOCAL_BOOK.COVER_URL,
                        col("folder", "path", String.class).as("folder_path"),
                        LOCAL_BOOK.FILE,
                        LOCAL_BOOK.ADDED_AT,
                        LOCAL_BOOK.LAST_READ_AT,
                        LOCAL_BOOK.LAST_PAGE,
                        LOCAL_BOOK.PAGE_COUNT,
                        LOCAL_BOOK.PROGRESS)
                .from(LOCAL_BOOK)
                .leftJoin(author)
                .on(col("author", "local_author_id", Integer.class).eq(LOCAL_BOOK.AUTHOR_ID))
                .leftJoin(folder)
                .on(col("folder", "local_folder_id", Integer.class).eq(LOCAL_BOOK.FOLDER_ID))
                .where(condition);
        if (newestFirst) {
            return List.ofAll(query
                    .orderBy(LOCAL_BOOK.ADDED_AT.desc(), LOCAL_BOOK.TITLE.asc())
                    .fetch(LocalBookRepository::book));
        }
        return List.ofAll(query.fetch(LocalBookRepository::book));
    }

    private static LocalBook book(Record record) {
        return new LocalBook(
                record.get(LOCAL_BOOK.BOOK_KEY),
                record.get(LOCAL_BOOK.TITLE),
                text(record.get("author_name", String.class)),
                number(record.get(LOCAL_BOOK.YEAR)),
                text(record.get(LOCAL_BOOK.COVER_URL)),
                record.get("folder_path", String.class),
                record.get(LOCAL_BOOK.FILE),
                number(record.get(LOCAL_BOOK.ADDED_AT)),
                number(record.get(LOCAL_BOOK.LAST_READ_AT)),
                number(record.get(LOCAL_BOOK.LAST_PAGE)),
                number(record.get(LOCAL_BOOK.PAGE_COUNT)),
                decimal(record.get(LOCAL_BOOK.PROGRESS)));
    }

    private static <T> Field<T> col(String table, String column, Class<T> type) {
        return DSL.field(name(table, column), type);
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

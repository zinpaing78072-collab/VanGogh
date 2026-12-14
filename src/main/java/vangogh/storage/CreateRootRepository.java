package vangogh.storage;

import io.vavr.control.Either;
import io.vavr.control.Option;
import vangogh.error.FetchError;

import java.nio.file.Path;
import java.time.Instant;

import static vangogh.db.Tables.CREATE_ROOT;

/**
 * The folder concept files live in: {@code create_root} holds one row for the
 * local user.
 *
 * <p>A missing row is the default, the {@code VanGogh} folder under Documents,
 * so the default never needs a row of its own and "use the default" is a
 * delete. This table is the whole feature's database footprint: concept files
 * stay plain Markdown on disk and no project is ever recorded here.
 */
public final class CreateRootRepository {

    private final Database database;

    public CreateRootRepository(Database database) {
        this.database = database;
    }

    /** The chosen folder, or empty when nothing has been chosen. */
    public Either<FetchError, Option<Path>> root() {
        return Database.attempt("createRoot.find", () -> database.read(context ->
                Option.of(context.select(CREATE_ROOT.ROOT)
                                .from(CREATE_ROOT)
                                .where(CREATE_ROOT.USER_ID.eq((int) Database.LOCAL_USER_ID))
                                .fetchOne(CREATE_ROOT.ROOT))
                        .map(Path::of)));
    }

    /** Stores the chosen folder; picking the same folder twice is idempotent. */
    public Either<FetchError, Path> set(Path root) {
        Path folder = root.toAbsolutePath().normalize();
        return Database.attempt("createRoot.set", () -> database.write(context -> {
            int now = (int) Instant.now().getEpochSecond();
            context.insertInto(CREATE_ROOT)
                    .set(CREATE_ROOT.USER_ID, (int) Database.LOCAL_USER_ID)
                    .set(CREATE_ROOT.ROOT, folder.toString())
                    .set(CREATE_ROOT.UPDATED_AT, now)
                    .onConflict(CREATE_ROOT.USER_ID)
                    .doUpdate()
                    .set(CREATE_ROOT.ROOT, folder.toString())
                    .set(CREATE_ROOT.UPDATED_AT, now)
                    .execute();
            return folder;
        }));
    }

    /** Forgets the choice, so the default applies again. */
    public Either<FetchError, Integer> clear() {
        return Database.attempt("createRoot.clear", () -> database.write(context ->
                context.deleteFrom(CREATE_ROOT)
                        .where(CREATE_ROOT.USER_ID.eq((int) Database.LOCAL_USER_ID))
                        .execute()));
    }
}

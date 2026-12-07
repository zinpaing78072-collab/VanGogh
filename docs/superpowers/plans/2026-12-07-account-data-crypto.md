# Account slice 1: data + crypto

**Date:** 2026-12-07
**Branch:** `feat/account-data-crypto` (worktree `van-gogh-account`; `main` is protected)
**Spec:** `docs/superpowers/specs/2026-11-29-account-auth-design.md` — PR 1 only
**Authority:** the spec. Where this plan and the spec disagree, the spec wins and
the disagreement is a ruling recorded in the ledger.

## Why

The spec's PR 1 makes the database the account store without any UI, mail, or
network: Flyway owns the schema, the password primitives exist with tests, and
the two new tables have repositories. Its proof is `mvn test`.

Slices 2-4 (mail + signup, login + session, reset) each need a real inbox and a
running app, so they get their own branches and plans after this one merges.

## Global Constraints

- Java 25, Maven, SQLite via `org.xerial:sqlite-jdbc`, jOOQ OSS codegen from a
  real SQLite file. No Spring.
- **`mvn test` stays Node-free and network-free.**
- **No UI, no mail, no network in this slice.** No `frontend/` change, no
  `preview/` change, no controller, no `@KremaCommand`.
- Flyway is the **single source of truth** for the schema.
  `src/main/resources/db/schema.sql` is deleted, as are `Database.SCHEMA_VERSION`,
  `Database.applySchema()`, `executeScript()` and `readSchema()`.
- **`V1__baseline.sql` is today's `schema.sql` verbatim** (comments included).
  It is frozen once merged: later schema changes are new `V<n>` files.
- **`V2__account.sql` column order is binding**: `email` then `password_hash`,
  in that order. A fresh database (V1+V2) and a legacy database
  (baseline + V2) must have identical `PRAGMA table_info` for every table,
  **including column order**.
- No `CHECK ((email IS NULL) = (password_hash IS NULL))` and no table rebuild of
  `"user"`.
- **No `repos/` subtree** for Flyway or password4j.
- Error vocabulary is `Either<FetchError, T>`; `Option` over `Optional`;
  `Try` for fallible parsing. Records stay plain data carriers.
- Password policy (NIST SP 800-63B, nothing else): min **8**, max **128**, no
  composition rules, no forced rotation, paste allowed, rejected if in the
  bundled top-10k list. Hashing is **Argon2id via password4j** with OWASP
  defaults: m=19456 KiB, t=2, p=1, 32-byte output, 16-byte random salt. The
  stored string carries its own parameters.
- OTP rules that the repositories must make possible: 6 digits, TTL 10 min,
  5 attempts, single use, new code invalidates old, 60 s resend, 5 sends/hour
  per user.
- `FetchError.Auth` has exactly this closed reason set:
  `INVALID_CREDENTIALS, CODE_INVALID, TOO_MANY_ATTEMPTS, EMAIL_NOT_CONFIGURED,
  EMAIL_TAKEN, WEAK_PASSWORD, NOT_LOGGED_IN`. A syntactically invalid email is
  `BadInput`, never `Auth`.
- Commit messages: short, imperative, lowercase first word.
- Never the old behavior: refuse-a-newer-database, or back-up-and-rebuild.

## Rulings made before Task 1

1. **Flyway version pair: `org.flywaydb:flyway-core:10.22.0` alone.**
   `flyway-database-sqlite` does not exist on Maven Central (verified: 404).
   SQLite support is inside `flyway-core` up to 11.x
   (`org/flywaydb/core/internal/database/sqlite/SQLiteDatabase.class`); in 12+
   it moved to `flyway-database-nc-sqlite` + `flyway-nc-core`. 10.22.0 keeps the
   spec's "two libraries, three artifacts" shape down to two artifacts.
   Cost if wrong: bump to the 12+/13 pair, isolated to `pom.xml`.
2. **The seeded `id=1, name='local'` row is inserted by `Database.open()`
   after migration**, not by a migration. V1 must stay verbatim, and
   `UserRepository.local()` (used by `LibraryService` and `LocalMusicService`)
   must keep working before any signup exists.
   Cost if wrong: move one idempotent INSERT into V1.
3. **`WEAK_PASSWORD` carries its discriminator in `Auth.op`.**
   The reason set is closed, but the spec wants two messages ("choose a longer
   password" / "that password is too common"). `op` is `"password.tooShort"` or
   `"password.tooCommon"`, and `uiMessage` switches on it for that one reason
   only. Cost if wrong: two enum constants instead.
4. **The five "Assumed, pending your confirmation" items are adopted as
   written** (password4j, explicit baseline in `Database.open()`, no login
   throttling, HTTP provider API, no new `repos/` subtree). Slice 1 only
   exercises the first two.
5. **Legacy detection is `PRAGMA user_version >= 1` and no
   `flyway_schema_history`.** Today's shipped databases carry `user_version = 4`,
   not 1, so the predicate must be `>= 1`; baselining at version 1 leaves V2 as
   the only migration to apply.
6. **`flyway-maven-plugin` is declared before `jooq-codegen-maven`** and both
   run in `generate-sources`: Maven executes same-phase plugins in declaration
   order, so the codegen database exists before jOOQ reads it.
   Cost if wrong: move the Flyway execution to `initialize`.

## Tasks

## Task 1: Flyway owns the codegen database

**Files:** `pom.xml`, `src/main/resources/db/migration/V1__baseline.sql` (moved
from `db/schema.sql`), `src/main/resources/db/migration/V2__account.sql`,
deleted `src/main/resources/db/schema.sql`.

1. `git mv src/main/resources/db/schema.sql src/main/resources/db/migration/V1__baseline.sql`.
   Add one header line `-- V1 baseline: the v1 schema as shipped before Flyway.`
   above the existing text. **Change nothing else in the file** — no reordering,
   no added column, no removed index.
2. Add `V2__account.sql` exactly as the spec's "### V2__account.sql" block,
   comment for comment: two `ALTER TABLE "user" ADD COLUMN` lines in the order
   `email`, then `password_hash`; `CREATE UNIQUE INDEX user_email ... WHERE
   email IS NOT NULL`; `CREATE TABLE password_reset`; `CREATE INDEX
   password_reset_user`; `CREATE TABLE session`.
3. `pom.xml`:
   - Properties: `<flyway.version>10.22.0</flyway.version>`.
   - Dependencies: `org.flywaydb:flyway-core:${flyway.version}` and
     `com.password4j:password4j:1.8.4` (both compile scope). No
     `flyway-database-sqlite` artifact.
   - Delete the whole `maven-antrun-plugin` block (the `<sql>` step).
   - Add `flyway-maven-plugin` `${flyway.version}` **declared before**
     `jooq-codegen-maven`, bound to `generate-sources`, goal `migrate`, with
     `<url>jdbc:sqlite:${project.build.directory}/codegen.db</url>`,
     `<locations><location>filesystem:${project.basedir}/src/main/resources/db/migration</location></locations>`,
     `<cleanDisabled>true</cleanDisabled>`, and `sqlite-jdbc` `${sqlite.version}`
     in the plugin's own `<dependencies>`.
   - Leave `jooq-codegen-maven` untouched (same url, same package, same
     `generate-sources` binding).
4. Do not delete `target/codegen.db` with a plugin: `mvn clean` handles a
   rebuild, and V1 is frozen so an existing file is already correct.

**Tests:** none new in this task; the proof is the build.

**Proof:**
- `mvn -q clean compile` succeeds on a machine with network access.
- `target/codegen.db` contains `flyway_schema_history`, `password_reset`,
  `session`.
- The generated `target/generated-sources/jooq/vangogh/db/tables/User.java`
  declares `EMAIL` and `PASSWORD_HASH`, and the `PasswordReset`/`Session` table
  classes exist.
- Report the exact commands and their tail output.

## Task 2: `Database.open` replays migrations instead of applying a script

**Files:** `src/main/java/vangogh/storage/Database.java`,
`src/test/java/vangogh/storage/DatabaseTest.java`.

Delete `SCHEMA_VERSION`, `bootstrap()`, `applySchema()`, `executeScript()`,
`readSchema()`, `backupOutdated()`, the older-version rebuild branch, and the
newer-version refusal. Keep `open()`, `defaultPath()`, `read`, `write`,
`attempt`, `close`, `LOCAL_USER_ID`.

`open(Path)` becomes:

1. Create parent directories, open the connection.
2. `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`,
   `PRAGMA busy_timeout = 5000` on the long-lived connection.
3. Baseline `Flyway.configure().dataSource("jdbc:sqlite:" + target, null, null)
   .locations("classpath:db/migration").load()` **only** when
   `PRAGMA user_version >= 1` **and** `select count(*) from sqlite_master where
   type='table' and name='flyway_schema_history'` is 0. Then `flyway.baseline()`.
4. `flyway.migrate()`.
5. Re-apply the three pragmas (Flyway may have used its own connection).
6. `INSERT INTO "user" (id, name, created_at) VALUES (1, 'local', <now>)
   ON CONFLICT(id) DO NOTHING` through `dsl` — the seed ruling.
7. `PRAGMA user_version` is read once for the baseline decision and never
   written.

`Database` javadoc: replace the section about `user_version` and the backup
rebuild with what Flyway now owns. Keep the note that SQLite's connection is not
thread-safe and everything goes through `read`/`write`.

`DatabaseTest`:
- Keep `bootstrapCreatesTheSchemaAndSeedsTheLocalUser`,
  `reopeningTheSameFileIsIdempotent`, `foreignKeysAreEnforced`,
  `parallelReadsAndWritesShareTheConnectionSafely`.
- Delete `aNewerSchemaVersionIsRefused` (ruling 5: the check is gone).
- Replace `anOlderSchemaIsBackedUpAndRebuiltWithTheCurrentTables` with
  `aLegacyRowDatabaseIsBaselinedNotReplayed`: create a raw database by
  executing today's V1 SQL (read it from the classpath), set
  `PRAGMA user_version = 4`, insert `('user', 1, 'local', 1)`, then
  `Database.open` and assert the row survived, `password_reset` and `session`
  exist, and no `.bak` file was written.
- Add `aFreshDatabaseRecordsItsMigrations`: `flyway_schema_history` has rows
  with `version` `1` and `2`, both `success = 1`.

**Proof:** `mvn -q test -Dtest=DatabaseTest` (implementer may run the fuller
suite once before committing).

## Task 3: `FetchError.Auth`

**Files:** `src/main/java/vangogh/error/FetchError.java`,
`src/test/java/vangogh/error/FetchErrorTest.java`.

- Add the nested record exactly as the spec's "### Error vocabulary" block:
  `record Auth(String op, Reason reason) implements FetchError` with
  `public enum Reason { INVALID_CREDENTIALS, CODE_INVALID, TOO_MANY_ATTEMPTS,
  EMAIL_NOT_CONFIGURED, EMAIL_TAKEN, WEAK_PASSWORD, NOT_LOGGED_IN }`.
- `uiMessage` gains one arm (the switch is exhaustive, so the compiler enforces
  it):
  - `INVALID_CREDENTIALS` -> `"email or password is incorrect"`
  - `CODE_INVALID` -> `"that code is wrong or has expired"`
  - `TOO_MANY_ATTEMPTS` -> `"too many attempts - request a new code"`
  - `EMAIL_NOT_CONFIGURED` -> `"email is not configured; see docs/account.md"`
  - `EMAIL_TAKEN` -> `"that email already has an account"`
  - `WEAK_PASSWORD` -> `"password.tooCommon".equals(a.op())` ? `"that password
    is too common"` : `"choose a longer password"`
  - `NOT_LOGGED_IN` -> `"you are not signed in"`
- Copy the exact user-facing strings from the spec, including the em dash in
  "too many attempts — request a new code"; the arrows above are only this
  brief's notation.
- No other `FetchError` arm changes. `uiMessage` is the only switch over the
  sealed type; `grep -rn "case Transport" src/` confirms it.
- `EMAIL_UNVERIFIED` does not exist.

Tests in `FetchErrorTest`: one assertion per reason, plus `WEAK_PASSWORD`
with each of the two ops, plus a test that `Auth` is a `FetchError` and carries
its op unchanged.

**Proof:** `mvn -q test -Dtest=FetchErrorTest`.

## Task 4: Argon2id hashing, the NIST policy, and the bundled breach list

**Files:** `src/main/java/vangogh/account/PasswordHasher.java`,
`src/main/java/vangogh/account/PasswordPolicy.java`,
`src/main/java/vangogh/account/BreachList.java`,
`src/main/resources/account/common-passwords.txt`,
`src/test/java/vangogh/account/PasswordHasherTest.java`,
`src/test/java/vangogh/account/PasswordPolicyTest.java`,
`src/test/java/vangogh/account/BreachListTest.java`.

`PasswordHasher` — `public final class`, no static mutable state:
- `public String hash(String password)` — password4j Argon2id at m=19456, t=2,
  p=1, 32-byte output, 16-byte random salt; returns the self-describing encoded
  string.
- `public boolean verify(String password, String stored)` — `false` on a
  malformed stored string, never throws (password4j's `check` throws on bad
  input; catch and return `false`).
- The four parameters live in one place in this file, named constants.

`PasswordPolicy` — `public final class`:
- `public Either<FetchError, String> check(String password)` — right is the
  password unchanged, left is `FetchError.Auth`:
  - null or `length() < 8` → `new Auth("password.tooShort", WEAK_PASSWORD)`
  - `length() > 128` → `new Auth("password.tooShort", WEAK_PASSWORD)`
  - present in the breach list (comparison is case-insensitive) →
    `new Auth("password.tooCommon", WEAK_PASSWORD)`
- No composition rules, no trimming, no rotation state.

`BreachList` — `public final class` with `static BreachList bundled()`:
- Reads `/account/common-passwords.txt` once into an immutable
  `io.vavr.collection.Set<String>` of lowercased entries.
- `public boolean contains(String password)`.
- Missing resource is an `IllegalStateException` at construction with the
  resource name in the message; a test asserts the bundled list loads.

`common-passwords.txt`: fetch
`https://raw.githubusercontent.com/danielmiessler/SecLists/master/Passwords/Common-Credentials/10-million-password-list-top-10000.txt`
once with `curl`, commit the file as-is (10 000 lines, one password per line,
lowercase is not guaranteed — the loader lowercases). Verify `password` and
`12345678` are in it and report the line count. If the download is unavailable,
stop and report BLOCKED rather than inventing a list.

Tests:
- `PasswordHasherTest`: hash/verify roundtrip; wrong password is `false`;
  hashing the same password twice yields different strings but both verify;
  the stored string starts with `$argon2` and contains `m=19456`;
  `verify("x", "not-a-hash")` is `false` with no throw.
- `BreachListTest`: `password` and `12345678` are present; `PASSWORD` is
  present (case-insensitive); a 32-char random-looking string is absent; the
  bundled list has at least 9 000 entries.
- `PasswordPolicyTest`: 7 chars → left with reason `WEAK_PASSWORD` and op
  `password.tooShort`; 8 chars of a non-breach string → right; 129 chars →
  left; `password` → left with op `password.tooCommon`; `P@ssw0rd` (8 chars)
  is accepted if it is not in the list — composition rules are absent.

**Proof:** `mvn -q test -Dtest='Password*Test,BreachListTest'`.

## Task 5: `UserRepository` grows into the account repository

**Files:** `src/main/java/vangogh/storage/model/User.java`,
`src/main/java/vangogh/storage/model/Credentials.java` (new),
`src/main/java/vangogh/storage/UserRepository.java`,
`src/test/java/vangogh/storage/UserRepositoryTest.java` (new).

`User` becomes `record User(long id, String name, String email, long createdAt)`
— `email` is null until the row is claimed. `createdAt` stays seconds.
`Credentials` is `record Credentials(long id, String email, String passwordHash)`.

`UserRepository` keeps `local()`, `find(long)`, `ensureLocal()` (now
selecting the two new columns) and adds:

- `public Either<FetchError, Option<User>> byEmail(String email)` — trims and
  lowercases with `Locale.ROOT`; empty input is `Option.none()` on the right.
  **Amended after review:** the brief first said bare `Option`, which left a
  storage failure with no channel; every other repository method returns
  `Either`, and `find(long)` already returns `Either<FetchError, Option<T>>`.
- `public Either<FetchError, User> signUp(String email, String name, String passwordHash)`
  — one `UPDATE "user" SET email = ?, password_hash = ?, name = ? WHERE id = 1
  AND email IS NULL`. If one row changed, return the claimed user. If no row
  changed: `Either.left(new FetchError.Auth("user.signUp", EMAIL_TAKEN))`
  (single-profile app — a claimed row means there is already an account).
- `public Either<FetchError, Option<Credentials>> credentials(String email)` — by
  normalised email, same channel as `byEmail`.
- `public Either<FetchError, User> setDisplayName(long id, String name)` —
  `UPDATE`; `BadInput("name", "name is blank")` for a blank name.
- `public Either<FetchError, User> setPassword(long id, String passwordHash)` —
  `UPDATE` only; returns the refreshed user, `Storage` if the row vanished.
- `local()` keeps failing with `Storage` when the seeded row is missing.

Normalisation is one private helper used by `byEmail`, `signUp` and
`credentials` — not copied three times.

Tests (`UserRepositoryTest`, `@TempDir` database per test):
- A fresh database's `local()` has `email() == null`.
- `signUp("Person@Example.COM ", ...)` claims `id == 1`, stores the normalised
  address, and leaves existing rows alone (insert a `saved` row for user 1
  first and assert it still belongs to user 1).
- A second `signUp` on a claimed database is `Auth` `EMAIL_TAKEN` and does
  not overwrite the first.
- `byEmail` matches case-insensitively and on surrounding whitespace; an
  unknown address is `Either.right(Option.none())`.
- `credentials` returns the stored hash on the right; unknown email is a right
  `none()`; a closed database is a left `FetchError.Storage` (covers the
  amended signature).
- `setDisplayName` changes the name and `setPassword` changes the hash; a
  blank name is `BadInput`.
- `ensureLocal()` after a claim does not reset the email or the name.

**Proof:** `mvn -q test -Dtest=UserRepositoryTest,DatabaseTest`.

## Task 6: `PasswordResetRepository`

**Files:** `src/main/java/vangogh/storage/model/ResetCode.java` (new),
`src/main/java/vangogh/storage/PasswordResetRepository.java` (new),
`src/test/java/vangogh/storage/PasswordResetRepositoryTest.java` (new).

`ResetCode` is `record ResetCode(long id, long userId, String codeHash,
long createdAt, long expiresAt, int attempts, Long consumedAt)` — `consumedAt`
is null while live.

Repository methods (all through `Database.attempt`/`read`/`write`):
- `public Either<FetchError, Long> issue(long userId, String codeHash, long now, long ttlSeconds)`
  — inside one transaction: `UPDATE password_reset SET consumed_at = now WHERE
  user_id = ? AND consumed_at IS NULL` (supersede, keeps rows for the send
  cap), then insert the new row with `expires_at = now + ttl`, `attempts = 0`.
  Returns the new id.
- `public Either<FetchError, Option<ResetCode>> latestUnconsumed(long userId)`
  — latest by `created_at DESC, id DESC` where `consumed_at IS NULL`
  (amended to the project's signed channel, like `byEmail`).
- `public Either<FetchError, Boolean> consume(long id, long now)`
  — `UPDATE ... SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL`;
  returns whether one row changed (the single-use gate; never a read-then-write).
- `public Either<FetchError, Boolean> recordAttempt(long id)`
  — `UPDATE ... SET attempts = attempts + 1 WHERE id = ? AND consumed_at IS NULL`;
  returns whether one row changed.
- `public Either<FetchError, Integer> sendsInLastHour(long userId, long now)` —
  count of rows with `created_at > now - 3600` (consumed or not).

Tests (`@TempDir` database; a user row must be claimed first — reuse
`UserRepository.signUp` or insert row 1 directly):
- Issue then `latestUnconsumed` returns it with `attempts == 0` and the right
  expiry.
- Issuing a second code marks the first consumed; `latestUnconsumed` returns
  only the new one; `sendsInLastHour` is 2.
- `consume` returns true once, false the second time, and the row keeps its
  first `consumed_at`.
- `recordAttempt` increments to 5; a consumed code accepts no more attempts.
- Rows disappear with their user (`ON DELETE CASCADE`).

**Proof:** `mvn -q test -Dtest=PasswordResetRepositoryTest`.

## Task 7: The migration-proof test, and the suite goes green

**Files:** `src/test/java/vangogh/storage/MigrationTest.java` (new),
`src/test/java/vangogh/storage/StorageSchemaTest.java` (update).

`MigrationTest` builds two databases with raw JDBC and compares them:
1. **Fresh:** `Database.open(temp/fresh.db)`, then read
   `PRAGMA table_info(<t>)` — name, type, notnull, dflt_value, pk — for every
   user table (exclude `sqlite_%` and `flyway_schema_history`).
2. **Legacy:** execute `V1__baseline.sql` from the classpath on a raw
   connection, insert `('user', 1, 'local', 1)`, set `PRAGMA user_version = 4`,
   close, then `Database.open` — baseline + V2.
   `DatabaseTest` already carries a private comment-stripping V1 script runner.
   Extract it into a package-private test helper `MigrationFixtures` in
   `vangogh.storage` and call it from both tests, so the splitter has one home;
   do not leave two copies.
3. Assert the two column lists are **identical, in order, for every table**,
   and that both list `user`, `item`, `saved`, `search`, `search_item`,
   `collection`, `collection_item`, `local_song`, `password_reset`,
   `session`.
4. Assert `user`'s columns end with `email`, then `password_hash`, on both.
5. Assert the legacy seeded row still exists after migration.

`StorageSchemaTest`: rename `theSevenTablesExistWithTheirColumns` to
`everyDomainTableExistsWithItsColumns` and extend the expected list with
`local_song`, `password_reset`, `session`. Leave the other four tests alone.

**Proof:** `mvn test` — the whole suite, from a clean `target`, with no Node
and no network. Report the summary line (`Tests run: …`) and confirm the output
carries no new warnings.

## Task 9: V1 is frozen, and the build says so

**Why this exists:** `MigrationTest` builds its legacy fixture by replaying
today's `V1__baseline.sql`, so an edit to V1 moves both sides of the comparison
together. Adding `email` to V1 would fail loudly (V2's `ALTER` would hit a
duplicate column), but an unrelated edit would pass silently. The spec says V1
is frozen once merged; this task makes that rule executable.

**Files:** `src/test/java/vangogh/storage/MigrationFixtures.java`,
`src/test/java/vangogh/storage/MigrationTest.java`.

- `MigrationFixtures` gains `static byte[] baselineBytes()` (the classpath read)
  and `static String baselineSha256()` (lowercase hex), with the existing
  `executeScript` reading through `baselineBytes()` so one read path remains.
- `MigrationTest` gains `v1BaselineIsFrozen()`: compute
  `baselineSha256()` and assert it equals the pinned literal for the committed
  V1 (compute it from the file at implementation time and paste it). The
  failure message must say: "V1__baseline.sql is frozen — add V3__<name>.sql
  instead of editing V1."
- Do not change the migration files. Do not assert anything about V2's checksum:
  V2 is this slice's change, not frozen history.

**Proof:** `mvn -q test -Dtest=MigrationTest` green, and a manual check that
editing one byte of V1 (then reverting) makes `v1BaselineIsFrozen` fail. Report
the pinned hash and the deliberate-failure output.

## Task 8: The collections doc stops describing deleted mechanisms

**Why this exists:** Task 2 removed the `.bak` rebuild and Task 1 deleted
`db/schema.sql`, but `docs/collections.md` still documents both. A doc that
names a deleted file is a bug report waiting to happen.

**Files:** `docs/collections.md` only.

- Line 35: `(\`db/schema.sql\`)` becomes
  `(\`src/main/resources/db/migration/V1__baseline.sql\`)`.
- Lines 48-52: replace the "The schema version is now **2**. There is no
  migration runner ..." bullet with what is true now, in the same voice and
  length: Flyway owns the schema; the migrations are
  `V1__baseline.sql` and `V2__account.sql`; opening a pre-Flyway file (one
  without `flyway_schema_history`) baselines it at V1 and then migrates, so the
  file is upgraded in place and never rebuilt or renamed.
- The `## Tests` list still says `DatabaseTest` "(older file is backed up and
  rebuilt)". That is the same deleted mechanism; fix the one parenthetical so it
  names what the test does now, in the list's voice and length.
- Leave every other section, table and line untouched. Do not touch
  `docs/features.md`, `README.md`, or `docs/superpowers/`.

**Proof:** `grep -n "schema.sql\|\.bak\|user_version" docs/collections.md`
returns nothing; `git show --stat` shows one file changed. No build required —
say in the report which command you used to confirm no other doc still names
the deleted paths (`grep -rn "schema.sql\|vangogh.db.v" docs/ README.md`).

## Post-review amendments (2026-12-07)

The whole-branch review changed two contracts after the tasks were done. They
live here so the plan stays the truth about what shipped.

1. **Hashes verify with their own parameters.** `PasswordHasher.verify` derives
   the Argon2 function from the stored string instead of using the compiled
   constant, bounded to m 8192-65536, t 1-8, p 1-4, len 32 so a damaged row
   cannot force a huge allocation. `needsRehash` says when a stored hash predates
   the current cost. The issuing cost is unchanged (m=19456, t=2, p=1, len=32).
2. **A `user_version` 1-3 file is refused, not baselined.** Baseline at V1 is for
   a v4 file only; older files throw a message naming the file and telling the
   user to move it aside, and a version above 4 is refused as a newer build.
   This replaces Task 2's `>= 1` rule: baselining a v1-v3 file "at the schema it
   already has" was false, and the result was an app that launched with three
   missing tables and failed every library query.

## Out of scope (slice 2+)

Mail, `OtpCode`, `AccountService`, `SessionRepository`, every command, every
screen, `docs/account.md`, `docs/features.md`. Do not stub them, do not add
empty packages for them, and do not touch `frontend/` or `preview/`.

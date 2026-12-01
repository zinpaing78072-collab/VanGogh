# Accounts: email login, password policy, emailed OTP reset — design

Status: draft for approval
Written: 2026-11-29
Slices: four PRs (data + crypto, mail + signup, login + session, reset)
Related: `2026-11-26-storage-schema-design.md` (schema v1, jOOQ repositories)
Supersedes: nothing. Extends the v1 schema; retires its "auth is a non-goal" clause.

## Intent

Give VanGogh one local account: an email address, a password, and a working
"forgot password" that emails a one-time code. The app stops being "a single
`local` user" and starts being "the person who signed up on this machine".

This is **profiles, not authentication**. The credential lives in
`~/.van-gogh/vangogh.db`, which the person sitting at the keyboard can edit. The
password and the OTP protect against forgetting a password, not against an
attacker. Every doc and PR says so.

## Decisions

Settled in the design interview, 2026-11-27 → 2026-11-29. One line each, because
these are the things a later reader will otherwise "fix".

| # | Decision |
|---|---|
| 1 | **Local profiles.** No server, no remote account, no guest mode. |
| 2 | **Email is the unique login identifier**, stored normalised. |
| 3 | **First signup claims `user.id = 1`**, inheriting existing `saved` / `search` rows. |
| 4 | **Pending signup lives in memory.** The `user` row is written only after the code is redeemed, so a crash or mail failure leaves no half-account. |
| 5 | **Reset codes live in `password_reset`.** Signup has no user row to key on; reset does. |
| 6 | **Session is a one-row `session` table**, not the OS keychain. |
| 7 | **Login asks every launch**; `account.conf` can turn on auto-resume. |
| 8 | **Argon2id via password4j**, not hand-rolled PBKDF2. |
| 9 | **Password policy is NIST SP 800-63B**: min 8, no composition rules, no rotation, paste allowed, bundled breach list. |
| 10 | **OTP**: 6 digits, 10 min, 5 attempts, single-use, new code invalidates old, 60 s resend, 5 sends/hour. |
| 11 | **Email leaves via an HTTP provider API**, `java.net.http`, key in `mail.conf`. |
| 12 | **Flyway owns the schema.** `schema.sql` and the ordered runner are deleted. |
| 13 | **One repository per table.** No `AccountRepository`. |
| 14 | **`FetchError.Auth`** with a closed reason set; syntactic email errors stay `BadInput`. |
| 15 | **Every waiting command is `request*` + `poll*`.** Login included. |
| 16 | **No login throttling.** Documented, not implemented. |
| 17 | **Full-screen gate.** First run shows signup, not login. |
| 18 | **`ProfileView` becomes the account screen.** The fake `"John"` dies. |
| 19 | **Change-password is in.** Email change, delete account, 2FA, multi-profile are out. |
| 20 | **No vendoring in `repos/`** for Flyway or password4j. |

## Goals

- Sign up with email + password + display name, confirm a 6-digit code, and be
  logged in.
- Log in on every launch; optionally resume the stored session.
- Reset a forgotten password with a code delivered to the real inbox.
- Change a password while logged in.
- The existing My Lists / My Searches data survives the upgrade and belongs to
  the first account.
- `mvn test` stays Node-free and network-free; the preview harness proves the
  screens.

## Non-goals

- Remote accounts, sync, or anything that needs a server.
- Guest mode, multiple simultaneous profiles, or profile switching.
- Changing an email address, deleting an account, 2FA, password history,
  IP-based limiting, recovery without email.
- Remember-me per device (there is one device).

## Anti-goals

- Hand-rolled password hashing or hand-rolled migration ordering.
- A native-code dependency in the auth path. The database is already the trust
  boundary; the keychain moves the bar, it does not close the hole.
- An `email_verified_at` column: decision 4 makes an unverified row impossible.
- A two-column `CHECK` on `"user"` that would force a table rebuild.
- Exposing `secureStorage:*` to the page as any part of the session path.

## Constraints

- Java 25, Maven, SQLite via `org.xerial:sqlite-jdbc`, jOOQ OSS codegen from a
  real SQLite file.
- `engine.eval` is dropped off the UI thread, so no page-facing command blocks on
  network I/O or a slow hash.
- Settings stay in files (`llm.conf`, `theme.conf`, `poster-proxy.conf`); the
  database holds content and library state.
- 8 GB Intel Mac: no heavyweight frameworks, no Spring.

## Approaches considered

- **Remote accounts (Firebase / Supabase Auth).** Rejected: it is the right
  answer for a product and the wrong one for a course. It reverses decision 1,
  needs network at launch, and turns the interesting work into SDK calls.
- **Spring Security.** Rejected: a servlet filter chain with nowhere to plug in.
  This app is Krema + a committed static page + `@KremaCommand` IPC.
- **One `account` table beside `user`.** Rejected: a second repository and a join
  on the hot path, to model a state decision 4 makes impossible.
- **Pending signup as a `pending_signup` table.** Rejected: decision 4's whole
  point is that nothing is written until the code is redeemed.
- **Session in the OS keychain via Krema `SecureStorage`.** Rejected on
  reflection: it swaps `sqlite3` for `security add-generic-password` rather than
  closing a hole; `SecureStorage` turns every exception into `false`, so on
  Linux without libsecret auto-resume fails silently; an item survives
  `DELETE FROM user`, where a row with `ON DELETE CASCADE` cannot; and it is the
  one piece `mvn test` cannot cover. A table plus `ON DELETE CASCADE` is smaller:
  one `SessionRepository` instead of an interface and two implementations.
- **Hand-rolled PBKDF2 and a hand-rolled migration runner.** Rejected: these were
  the two most error-prone parts of the original plan, and both have small,
  boring libraries.

## Schema

Flyway is the single source of truth. `src/main/resources/db/migration/`:

- `V1__baseline.sql` — the current v1 schema, verbatim from today's
  `schema.sql`. It exists so a brand-new database can be built by replaying
  history.
- `V2__account.sql` — the account change.

`src/main/resources/db/schema.sql` is deleted. So are `Database.SCHEMA_VERSION`,
`Database.applySchema()`, `executeScript()` and `readSchema()`.

### V2__account.sql

```sql
-- Column order matters: ALTER TABLE ADD COLUMN appends, and a fresh database
-- built from V1+V2 must match a legacy database migrated from v1 exactly.
-- Do not reorder these two lines, and do not add columns to "user" in V1.
ALTER TABLE "user" ADD COLUMN email TEXT;
ALTER TABLE "user" ADD COLUMN password_hash TEXT;

-- NULL is the seeded, unclaimed row; the partial index documents that and
-- keeps the uniqueness honest.
CREATE UNIQUE INDEX user_email ON "user"(email) WHERE email IS NOT NULL;

CREATE TABLE password_reset (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  code_hash   TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at INTEGER
);

CREATE INDEX password_reset_user ON password_reset (user_id, created_at DESC);

-- "Logged in". Exactly one row while a session exists; Logout and a password
-- change both DELETE it, so an old resume cannot outlive the credential.
CREATE TABLE session (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  user_id    INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
```

There is deliberately **no** `CHECK ((email IS NULL) = (password_hash IS NULL))`.
SQLite cannot add a table-level CHECK without rebuilding `"user"`, which `saved`
and `search` reference with `ON DELETE CASCADE`. That rebuild is the riskiest
DDL in the slice, and it would guard a state no code path can produce.

## Build integration

The build stops applying a script by hand and starts replaying migrations:

1. `flyway-maven-plugin` at `generate-sources` runs the migrations into
   `target/codegen.db` (`jdbc:sqlite:target/codegen.db`,
   `locations=filesystem:src/main/resources/db/migration`), with
   `org.xerial:sqlite-jdbc` on the plugin classpath.
2. `jooq-codegen-maven` reads `target/codegen.db` exactly as it does today.
   Nothing about codegen changes except which step created the file.
3. The antrun `<sql>` step is deleted.

Dependencies added — **two libraries, three artifacts**:

```xml
org.flywaydb:flyway-core
org.flywaydb:flyway-database-sqlite   <!-- same version as flyway-core -->
com.password4j:password4j
```

None of them touch Node. Flyway adds a few hundred milliseconds to the *first*
open after an upgrade, not to normal launches.

**No `repos/` subtree.** The rule: vendor what you must read to trust (Vavr's
`takeUntil`, Krema's IPC), not everything you import. Flyway and password4j are
called through four stable methods.

## Runtime

`Database.open(Path)` becomes:

1. Open the connection, set `PRAGMA foreign_keys = ON`, `journal_mode = WAL`,
   `busy_timeout = 5000`.
2. Decide the baseline: if `PRAGMA user_version >= 1` **and** no
   `flyway_schema_history` table exists, this is a pre-Flyway database.
   Call `flyway.baseline()` (default baseline version 1) so `V1__baseline.sql`
   is not replayed over tables that already exist.
3. `flyway.migrate()`.
4. `PRAGMA user_version` is read here and **never written again**. Flyway's
   history table is the only version. The "refuse a newer database" check goes
   away; `validateOnMigrate` already fails when the app is older than the file.

Flyway may use its own short-lived connection; the long-lived one is opened after
migration and re-applies the pragmas. Pass `busy_timeout` through
`SQLiteConfig` if the migration connection needs it.

## Package layout

```
vangogh.account
  PasswordHasher         wraps password4j; hash/verify, parameter-carrying strings
  PasswordPolicy         min 8, max 128, breach-list check
  BreachList             reads the bundled top-10k resource
  OtpCode                generate 6 digits, hash, verify, expiry, attempts
  EmailSender            interface: Either<FetchError, Unit> send(String to, String subject, String body)
  HttpEmailSender        provider API over java.net.http
  AccountService         the flows; holds AtomicReference<PendingSignup>
  AccountSettings        account.conf, mirroring LlmConfig / ThemeConfig
  AccountView            the page-facing user shape
  AccountReply           the reply every command returns

vangogh.storage
  UserRepository         grows: signUp, byEmail, credentials, setDisplayName, setPassword
  PasswordResetRepository issue, redeem, attempts
  SessionRepository      read, write, clear — one row, id = 1
```

Krema's `SecureStorage` is not used. It is a real API (macOS Keychain, Windows
Credential Manager, libsecret) and the right home for a credential in a product,
but here it would replace `sqlite3` with `security add-generic-password` rather
than close a hole, it reports every failure as `false`, and an item outlives
`DELETE FROM user`. The table with `ON DELETE CASCADE` is smaller and testable.

## Session

- Login writes the row (`INSERT … ON CONFLICT(id) DO UPDATE`).
- Logout deletes it.
- Change-password deletes it, so an old auto-resume cannot survive a password
  change.
- Auto-resume on (`account.conf` `autoResume=true`) reads it at launch.
- Auto-resume off (the default) ignores it and shows the login screen.
- The row can only ever reference a live user: `ON DELETE CASCADE` handles the
  case the keychain could not.

No token column. A token proves something only if a second party verifies it,
and nothing here does; the row's existence *is* the session.

## Password policy

NIST SP 800-63B, and nothing else:

- Minimum **8** (below NIST's 12 for single-factor — a conscious call).
- Maximum 128. No composition rules. No forced rotation. Paste allowed.
- Rejected if present in the bundled top-10k common-password list.
- Hashing: Argon2id via password4j, OWASP defaults (m=19456 KiB, t=2, p=1,
  32-byte output, 16-byte random salt). The stored string carries its own
  parameters, so re-tuning later needs no format migration.

## OTP policy

Applies to reset; signup confirmation reuses the same code rules.

| Rule | Value |
|---|---|
| Length | 6 digits, `SecureRandom` |
| TTL | 10 minutes |
| Attempts | 5, then the code is dead |
| Reuse | single-use, `consumed_at` set by a conditional update |
| Superseding | issuing a code invalidates every prior unconsumed code for that user |
| Resend | 60 s cooldown |
| Cap | 5 sends per hour per user — **the anti-relay rule**, not UX |
| Storage | hashed (password4j PBKDF2 or HMAC-SHA256 + per-row salt); a 6-digit space is 10⁶, so a fast unsalted hash is brute-forceable |
| On success | the password is replaced; the user is **not** logged in |

The send cap is the thing that stops the app being a mail relay running on your
provider key. It is not polish.

## Error vocabulary

One new arm in the sealed `FetchError`, which forces the `uiMessage` switch to
grow:

```java
record Auth(String op, Reason reason) implements FetchError {
    public enum Reason {
        INVALID_CREDENTIALS, CODE_INVALID, TOO_MANY_ATTEMPTS,
        EMAIL_NOT_CONFIGURED, EMAIL_TAKEN, WEAK_PASSWORD, NOT_LOGGED_IN
    }
}
```

A closed reason set makes enumeration resistance structural: the UI cannot invent
"no account with that email" on one path and "wrong password" on another.
Syntactically invalid email is **not** `Auth` — it is the existing
`FetchError.BadInput(field, reason)`.

`EMAIL_UNVERIFIED` does not exist: decision 4 makes an unverified account
impossible.

`uiMessage` arms:

- `INVALID_CREDENTIALS` → "email or password is incorrect" (identical for an
  unknown email and a wrong password).
- `CODE_INVALID` → "that code is wrong or has expired".
- `TOO_MANY_ATTEMPTS` → "too many attempts — request a new code".
- `EMAIL_NOT_CONFIGURED` → "email is not configured; see docs/account.md".
- `EMAIL_TAKEN` → "that email already has an account".
- `WEAK_PASSWORD` → "choose a longer password" / "that password is too common".
- `NOT_LOGGED_IN` → "you are not signed in".

## IPC surface

Four drains, reusing the `requestX` / `pollX(generation)` shape. Synchronous
commands are the ones that neither hash nor touch the network.

| Command | Shape | Why |
|---|---|---|
| `loadAccount()` | sync | reads the `session` row + `user`; decides the gate |
| `requestSignUp(email, password, name)` | async | Argon2 + mail send |
| `requestResendSignUpCode()` | async | mail send |
| `requestConfirmSignUp(code)` | async | hash compare + the one `UPDATE` |
| `pollSignUp(generation)` | drain | `ok` / `code-sent` / `error` |
| `requestLogin(email, password)` | async | Argon2 verify |
| `pollLogin(generation)` | drain | |
| `requestChangePassword(current, next)` | async | two Argon2 runs |
| `pollChangePassword(generation)` | drain | |
| `requestPasswordReset(email)` | async | mail send |
| `requestConfirmPasswordReset(email, code, next)` | async | hash compare + write |
| `pollPasswordReset(generation)` | drain | |
| `logout()` | sync | deletes the `session` row |
| `saveDisplayName(name)` | sync | one `UPDATE` |
| `loadAccountSettings()` / `saveAccountSettings(autoResume)` | sync | `account.conf` |

Reply shape, matching `LibraryReply`:

```java
public record AccountReply(String status, String error, AccountView account, String notice) {}
public record AccountView(long id, String name, String email, long createdAt) {}
```

`status` ∈ `ok` | `code-sent` | `error`; `error` is `FetchError.uiMessage(...)`.

## Frontend

- `frontend/src/bridge/account.ts` — the only new place command names appear;
  types join `bridge/types.ts`.
- `app/store.ts` — gains `account: { status, user, notice, error }`;
  `profile: { name: "John", memberSince: "March, 2024" }` is deleted.
- `App.tsx` — renders `<AccountGate>` **instead of** the shell when the status is
  `signed-out` or `signing-up`. First run (`email IS NULL` on `id=1`) opens
  signup. Nothing else mounts.
- `components/account/` — `SignUpView`, `VerifyCodeView`, `LoginView`,
  `ResetView`, `ResetConfirmView`.
- `components/profile/ProfileView.tsx` — name and "member since" come from the
  user record; the editor writes through `saveDisplayName`; the page gains the
  email, change-password, and Logout.
- `preview/mock-krema.js` — every new command, or the harness fails loudly with
  `command not mocked`.
- `preview/check.js` — asserts the gate, the signup form, the code field, and the
  login error state.

## Testing

`mvn test`, no network, no Node:

- `PasswordHasherTest` — roundtrip, wrong password, parameter-carrying string.
- `PasswordPolicyTest` / `BreachListTest` — 8-char floor, common password
  rejected, 128 ceiling.
- `OtpCodeTest` — 6 digits, expiry, attempt cap, single use, supersede.
- `UserRepositoryTest` — claim `id=1`, `byEmail` normalisation, duplicate email.
- `PasswordResetRepositoryTest` — issue, redeem, attempts, consumed.
- `SessionRepositoryTest` — absent means logged out; write then read; logout
  clears; `ON DELETE CASCADE` removes the row with its user.
- `AccountServiceTest` — the flows against a fake `EmailSender`: happy path,
  wrong code, expired code, send cap, mail failure leaves no row,
  change-password clears the session.
- `MigrationTest` — a fresh database (V1+V2) and a legacy v1 database (baseline +
  V2) produce identical `PRAGMA table_info` for every table, **including column
  order**.
- `DatabaseTest` — updated: the `user_version` assertions go away.

## The four PRs

Each PR names its own proof. A PR that cannot name one does not merge.

### PR 1 — data + crypto

`V1__baseline.sql`, `V2__account.sql`, Flyway in the build, `Database`
baselining, `PasswordHasher`, `PasswordPolicy`, `BreachList`,
`UserRepository` growth, `PasswordResetRepository`, `FetchError.Auth`,
`MigrationTest`.
No UI, no mail, no network.

**Proof:** `mvn test`.

### PR 2 — mail + signup

`mail.conf` + `HttpEmailSender`, `OtpCode`, `AccountService` signup/confirm,
`SessionRepository`, `requestSignUp` / `pollSignUp` / `requestConfirmSignUp`,
`AccountGate`, `SignUpView`, `VerifyCodeView`, mock + harness.

**Proof:** `npm run verify`, `node preview/check.js`, and one real email to a real
inbox.

### PR 3 — login + session + profile

`requestLogin` / `pollLogin`, `logout`, `account.conf` + `AccountSettings`,
auto-resume, `LoginView`, `ProfileView` wiring, `saveDisplayName`,
change-password, mock + harness.

**Proof:** `npm run verify`, `node preview/check.js`, and a relaunch that stays
logged in with auto-resume on and asks again with it off.

### PR 4 — reset

`requestPasswordReset` / `requestConfirmPasswordReset` / `pollPasswordReset`,
`ResetView`, `ResetConfirmView`, mock + harness.

**Proof:** `npm run verify`, `node preview/check.js`, and a real reset against a
real inbox.

## Docs this changes

- `docs/features.md` — "user accounts / login" stops being parked; the new
  non-goals are written down.
- `docs/account.md` — new: `mail.conf` keys, the provider setup, and what "the
  OTP is a ceremony" means.
- `README.md` — `mail.conf` beside `llm.conf`.
- Vault `10 Projects/VanGogh/description.md` — kept in sync with `features.md`.

## Assumed, pending your confirmation

The interview stopped before these were answered, so the plan adopts the
recommended answer. Each is a one-line change if it is wrong:

1. **Argon2id via password4j** replaces PBKDF2 at 600k iterations (decision 8).
2. **Flyway baseline is explicit in `Database.open()`**, keyed on
   `user_version >= 1` and a missing history table — not
   `baselineOnMigrate=true`.
3. **No login throttling** — a comment explains why, and nothing counts attempts.
4. **Email stays on the HTTP provider API**; Angus Mail / SMTP is not adopted.
5. **`repos/` gets no new subtree.**

## What is deliberately left to the builder

- The exact Flyway version pair, and whether its migration connection needs
  `SQLiteConfig` for `busy_timeout`.
- Argon2id parameters pinned in one place, and the upgrade path if they change.
- The provider's request/response JSON, and the email subject/body copy.
- Whether `poll*` reuses `LatestResult` or a plain field: four drains, one
  in-flight result each.
- The `PendingSignup` concurrency guard beyond `AtomicReference` — one window,
  one user, so a compare-and-set is likely enough.

# Account slice 2: mail + signup

**Date:** 2026-12-08
**Branch:** `feat/account-signup`, cut from `feat/account-data-crypto` @ `0e8960755`
**Base PR:** this branch stacks on `feat/account-data-crypto`; its PR targets that
branch, not `main`.
**Spec:** `docs/superpowers/specs/2026-11-29-account-auth-design.md` — PR 2 only
**Authority:** the spec. Where this plan and the spec disagree, the spec wins and
the disagreement is a ruling recorded in this plan and in the ledger.

## Why

PR 1 made the database and the password primitives real. This slice turns them
into the first half of the account flow: a first run opens a sign-up form, the
app mails a six-digit code, and confirming the code claims the one profile row
and opens the app. Login, reset and the profile editor stay for slices 3–4.

The spec's proof is `npm run verify`, `node preview/check.js`, and one real
email to a real inbox. `mvn test` stays Node-free and network-free; the HTTP
sender is tested against a local `com.sun.net.httpserver.HttpServer`, exactly
like `LlmClientTest`.

## Global Constraints

- Java 25, Maven, SQLite, jOOQ codegen, no Spring. No `repos/` subtree or edit.
- **`mvn test` stays Node-free and network-free.** A test that needs a socket
  binds `127.0.0.1:0`; nothing reaches a provider.
- Error vocabulary is `Either<FetchError, T>`; `Option` over `Optional`; `Try`
  for fallible parsing; records stay plain data carriers.
- Every page-facing `@KremaCommand` is synchronous on the UI thread and never
  blocks on network I/O. Requests return a generation; the drain parks through
  `LatestResult` (`vangogh.controller`). No controller declares
  `AtomicReference` (`ControllerDrainContractTest`).
- `frontend/src/bridge/` is the only place `window.krema`, command names and
  payload shapes appear. Account commands live in a new `bridge/account.ts`.
- A source edit without `npm run build` ships a stale page. Commit the rebuilt
  `src/main/resources/movie-page/` with the source change.
- CSS structure and role tokens live in `base.css`; a theme decorates, never
  reflows, and never tweens a card-sized `filter`/`box-shadow`.
- No secret crosses the bridge: the mail key is read by Java only, and no reply
  contains it.
- Commit messages: short, imperative, lowercase first word.
- The slice boundary is the spec's PR 2 list. Do not add login, reset,
  change-password, `account.conf`/auto-resume, or the rest of the profile
  rewrite.

## Rulings made before Task 1

1. **Signup confirmation reuses the `password_reset` table**, keyed to the
   seeded user `id = 1`. The code rules are identical, and the table already
   stores a hash, expiry, attempts, `consumed_at` and `created_at` for the send
   cap. The invariant is: a signup code exists only while `user.email IS NULL`,
   a reset code exists only while it is claimed. No V3 migration in this slice.
   Cost if wrong: slice 4 adds a `purpose` column and a V3, isolated to one
   repository and one service.
2. **`PendingSignup` is in memory**, as the spec's `AtomicReference` says. A
   relaunch during signup loses the pending password hash, so the gate opens
   signup again; the old code row is superseded by the next request. A relaunch
   *after* confirmation resumes the stored session, because slice 2 has no login
   screen. Slice 3 replaces resume-on-launch with ask-on-launch plus
   `autoResume`.
3. **`AccountReply.status` is a superset of the spec's three values.** The
   async drains return `pending` / `ok` / `code-sent` / `error`; `loadAccount`
   returns `ok` (signed in), `signup` (unclaimed, no session) or `signed-out`
   (claimed, no session). The page needs the claimed/unclaimed distinction to
   choose its first screen, and the spec has no login view here. Cost if wrong:
   one extra boolean field and a switch in `AccountGate`.
4. **`EmailSender.send` returns `Either<FetchError, Boolean>`**, not
   `Either<FetchError, Unit>`. Vavr 1.0.1 has no `io.vavr.Unit` (checked in
   `~/.m2/repository/io/vavr/vavr/1.0.1/vavr-1.0.1.jar`); `true` means the
   provider accepted the message.
5. **The OTP hash is HMAC-SHA256 with a fresh 16-byte salt per row**, stored as
   `hmac-sha256$<salt hex>$<mac hex>` and compared in constant time. The spec
   allows PBKDF2 or HMAC-SHA256 plus a per-row salt; a six-digit space is
   brute-forced by the attempt cap and send cap, not by memory hardness.
6. **Send first, then issue the row.** A provider failure therefore leaves no
   live code and no claimed user row ("mail failure leaves no row"). If the
   issue itself fails after a successful send, the code is unusable and Resend
   fixes it.
7. **`mail.conf` has `apiKey` and `from`.** `apiKey` is required; `from`
   defaults to `onboarding@resend.dev`, the only sender Resend allows without a
   verified domain. The endpoint is fixed
   (`https://api.resend.com/emails`); tests inject a local URL through a
   package-private constructor. Missing key is a normal
   `EMAIL_NOT_CONFIGURED`, not a crash.
8. **A claimed profile with no session is a placeholder in slice 2.** The gate
   shows a small "signed out" card saying sign-in arrives with the next slice;
   it never falls back to signup, which would fail `EMAIL_TAKEN`. This state is
   unreachable through the UI in slice 2 (nothing clears the session), but the
   gate must not crash on a hand-edited database.
9. **The preview mock defaults to signed-in.** Every existing harness check
   expects the shell, so the default account is a fixture user; first-run
   signup is `?scenario=signup`, and the code screen is `?scenario=verify`.
   The mock answers `123456` as the correct code and errors for anything else.
10. **Slice 2 shows the real account name on the profile page.** Once signup
    exists, the old `"John"` fixture is visible on a freshly created account.
    `ProfileView` prefers `account.user.name` and derives "member since" from
    `createdAt`; email, change-password and Logout stay slice 3.
    Cost if wrong: revert two selectors in slice 3.
11. **Cooldown and cap wording.** A resend inside 60 s is
    `BadInput("resend", "wait a minute before requesting another code")`; the
    five-per-hour cap is `Auth("signup.resend", TOO_MANY_ATTEMPTS)`. No new
    closed reason is invented. A wrong code after five attempts is
    `TOO_MANY_ATTEMPTS`; a wrong or expired code before that is `CODE_INVALID`.

## Tasks

Dependency order: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9. Tasks 1–3 are
independent of each other and may be reviewed in any order; task 4 needs all
three.

## Task 1: `mail.conf`, the sender interface, and the Resend sender

**Files:** `src/main/java/vangogh/account/MailConfig.java` (new),
`src/main/java/vangogh/account/EmailSender.java` (new),
`src/main/java/vangogh/account/HttpEmailSender.java` (new),
`src/test/java/vangogh/account/MailConfigTest.java` (new),
`src/test/java/vangogh/account/HttpEmailSenderTest.java` (new).

`MailConfig` is `record MailConfig(String apiKey, String from)` with
`CONFIG_PATH = Path.of(System.getProperty("user.home"), ".van-gogh", "mail.conf")`,
`DEFAULT_FROM = "onboarding@resend.dev"`, and:

- `static Either<FetchError, MailConfig> read(Path file)` — same parser shape as
  `LlmConfig.read`: missing file is a right with a null key, `#`/`;` comments,
  BOM stripping, `key = value`, unknown keys ignored.
- `boolean isConfigured()` — a non-blank key.
- `MailConfig normalized()` — trims both values and falls back to
  `DEFAULT_FROM` when `from` is blank.

`EmailSender`:

```java
public interface EmailSender {
    Either<FetchError, Boolean> send(String to, String subject, String body);
}
```

`HttpEmailSender` holds a `MailConfig` and a `java.net.http.HttpClient`
(connect timeout 10 s, request timeout 20 s). `send`:

1. Not configured → `Either.left(new FetchError.Auth("mail.send", EMAIL_NOT_CONFIGURED))`.
2. `POST https://api.resend.com/emails`, `Authorization: Bearer <apiKey>`,
   `Content-Type: application/json`, body built with Gson:
   `{"from": ..., "to": [to], "subject": subject, "text": body}`.
3. 2xx → `Either.right(true)`.
4. Non-2xx → `FetchError.HttpStatus("Resend", status, excerpt)` with a 300-char
   excerpt; IO/interrupt → `FetchError.Transport("mail send", cause)` and the
   interrupt flag restored (Vavr treats `InterruptedException` as fatal), like
   `LlmClient`.
5. Package-private constructor `HttpEmailSender(MailConfig, URI endpoint,
   HttpClient)` is the test seam; the public one uses the fixed endpoint.

Tests:

- `MailConfigTest`: missing file → no key and the default from; a commented/BOM
  file parses; unknown keys are ignored; `normalized()` trims both values and a
  blank `from` falls back to `onboarding@resend.dev`. Do **not** assert that
  `apiKey` is absent from `toString()`: a Java record prints all its components,
  and keeping the key off the bridge is the controller reply's job (Task 5).
- `HttpEmailSenderTest` against a local `HttpServer` on `127.0.0.1:0`:
  method, path, bearer header and the four JSON fields are asserted; 200 →
  right; 422 → `HttpStatus` with the body excerpt; a closed port →
  `Transport`; an unconfigured sender sends nothing and returns
  `Auth EMAIL_NOT_CONFIGURED`; a request timeout is not exercised (would slow
  the suite).

**Proof:** `mvn -q test -Dtest=MailConfigTest,HttpEmailSenderTest`.

## Task 2: `OtpCode`

**Files:** `src/main/java/vangogh/account/OtpCode.java` (new),
`src/test/java/vangogh/account/OtpCodeTest.java` (new).

`OtpCode` is a final utility class with the policy constants the service reads:

```java
public static final int TTL_SECONDS = 600;
public static final int MAX_ATTEMPTS = 5;
public static final int RESEND_COOLDOWN_SECONDS = 60;
public static final int SEND_CAP_PER_HOUR = 5;
```

- `static String generate(SecureRandom random)` — exactly six decimal digits,
  including leading zeros, drawn from `random.nextInt(1_000_000)`.
- `static String hash(String code)` — 16 random salt bytes; hex
  `hmac-sha256$<salt>$<mac>`.
- `static boolean verify(String code, String stored)` — parses the stored
  format, rebuilds the MAC, compares with `MessageDigest.isEqual`; any malformed
  input or null is `false`, never a throw.

Tests: 1000 generations are six digits and differ; `hash`/`verify` roundtrip;
a wrong code fails; the same code hashes differently twice (salt); a tampered
salt, MAC or prefix fails; null/blank fail; the constants match the spec table.

**Proof:** `mvn -q test -Dtest=OtpCodeTest`.

## Task 3: `SessionRepository`

**Files:** `src/main/java/vangogh/storage/model/SessionRow.java` (new),
`src/main/java/vangogh/storage/SessionRepository.java` (new),
`src/test/java/vangogh/storage/SessionRepositoryTest.java` (new).

`SessionRow` is `record SessionRow(long userId, long createdAt)`.

`SessionRepository` (through `Database.attempt` / `read` / `write`, same shape
as `PasswordResetRepository`):

- `Either<FetchError, Option<SessionRow>> read()` — the single `id = 1` row,
  absent means logged out.
- `Either<FetchError, SessionRow> write(long userId, long now)` — validate
  `now` is epoch seconds (`Storage(op, IllegalArgumentException(...))`, the
  same guard and error shape as `PasswordResetRepository.badTimestamp`; this is
  a programmer error, not page input, so it is not `BadInput`), then
  `INSERT ... ON CONFLICT(id) DO UPDATE SET user_id = ?, created_at = ?`;
  return the row. A foreign-key failure for an unknown user is `Storage`.
- `Either<FetchError, Boolean> clear()` — `DELETE FROM session WHERE id = 1`;
  `true` whether or not a row existed (logout is idempotent).

Tests (`@TempDir` database): absent is `none()`; write then read returns the
user and timestamp; a second write replaces the first; `clear` removes it and a
repeat is still right `true`; deleting the user cascades the session row;
a non-epoch `now` is `Storage` (the same guard as
`PasswordResetRepository`) and writes nothing.

**Proof:** `mvn -q test -Dtest=SessionRepositoryTest`.

## Task 4: `AccountService` signup, resend and confirm

**Files:** `src/main/java/vangogh/account/AccountService.java` (new),
`src/main/java/vangogh/account/PendingSignup.java` (new),
`src/test/java/vangogh/account/AccountServiceTest.java` (new).

`PendingSignup` is `record PendingSignup(String email, String name,
String passwordHash, long issuedAt)`.

`AccountService` takes `(UserRepository, PasswordResetRepository,
SessionRepository, PasswordHasher, PasswordPolicy, EmailSender, Clock)` and has
a convenience constructor `AccountService(Database, EmailSender, Clock)` that
builds the default repositories. It holds
`AtomicReference<PendingSignup> pending` and is synchronous; the controller
moves each call to the IO pool.

- `Either<FetchError, Gate> current()` — read the session row; when present and
  the user exists, `SIGNED_IN` with that user; a session whose user row is
  missing is `SIGNED_OUT` (and the row is cleared). With no session:
  `user.email == null` is `SIGNUP`, otherwise `SIGNED_OUT`. `Gate` is
  `record Gate(Kind kind, User user)`, `Kind = SIGNED_IN | SIGNUP | SIGNED_OUT`.
  The controller maps these three to its page statuses.
- `Either<FetchError, Boolean> requestSignUp(String email, String name, String password)`:
  1. `users.local()` gives the one profile (the id the code rows key on);
     `Database.LOCAL_USER_ID` is package-private to `vangogh.storage`, so the
     service takes the id from the row instead of reaching for the constant. If
     that row already has an email, stop with `Auth EMAIL_TAKEN` before hashing.
  2. trim/lowercase the email and check a simple RFC-5322-enough shape
     (`^[^\s@]+@[^\s@]+\.[^\s@]+$`, length ≤ 254) → `BadInput("email", …)`.
  3. trim the name; blank is `BadInput("name", …)`; over 80 chars is
     `BadInput("name", "too long")`.
  4. `policy.check(password)` (already returns `WEAK_PASSWORD` with its
     discriminator in `op`).
  5. `hasher.hash(password)`.
  6. Send-cap check: `codes.sendsInLastHour(userId, now) >= 5` →
     `Auth("signup.send", TOO_MANY_ATTEMPTS)`.
  7. Generate the code and `mail.send(email, subject, body)`; a left ends the
     flow before anything is stored.
  8. `codes.issue(userId, OtpCode.hash(code), now, OtpCode.TTL_SECONDS)`.
  9. `pending.set(new PendingSignup(email, name, hash, now))`; right(true).
- `Either<FetchError, Boolean> resendSignUpCode()`: no pending →
  `BadInput("signup", "start again")`; inside the 60 s cooldown →
  `BadInput("resend", "wait a minute before requesting another code")`; cap →
  `TOO_MANY_ATTEMPTS`; otherwise send, issue (which supersedes the old row),
  refresh `pending.issuedAt`, right(true).
- `Either<FetchError, User> confirmSignUp(String code)`:
  no pending, no live row, or a blank/not-six-digit code → `CODE_INVALID`
  (not a syntax hint). `expiresAt <= now` → `CODE_INVALID`. `attempts >= 5` →
  `TOO_MANY_ATTEMPTS`. A failed HMAC verify calls `recordAttempt` and returns
  `CODE_INVALID`, or `TOO_MANY_ATTEMPTS` when that attempt was the fifth.
  A successful verify calls `consume(id, now)` (must be `true`),
  `users.signUp(pending.email, pending.name, pending.passwordHash)`, then
  `sessions.write(user.id(), now)`; clears `pending`; returns the claimed user.
- `void clearPending()` for the gate's "start over" path (slice 3 reuses it).

Tests use a fake `EmailSender` that records `(to, subject, body)`, a fixed
`Clock`, and a temp database:

- happy path: one mail, six-digit body, confirm with that code claims the row,
  writes the session, clears pending, and the stored hash verifies but is not
  the raw password;
- a wrong code is `CODE_INVALID` and increments `attempts`;
- five wrong attempts is `TOO_MANY_ATTEMPTS` and the correct code no longer
  works;
- an expired code is `CODE_INVALID` (issue with `now - TTL - 1`);
- resend inside 60 s is `BadInput`; after 60 s a second mail arrives, the first
  code fails and the second succeeds;
- five sends in an hour make the sixth `TOO_MANY_ATTEMPTS`;
- a mail failure is a left, leaves `user.email` null and no live code row;
- a weak password is `WEAK_PASSWORD` and sends nothing;
- an already-claimed row is `EMAIL_TAKEN` (claim it first through the
  repository);
- `current()` reports `SIGNUP` on a fresh database, `SIGNED_IN` after confirm,
  and `SIGNED_OUT` after `sessions.clear()`.

**Proof:** `mvn -q test -Dtest=AccountServiceTest`.

## Task 5: The controller, the reply, and app wiring

**Files:** `src/main/java/vangogh/controller/AccountController.java` (new),
`src/main/java/vangogh/controller/AccountReply.java` (new, or nested records),
`src/main/java/vangogh/app/VanGoghApp.java`,
`src/test/java/vangogh/controller/AccountControllerTest.java` (new).

Records:

```java
public record AccountView(long id, String name, String email, long createdAt) {}
public record AccountReply(String status, String error, AccountView account, String notice) {}
```

Commands:

- `@KremaCommand AccountReply loadAccount()` — synchronous read of
  `service.current()`; `SIGNED_IN` → `ok` + view; `SIGNUP` → `signup`;
  `SIGNED_OUT` → `signed-out`; any error → `error` + `uiMessage`. Never
  contains a password hash or a mail key.
- `@KremaCommand int requestSignUp(String email, String password, String name)`
  — bump the generation, `pending.clear()`, submit to a single daemon
  `account-io` executor, park the outcome.
- `@KremaCommand int requestResendSignUpCode()` — same shape.
- `@KremaCommand int requestConfirmSignUp(String code)` — same shape.
- `@KremaCommand AccountReply pollSignUp(int generation)` — `LatestResult.take`
  → `pending` when absent; otherwise `ok` (confirm), `code-sent` (signup or
  resend), or `error`. The resolved reply carries the account on `ok`.

All three async commands share one `LatestResult<Outcome>` and one generation
counter, because the page only ever has one signup in flight. This satisfies
`ControllerDrainContractTest`: no controller-owned `AtomicReference`.

Each worker body wraps the service call in `try { … } catch (Throwable error)`
and parks an `error` outcome (`FetchError.uiMessage` for a `FetchError`,
`error.getMessage()` otherwise). A one-slot drain that is never parked spins
forever, and `HttpEmailSender` already has one path that can throw before it
returns a value (a non-printable character in the key); the controller owns the
guarantee, not the sender.

`VanGoghApp`: construct `AccountController` with the shared
`libraryService.database()` (the same open connection) and add it to
`.commands(...)`. Do not close the database twice.

Tests, with a temp database, a fake sender and `Gate`:

- `requestSignUp` returns a generation before the send completes (`Gate`
  blocks the fake sender; `pollSignUp` says `pending`; release; `code-sent`).
- A failed send drains `error` with the `uiMessage` text.
- `requestConfirmSignUp` with the mailed code drains `ok` + the account.
- `loadAccount` is `signup` on a fresh database, `ok` after confirm, and
  `signed-out` after clearing the session.
- A reply's `toString()` contains neither the password nor the mail key.

**Proof:** `mvn -q test -Dtest=AccountControllerTest,ControllerDrainContractTest`.

## Task 6: Frontend bridge — commands and types

**Files:** `frontend/src/bridge/account.ts` (new),
`frontend/src/bridge/types.ts`,
`frontend/src/bridge/account.test.ts` (new).

`types.ts` gains `AccountView`, `AccountReply` (mirroring the Java records) and
the five commands in `CommandMap`:

```ts
loadAccount: { args: Record<string, never>; reply: AccountReply };
requestSignUp: { args: { email: string; password: string; name: string }; reply: number };
requestResendSignUpCode: { args: Record<string, never>; reply: number };
requestConfirmSignUp: { args: { code: string }; reply: number };
pollSignUp: { args: { generation: number }; reply: AccountReply };
```

`account.ts` is the only module that names these commands, with one typed call
per command (the same pattern as `commands.ts`). It uses `invoke` from
`bridge.ts`; it does not touch `window.krema` directly and does not import
React.

`account.test.ts` pins every command name and argument key against a fake
`window.krema`, including the `requestSignUp` key order by object shape
(`{ email, password, name }`). A rename on the Java side without the TS change
is a compile error or a failing test.

**Proof:** `cd frontend && npm run typecheck && npm run test -- account`.

## Task 7: Store, gate, and the two account views

**Files:** `frontend/src/app/types.ts`, `frontend/src/app/store.ts`,
`frontend/src/app/actions.ts`, `frontend/src/hooks/useAccount.ts` (new),
`frontend/src/components/account/AccountGate.tsx` (new),
`frontend/src/components/account/SignUpView.tsx` (new),
`frontend/src/components/account/VerifyCodeView.tsx` (new),
`frontend/src/app/App.tsx`, `frontend/src/components/profile/ProfileView.tsx`,
`frontend/src/styles/base.css`,
`frontend/src/components/account/AccountGate.test.tsx` (new).

Store (`types.ts`):

```ts
export interface AccountState {
  status: "loading" | "signed-in" | "signup" | "verify" | "signed-out" | "error";
  user: AccountView | null;
  pendingEmail: string;
  error: string | null;
  notice: string;
  busy: boolean;
}
```

`store.ts` seeds `account` in `initialState()`; actions in `actions.ts` are
small pure setters (`startAccountLoad`, `finishAccountLoad`, `startAccountBusy`,
`failAccount`, `accountSignUpSent`, `accountConfirmed`, `accountSignedOut`,
`accountNotice`).

`useAccount` runs once from `App`:

- `loadAccount()` → status by reply; `signup` and `signed-out` stay gated.
- `signUp(email, password, name)`: set busy, `requestSignUp`, poll
  `pollSignUp` every 100 ms until non-pending; `code-sent` → status `verify`
  and keep `pendingEmail`; `error` → clear busy and show the message on the form.
- `resendCode()`: same poll; a success keeps `verify` and sets the notice.
- `confirmCode(code)`: same poll; `ok` with an account → status `signed-in`;
  `error` → show under the field.
- Every poll has a supersede guard, like `useContent`, so a second submit cannot
  be overwritten by a stale reply.

The async submit functions (`submitSignUp`, `submitResend`, `submitCode`) live
in the same module as the hook so `AccountGate` calls them directly; `App` only
calls `useAccount()` once for the initial gate read. `AccountGate` therefore
renders and tests without mounting the shell.

`App.tsx` splits the current shell into a `Shell` child. `App` calls
`useAccount()` and renders `<AccountGate />` when the status is not
`signed-in`; the shell (and its `useContent`/`useHome`/`useLibrary` hooks) only
mounts when signed in. This is the spec's "nothing else mounts".

`AccountGate`: `loading` → a splash; `signup` → `SignUpView`; `verify` →
`VerifyCodeView`; `signed-out` → the ruling-8 placeholder; `error` → the message
with a retry that calls `loadAccount` again. It is a full-page card, no sidebar
and no header.

`SignUpView`: labelled name, email and password fields, inline error line,
submit disabled while busy, autocomplete hints (`name`, `email`,
`new-password`). It is a real `<form>` with `onSubmit`; Enter submits. No
"already have an account" link in this slice (nothing to link to).

`VerifyCodeView`: the address the code went to, one `inputMode="numeric"`,
`maxLength={6}`, `autocomplete="one-time-code"`, a Resend button that shows the
60 s cooldown countdown, and a Back button that clears the store's pending
state and returns to signup. There is no `clearPending` IPC command in this
slice: the next `requestSignUp` replaces the Java-side pending signup.
Wrong code keeps the code in the field and shows the error
under it.

`ProfileView`: prefer `account.user.name` and derive "member since" from
`account.user.createdAt` when an account exists, falling back to the current
`profile` fixture for the preview/mock signed-in path. `createdAt` is epoch
seconds and `formatMemberDate` takes an ISO string, so convert with
`new Date(createdAt * 1000).toISOString()` (the helper keeps its one input
shape). Do not add the email, change-password or Logout yet.

CSS: one `.account-*` block in `base.css` (full-page centered card, form grid,
error/notice lines) built from existing role tokens. No new theme file, no new
media query, no card-sized `filter`/`box-shadow` transition.

Tests: `AccountGate.test.tsx` with a fake bridge — `signup` renders the form and
no sidebar; submitting calls `requestSignUp` then drains to the verify view;
`123456` confirms and the gate reports `signed-in`; a wrong code shows the
error; the `signed-out` state renders the placeholder. Keep the existing
`ProfileView.test.tsx` green.

**Proof:** `cd frontend && npm run typecheck && npm run lint && npm run test -- account`.

## Task 8: Preview mock and harness

**Files:** `preview/fixtures.js`, `preview/mock-krema.js`, `preview/check.js`.

`fixtures.js` gains one signed-in account (`{ id: 1, name: "John", email:
"john@example.com", createdAt: 1710408060 }`).

`mock-krema.js`:

- Default account state: signed in with the fixture, so every existing check
  keeps its shell.
- New scenarios: `signup` (no session, unclaimed user) and `verify` (a pending
  signup whose code was just sent). Keep the existing scenario names working;
  the account scenario is independent of the content scenarios.
- Commands: `loadAccount`, `requestSignUp`, `requestResendSignUpCode`,
  `requestConfirmSignUp`, `pollSignUp`. Each async command returns a fresh
  generation, answers `pending` for two polls, then `code-sent` or `ok`; the
  correct code is `123456`, anything else is `error` with "that code is wrong
  or has expired". A signup send failure is a `signuperror` scenario returning
  the `EMAIL_NOT_CONFIGURED`-style message.
- `window.__preview.stats()` gains `accountStatus`, `accountLoads`,
  `accountSignUps`, `accountResends`, `accountConfirms` so the harness can wait
  on a settled state rather than a timer.
- The `unmocked command` rejection stays the loud failure for a forgotten
  command.

`check.js` gains three tests:

1. "first run opens signup and nothing else mounts": `?scenario=signup`, wait
   for the form, assert `#sidebarNav`, `#searchInput` and `#homeView` are absent,
   fill the three fields, submit, wait for the code field.
2. "the code screen confirms with the mailed code": type `000000`, assert the
   inline error, then `123456`, wait for the shell and assert the sidebar is
   back and the profile name is the signed-in account's name.
3. "a resend keeps the code screen and reports": `?scenario=verify`, click
   Resend, assert the notice and that `accountResends` incremented.

No existing test entry changes; the default scenario is still signed in.

**Proof:** `node preview/check.js` (and `npm run check:themes`).

## Task 9: Docs and the shipped page

**Files:** `docs/account.md` (new), `README.md`, `docs/features.md`,
`AGENTS.md` (external-reference row), rebuilt `src/main/resources/movie-page/`.

- `docs/account.md`: what `~/.van-gogh/mail.conf` holds (`apiKey`, `from`),
  how to create a Resend key, the `onboarding@resend.dev` own-address limit,
  the signup ceremony (10-minute code, 5 attempts, 60 s resend, 5 sends/hour),
  `EMAIL_NOT_CONFIGURED` troubleshooting, where the database and session row
  live, and the slice-2 rule that a relaunch resumes the stored session.
- `README.md`: `mail.conf` beside the existing `llm.conf` paragraph.
- `docs/features.md`: accounts/login is no longer parked; state that slice 2
  ships signup, slice 3 login/session/profile, slice 4 reset.
- `AGENTS.md`: add `docs/account.md` to the external references table.
- Rebuild the shipped page and commit it with the frontend source:
  `cd frontend && npm run build`.

**Proof:** `cd frontend && npm run verify` and `node preview/check.js`.

## Definition of done

- `mvn clean test` is green, still with no network and no Node.
- `cd frontend && npm run verify` is green, including `check:dist` after the
  build.
- `node preview/check.js` passes with the old tests plus the three account
  tests.
- One real signup mail reaches a real inbox (the spec's proof; the human runs
  this with a real `mail.conf` key and confirms the code opens the app).
- Docs and the rebuilt page are committed on `feat/account-signup`; the PR
  targets `feat/account-data-crypto`.

## Out of scope (slice 3+)

- `LoginView`, `requestLogin` / `pollLogin`, `logout`, `account.conf`,
  `autoResume`, change-password, the rest of the profile rewrite.
- Reset (`ResetView`, `ResetConfirmView`, reset commands).
- Login throttling, dummy-hash compare for unknown emails, and
  `PasswordHasher.needsRehash`'s first caller.
- Any change to `V1__baseline.sql` or `V2__account.sql`; any `repos/` edit.

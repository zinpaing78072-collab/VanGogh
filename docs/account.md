---
title: "Accounts — mail setup and the signup ceremony"
date: 2026-12-08
project: "[[VanGogh]]"
tags: [account, mail, smtp, otp, sqlite]
status: current
---

# Accounts — mail setup and the signup ceremony

First run shows an account gate: one profile per machine, confirmed by a
six-digit code mailed over **SMTP**. The same transport covers a local Mailpit
sink, a consumer mailbox with an app password and any relay, so there is no API
key to hold and no second provider to wire.

This ships signup (behind the sign-in form's **Sign up** link), sign-in with
Remember me, sign-out, password reset (`Forgot password?` on the sign-in form)
and profile editing (identity, photo and cover banner persisted on the account
row).

## Quick start

SMTP needs three things: a server, a sender address and — for a real provider —
credentials.

1. Pick the mailbox the codes will come from. On Gmail, the account needs
   **2-Step Verification**, then <https://myaccount.google.com/apppasswords> →
   create an app password named `Van Gogh` and copy the 16 letters. Check the
   avatar on that page is the account you mean: an app password belongs to
   whichever Google account is signed in there.
2. Write the values to `~/.van-gogh/mail.conf`
   (`%USERPROFILE%\.van-gogh\mail.conf` on Windows):

   ```ini
   # ~/.van-gogh/mail.conf — never commit this file
   smtpHost = smtp.gmail.com
   smtpPort = 587
   smtpTls = starttls
   smtpUser = you@gmail.com
   smtpPassword = abcdefghijklmnop
   from = you@gmail.com
   ```

   Gmail prints an app password as four groups of four (`abcd efgh ijkl mnop`);
   spaces are stripped when the file is read, so either form works.

   The same file can be written by a script: `scripts/setup-mail.sh` on
   macOS/Linux, `powershell -ExecutionPolicy Bypass -File scripts\setup-mail.ps1`
   — or the double-clickable `scripts\setup-mail.cmd` — on Windows. They ask
   for the address and the app password (hidden), write the file with
   owner-only permissions and check the login without sending mail. Every key
   is listed in `scripts/mail.conf.example`.
3. Restart the app. There is no in-app mail settings screen and the file is read
   once at startup, so an edit while the app runs changes nothing until the next
   launch.

The password stays on the Java side: no reply contains it. The page sees the
outcome and, when a send fails, the server's own reply — never the credential.

## Config file

`MailConfig` reads `~/.van-gogh/mail.conf`, the same `key=value` shape as
`llm.conf`: `#`/`;` comments, `=` split at the first occurrence, blank values
ignored, CRLF and a UTF-8 BOM tolerated. **Environment variables are not
consulted** — the values typed into the file are the values the sender uses. A
missing file is a normal state, not an error: the config simply has no server.

| File key | Default | Meaning |
|---|---|---|
| `smtpHost` | — | SMTP server host; without it nothing can be sent |
| `smtpPort` | `587` | SMTP port (Mailpit's default is 1025; implicit TLS usually uses 465) |
| `smtpUser` | — | Login name; when blank the session sends unauthenticated |
| `smtpPassword` | — | Login password or provider app password; spaces are stripped |
| `smtpTls` | `starttls` | `starttls`, `ssl` (implicit TLS) or `none` (a local sink) |
| `from` | `smtpUser` | Sender address; a blank value falls back to the login name |

A `host` with no `from` and no `smtpUser` is not a configured sender. A
`provider` line and Resend's `apiKey` are unknown keys now: they parse
cleanly and do nothing, so an old file cannot silently select a transport that
is no longer shipped.

To test the login without sending mail, run `node scripts/check-smtp.mjs`. It
prints the server's own answer and never the password; exit codes are 0
accepted, 1 refused, 2 network or TLS, 3 missing keys.

## The signup ceremony

The page sends name, email and password to `requestSignUp`; the service mails a
code and parks the pending signup in memory. `VerifyCodeView` posts the six
digits back, and `confirmSignUp` claims the profile row, derives a username,
writes the session and answers with the profile. The username is the display
name lowercased with invalid runs collapsed to `.` (3–24 characters), else the
email local part, else `user<row id>`; for example `Ada Lovelace` becomes
`ada.lovelace`.

The code rules are constants in `OtpCode`:

| Rule | Value | Constant |
|---|---|---|
| Code lifetime | 10 minutes (600 s) | `TTL_SECONDS` |
| Wrong guesses before the code dies | 5 | `MAX_ATTEMPTS` |
| Wait between sends | 60 s | `RESEND_COOLDOWN_SECONDS` |
| Sends per user per hour | 5 | `SEND_CAP_PER_HOUR` |

- **Six digits, one live code.** A resend issues a new row, and only the newest
  unconsumed row can be confirmed; the old code stops working immediately.
- **Expiry is not a guess.** An expired code answers `CODE_INVALID` without
  spending an attempt. The fifth wrong guess answers `TOO_MANY_ATTEMPTS`, and a
  locked code rejects even the correct digits.
- **The cooldown is measured from the newest mail**, and a resend inside it
  answers `resend: wait a minute before requesting another code`. The hourly
  cap counts spent rows too; it exists to stop the app being used as a relay,
  not to pace the UI.
- **Mail goes out before the row is issued.** A failed first send leaves no live
  code and no claimed profile. A failed *resend* leaves the previous code valid
  until its own 10 minutes run out, because that code was already delivered.
- **The password is hashed, never stored.** 8–128 characters, no composition
  rules, no trimming, checked against a bundled breach list, then Argon2id
  (`PasswordHasher`). Codes are stored as salted HMAC-SHA256 (`OtpCode`), never
  in the clear.

The outcomes the page can print:

| Outcome | Text |
|---|---|
| Email already claimed | `that email already has an account` |
| Wrong or expired code | `that code is wrong or has expired` |
| Fifth wrong guess, or hourly cap | `too many attempts — request a new code` |
| Password too short / long / common | `choose a longer password` / `choose a shorter password` / `that password is too common` |

## Troubleshooting `EMAIL_NOT_CONFIGURED`

The page prints exactly:

```
email is not configured; see docs/account.md
```

That means the sender has no server or no sender address: `mail.conf` is
missing, `smtpHost` is blank, and neither `from` nor `smtpUser` names an
address. Create the file as in Quick start, check the key names are spelled as
in the table (they are case-sensitive) and the values sit after `=` on the same
line, then relaunch. Tighten permissions with
`chmod 600 ~/.van-gogh/mail.conf`.

Other failures render the server's own reply:

| Text | Meaning |
|---|---|
| `mail send failed: … 535 5.7.8 Username and Password not accepted …` | The login was refused. Recreate the app password for *this* address, or check the account password changed recently |
| `mail send failed: … Connection refused / timed out` | Wrong host or port, the server is down, or the network blocks it |
| `mail send failed: … 550 …` | The recipient was rejected; check the address typed |
| `mail send failed: … PKIX / certificate` | TLS could not be established; try `smtpTls = ssl` on port 465 or fix the machine's trust store |

If the signup form says `that email already has an account`, the one profile
row is already claimed. Sign in with the password instead, or use
`Forgot password?` on the sign-in form to mail a reset code to the address.
Moving `~/.van-gogh/vangogh.db` aside also starts over, but loses lists and
favourites. Do not hand-edit the row.

## Where the state lives

All persisted account state is in `~/.van-gogh/vangogh.db` (one SQLite file,
WAL mode), migrated by Flyway from `db/migration`:

- `user` — one seeded row with `id = 1`. Signup claims it: `email`, `name`,
  `password_hash` and `username` are written once, and a partial unique index on
  `email` enforces one account per address. `V15__profile.sql` appends
  `username`, `photo` and `banner`; claimed rows migrated from older databases
  are backfilled with `user<id>`, while the unclaimed seed row stays null until
  signup. `photo` and `banner` store the page's `data:` URIs (images up to 2 MB,
  cover clips up to 8 MB) as text.
- `password_reset` — one row per mailed code: the HMAC hash, `created_at`,
  `expires_at`, `attempts` and `consumed_at`. Signup and password reset share
  this table and the same per-user rules: a *live signup code* exists only while
  `user.email IS NULL`; reset codes are issued against the claimed row. A new
  send supersedes the old unconsumed row. Spent rows are never deleted — they
  are what the hourly send cap counts.
- `session` — `CHECK (id = 1)`, so it is a switch, not a history: one row means
  logged in, no row means logged out. `V17__session_remember.sql` adds
  `remember` (`1` for existing rows and signups). Signing out and a successful
  password reset delete the row.

## Signing in, signing out, and the session rule

A confirmed signup writes a remembered session row. Settings → Account →
**Sign out** deletes it, and the gate then opens on the sign-in form (email and
password). Sign-in carries a **Remember me** checkbox (unchecked by default):
checked opens the same remembered row and the next launch resumes straight into
the app; unchecked still serves the current run but the next launch clears the
row and asks for email and password again.

What the two flows promise:

- Signing in checks the stored Argon2id hash off the UI thread. A wrong
  password, an unknown address and an unclaimed row all answer the same
  `email or password is incorrect`, so the gate never says which addresses
  exist.
- A hash issued with older parameters is rewritten on the next good password,
  so raising the cost reaches the rows that already exist.
- Signing out is one DELETE and is idempotent: the command answers at once, and
  a machine with no session still reports signed out. The profile row, lists,
  favorites and downloads stay where they are.
- A relaunch *during* signup loses the in-memory pending signup (name, email
  and password hash), so the gate starts signup again; the next send supersedes
  the old code.

Still slice 3: change-password wired to the stored hash (the profile dialog's
password step is still a local mock) and a file-level `autoResume` opt-in in
`account.conf`; the per-sign-in Remember me checkbox is today's ask-on-launch
control. Password reset is implemented below.

## Forgot password (reset)

`Forgot password?` on the sign-in form opens the reset-request form. It takes
only the email; an unknown or unclaimed address answers the same `code-sent`
notice (`if that address has an account, a code is on its way`) without sending
anything, so the form never says which addresses exist. A claimed address gets
a six-digit code by mail, and the page moves to the reset form (`ResetPasswordView`)
with the address, code, new password and confirmation fields; `Resend code`
obeys the same 60 s cooldown.

Reset codes follow the signup OTP rules in `OtpCode`: 10-minute TTL, 5 wrong
guesses then locked, single-use, new code supersedes old, 60 s resend cooldown,
and the hourly send cap shared with signup rows. The code is stored only as a
salted HMAC, never in the clear. The new password must pass `PasswordPolicy`
(8–128 characters, breach-list check) and is stored as an Argon2id hash through
`PasswordHasher`; a weak password leaves the code unspent and is not counted as
a wrong guess. A successful reset closes any open session and does **not** sign
the user in — the gate returns to sign-in with a `your password has been updated
— sign in with your new password` notice.

The bridge commands are async (`requestPasswordReset` →
`requestConfirmPasswordReset`) and park one outcome drained by
`pollPasswordReset`, sharing the controller's one slot and generation counter
with signup and sign-in.

## Editing the profile

Edit Profile saves through `saveProfile` with
`{ name, username, email, photo, banner }`. The command is synchronous on the
UI thread and answers an `AccountReply` whose `account` is the updated
`AccountView`; the page refreshes the profile and signed-in account from that
reply rather than optimistically rewriting session state. An open `session` on
a claimed row is required, otherwise the reply is `you are not signed in`.

The page validates first, and `AccountService.saveProfile` enforces the same
rules server-side so a direct bridge call cannot store a malformed identity or
oversized media:

| Field | Rule | Error text |
|---|---|---|
| `name` | trimmed, 2–48 characters | `name: enter at least 2 characters` / `name: use at most 48 characters` |
| `username` | trimmed, `^[A-Za-z0-9._]{3,24}$` | `username: use 3-24 letters, numbers, dots or underscores` |
| `email` | trimmed and lowercased, max 254, valid `local@domain.tld` shape | `email: enter a valid email address` |
| `photo` | blank clears to null; otherwise a base64 `data:image/…` URI decoding to at most 2 MiB | `photo: choose an image file` / `photo: the file is not valid base64` / `photo: the image must be under 2 MB` |
| `banner` | blank clears to null; otherwise a base64 `data:image/…` URI up to 2 MiB or `data:video/…` URI up to 8 MiB | `banner: choose an image or video file` / `banner: the clip must be under 8 MB` |

Any failure matches `FetchError.uiMessage` (`field: reason`), leaves the row
untouched, and is shown in the editor's alert line while the dialog stays open.
A successful save closes the editor and shows `Profile updated.`

## Development bypass

Press **Ctrl+Shift+D** on any gate screen — splash, error, signup, code or
sign-in — to open the shell without the password. Plain **F8** works too when
the webview receives it, but macOS maps the bare key to a media function by
default (`com.apple.keyboard.fnState = 0`), so `fn+F8` or the Ctrl+Shift+D combo
is the reliable trigger.

The bypass is page-side only: it writes no `user` or `session` row, so a
relaunch returns to the gate, and Settings → Account → Sign out still ends the
dev session. It exists so a screen behind the gate can be worked on without a
mailbox; it is not a way to skip signup for good.

## Testing without an outside provider

Mailpit is a local SMTP server with a web inbox: the signup code is real, but it
never leaves the machine. This is the way to demo or develop offline.

1. Install and run it. It is one static binary, so the release archive is the
   quickest way; on an older macOS `brew` tries to build it from source (Go,
   LLVM, Rust) and can upgrade unrelated packages on the way.

   ```bash
   mkdir -p ~/.van-gogh/bin
   curl -sSL https://github.com/axllent/mailpit/releases/latest/download/mailpit-darwin-amd64.tar.gz \
     | tar -xz -C ~/.van-gogh/bin mailpit
   ~/.van-gogh/bin/mailpit          # SMTP on :1025, web inbox on :8025
   ```

   On Apple silicon use `mailpit-darwin-arm64`. `brew install mailpit` works too
   where a bottle exists. The defaults are already 1025 and 8025, so no flags
   are needed.

2. Point `mail.conf` at it:

   ```ini
   # ~/.van-gogh/mail.conf
   smtpHost = 127.0.0.1
   smtpPort = 1025
   smtpTls = none
   from = onboarding@localhost
   ```

3. Restart the app, sign up, and open <http://localhost:8025>. The mail with the
   six-digit code is in the inbox.

The flow is unchanged: the same `OtpCode` row, the same 10-minute expiry, the
same five guesses and 60 s cooldown. Only `mail.conf` changed.

A real provider uses the same keys — Gmail with an app password:

```ini
smtpHost = smtp.gmail.com
smtpPort = 587
smtpUser = you@gmail.com
smtpPassword = your-app-password
smtpTls = starttls
from = you@gmail.com
```

**Demo only:** a local sink prints the code in plain text on your machine. Keep
the real mailbox in `mail.conf` and do not ship a file that points at a sink.

## Proof

`mvn test` is fully offline (the sender is faked) and `cd frontend && npm run
verify` covers the page. The real end-to-end proof is one signup mail reaching a
real inbox with a real `mail.conf` — a human step, because it needs the secret.
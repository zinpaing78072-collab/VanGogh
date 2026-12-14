---
title: "Accounts — mail setup and the signup ceremony"
date: 2026-12-08
project: "[[VanGogh]]"
tags: [account, mail, resend, otp, sqlite]
status: current
---

# Accounts — mail setup and the signup ceremony

First run shows an account gate: one profile per machine, confirmed by a
six-digit code mailed through [Resend](https://resend.com). This slice ships
**signup only**; sign-in and logout are slice 3, password reset is slice 4.

## Quick start

1. Create a Resend account at <https://resend.com>.
2. **API Keys → Create API Key**, sending access, and copy the value — Resend
   shows it once.
3. Write it to `~/.van-gogh/mail.conf` (`%USERPROFILE%\.van-gogh\mail.conf` on
   Windows):

   ```ini
   # ~/.van-gogh/mail.conf — never commit this file
   apiKey = re_xxxxxxxxxxxxxxxx
   from = onboarding@resend.dev
   ```

4. Restart the app. There is no in-app mail settings screen and the file is read
   once at startup, so an edit while the app runs changes nothing until the next
   launch.

The key stays on the Java side: no reply contains it. The page sees the outcome
and, when a send fails, the provider's own error text — never the key.

## Config file

`MailConfig` reads `~/.van-gogh/mail.conf`, the same `key=value` shape as
`llm.conf`: `#`/`;` comments, `=` split at the first occurrence, blank values
ignored, CRLF and a UTF-8 BOM tolerated. **Environment variables are not
consulted** — the key typed into the file is the key the sender uses. A missing
file is a normal state, not an error: the config simply has no key.

| File key | Default | Meaning |
|---|---|---|
| `provider` | inferred | `resend` or `smtp`; with no line, a `smtpHost` selects SMTP and anything else is Resend |
| `apiKey` | — | Resend's send-only key |
| `from` | `onboarding@resend.dev` | The sender address; a blank value falls back to the default |
| `smtpHost` | — | SMTP server host; naming one selects the SMTP sender |
| `smtpPort` | `587` | SMTP port (Mailpit's default is 1025) |
| `smtpUser` / `smtpPassword` | — | Optional; when present, SMTP authentication is used |
| `smtpTls` | `starttls` | `starttls`, `ssl` or `none` (a local sink wants `none`) |

## The `onboarding@resend.dev` limit

`onboarding@resend.dev` is Resend's shared test sender and needs no domain, but
Resend will only deliver from it **to the address that owns the Resend
account**. Sign up with that same address, or verify a domain (Resend →
Domains → add the DNS records) and set `from` to an address on it. Anything
else comes back as an HTTP error from Resend, not as a silent success.

## The signup ceremony

The page sends name, email and password to `requestSignUp`; the service mails a
code and parks the pending signup in memory. `VerifyCodeView` posts the six
digits back, and `confirmSignUp` claims the profile row, writes the session and
answers with the profile.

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

That means the sender was built with no key: `mail.conf` is missing, `apiKey` is
blank, or the file could not be read. Create the file as in Quick start, check
the key name is `apiKey` (case-sensitive) and the value is on the same line after
`=`, then relaunch. Tighten permissions with `chmod 600 ~/.van-gogh/mail.conf`.

Other mail failures are rendered from the provider answer:

| Text | Meaning |
|---|---|
| `Resend failed: HTTP 401 …` | The API key is wrong or revoked |
| `Resend failed: HTTP 403 …` | `from` is on an unverified domain, the recipient is not the Resend account's own address while `from` is `onboarding@resend.dev`, or the key lacks sending permission |
| `Resend failed: HTTP 422 …` | Resend rejected the sender or recipient; check `from` and the address typed |
| `mail send failed: …` | The request never completed — no network, DNS, or a timeout |

If the signup form says `that email already has an account`, the one profile row
is already claimed. This slice has no login screen and **a different address will
not work** — the claim check looks at the row, not the address, so every address
answers the same. A relaunch does not reopen the form either: the gate reads no
session and shows "You are signed out". The only recovery is to move
`~/.van-gogh/vangogh.db` aside (which also loses lists and favourites) and
relaunch; otherwise wait for slice 3. Do not hand-edit the row.

## Where the state lives

All persisted account state is in `~/.van-gogh/vangogh.db` (one SQLite file,
WAL mode), migrated by Flyway from `db/migration`:

- `user` — one seeded row with `id = 1`. Signup claims it: `email`,
  `name` and `password_hash` are written once, and a partial unique index on
  `email` enforces one account per address.
- `password_reset` — one row per mailed code: the HMAC hash, `created_at`,
  `expires_at`, `attempts` and `consumed_at`. Signup reuses this table: a *live
  signup code* exists only while `user.email IS NULL`, and slice 4 will reuse it
  for reset codes once the profile is claimed. Spent rows are never deleted —
  they are what the hourly send cap counts.
- `session` — `CHECK (id = 1)`, so it is a switch, not a history: one row means
  logged in, no row means logged out. Signing out deletes it.

## Signing in, signing out, and the session rule

A confirmed signup writes the session row. Settings → Account → **Sign out**
deletes it, and the gate then opens on the sign-in form (email and password).
A relaunch reads the row back and opens straight into the app — there is no
ask-on-launch yet.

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

Still slice 3: ask-on-launch plus the `autoResume` opt-in (`account.conf`),
change-password wired to the stored hash (the profile dialog's password step is
still a local mock), and editing the email. Slice 4 adds password reset.

## Testing without an outside provider

Mailpit is a local SMTP server with a web inbox: the signup code is real, but it
never leaves the machine. This is the way to demo or develop on a network where
Resend is blocked.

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

2. Point `mail.conf` at it. The key can go away entirely:

   ```ini
   # ~/.van-gogh/mail.conf
   provider = smtp
   smtpHost = 127.0.0.1
   smtpPort = 1025
   smtpTls = none
   from = onboarding@resend.dev
   ```

3. Restart the app, sign up, and open <http://localhost:8025>. The mail with the
   six-digit code is in the inbox.

The flow is unchanged: the same `OtpCode` row, the same 10-minute expiry, the
same five guesses and 60 s cooldown. Only `EmailSenders` chose a different
implementation.

The same settings reach a real SMTP provider — for example Gmail with an app
password:

```ini
provider = smtp
smtpHost = smtp.gmail.com
smtpPort = 587
smtpUser = you@gmail.com
smtpPassword = your-app-password
smtpTls = starttls
from = you@gmail.com
```

Gmail prints an app password as four groups of four ("abcd efgh ijkl mnop");
spaces are stripped when the file is read, so either form authenticates. The
account needs 2-Step Verification before it can create one.

A failed SMTP send renders as `mail send failed: …` with the library's message
(connection refused, authentication rejected, and so on). Missing settings still
answer `email is not configured` — a `provider = smtp` line with no
`smtpHost` does not silently fall back to Resend.

**Demo only:** a local sink prints the code in plain text on your machine. Keep
Resend as the real configuration and do not ship a `mail.conf` that points at a
sink.

## Proof

`mvn test` is fully offline (the sender is faked) and `cd frontend && npm run
verify` covers the page. The real end-to-end proof is one signup mail reaching a
real inbox with a real `mail.conf` key — a human step, because it needs the
secret.

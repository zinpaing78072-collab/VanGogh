/**
 * PROTOTYPE-ONLY mock auth.
 *
 * The app has no account service yet (the database keeps one local user row and
 * login is parked). This module stands in for the server so the Edit Profile
 * dialogs can be exercised end to end without pretending to be real:
 *
 * - the fixture password is never stored in plaintext — only its PBKDF2
 *   digest is kept, and the value is written nowhere except a masked input;
 * - OTPs are generated with `crypto.getRandomValues` at request time, expire
 *   after five minutes, allow five attempts and a 45s resend cooldown;
 * - a reset needs an OTP-verified session that expires after ten minutes.
 *
 * A production backend must use Argon2id/bcrypt, an email provider, a real
 * session, and must never return the code in the API response. The demo inbox
 * below is the labelled stand-in for delivery, not auth state.
 */

export const MOCK_OTP_TTL_MS = 5 * 60 * 1000;
export const MOCK_OTP_RESEND_MS = 45 * 1000;
export const MOCK_OTP_MAX_ATTEMPTS = 5;
export const MOCK_RESET_SESSION_MS = 10 * 60 * 1000;

/** Test fixture for the prototype page — not a stored credential. */
const FIXTURE_PASSWORD = "Vangogh!Starry24";
const PBKDF2_ITERATIONS = 150_000;

const OTP_SEND_MS = 360;
const VERIFY_MS = 300;
const CHANGE_MS = 360;
const RESET_MS = 320;

export interface MockAccount {
  name: string;
  username: string;
  email: string;
  createdAt: string;
  status: string;
  photo: string | null;
}

export interface MockProfileChanges {
  name: string;
  username: string;
  email: string;
  photo: string | null;
}

export type OtpRequestResult =
  | {
      ok: true;
      maskedEmail: string;
      expiresAt: number;
      resendAt: number;
      /** The mock inbox, standing in for delivery. */
      inboxCode: string;
    }
  | { ok: false; code: "cooldown"; resendInMs: number; maskedEmail: string; expiresAt: number };

export type OtpVerifyResult =
  | { ok: true }
  | { ok: false; code: "otp_missing" | "otp_expired" | "otp_attempts" }
  | { ok: false; code: "otp_invalid"; attemptsLeft: number };

export type ChangePasswordResult =
  | { ok: true }
  | { ok: false; code: "current_password_invalid" };

export type ResetPasswordResult =
  | { ok: true }
  | { ok: false; code: "session_invalid" };

const encoder = new TextEncoder();

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS },
    key,
    256
  );
  return base64(new Uint8Array(bits));
}

async function digest(value: string): Promise<string> {
  const bits = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return base64(new Uint8Array(bits));
}

function later(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** The masked address shape the prototype uses. */
function maskEmail(email: string): string {
  const [local = "", domain = ""] = String(email).split("@");
  const dot = domain.lastIndexOf(".");
  const tld = dot > -1 ? domain.slice(dot) : "";
  return `${local.charAt(0) || "•"}•••@${domain.charAt(0) || "•"}••••••${tld}`;
}

const account: MockAccount = {
  name: "John",
  username: "john",
  email: "john@example.com",
  createdAt: "2024-03-14T09:21:00Z",
  status: "Active",
  photo: null,
};

let salt = randomBytes(16);
let passwordHash: string | null = null;
let readyPromise: Promise<void> | null = null;

interface PendingOtp {
  hash: string;
  salt: Uint8Array<ArrayBuffer>;
  expiresAt: number;
  attemptsLeft: number;
}

let pendingOtp: PendingOtp | null = null;
let resetSession: { expiresAt: number } | null = null;
let resendNotBefore = 0;

/** Derive the fixture hash once, lazily, so jsdom import stays cheap. */
function ready(): Promise<void> {
  if (passwordHash !== null) return Promise.resolve();
  if (!readyPromise) {
    readyPromise = derive(FIXTURE_PASSWORD, salt).then(
      (hash) => {
        passwordHash = hash;
      },
      (error: unknown) => {
        readyPromise = null;
        throw error;
      }
    );
  }
  return readyPromise;
}

function generateCode(): string {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return String((buffer[0] ?? 0) % 1_000_000).padStart(6, "0");
}

export const mockAuth = {
  ready,

  getFixturePassword(): string {
    return FIXTURE_PASSWORD;
  },

  getAccount(): MockAccount {
    return { ...account };
  },

  timing: {
    otpTtlMs: MOCK_OTP_TTL_MS,
    otpResendMs: MOCK_OTP_RESEND_MS,
    otpMaxAttempts: MOCK_OTP_MAX_ATTEMPTS,
  },

  /** Sync on purpose: the store owns the identity and there is no network. */
  updateProfile(changes: MockProfileChanges): MockAccount {
    account.name = changes.name;
    account.username = changes.username;
    account.email = changes.email;
    account.photo = changes.photo;
    return { ...account };
  },

  async verifyCurrentPassword(password: string): Promise<boolean> {
    await ready();
    const hash = await derive(password, salt);
    return constantTimeEqual(hash, passwordHash ?? "");
  },

  async changePassword(
    currentPassword: string,
    newPassword: string
  ): Promise<ChangePasswordResult> {
    await ready();
    const hash = await derive(currentPassword, salt);
    if (!constantTimeEqual(hash, passwordHash ?? "")) {
      return { ok: false, code: "current_password_invalid" };
    }
    await later(CHANGE_MS);
    const nextSalt = randomBytes(16);
    const nextHash = await derive(newPassword, nextSalt);
    salt = nextSalt;
    passwordHash = nextHash;
    return { ok: true };
  },

  async requestOtp(): Promise<OtpRequestResult> {
    const now = Date.now();
    if (pendingOtp && now < resendNotBefore) {
      return {
        ok: false,
        code: "cooldown",
        resendInMs: resendNotBefore - now,
        maskedEmail: maskEmail(account.email),
        expiresAt: pendingOtp.expiresAt,
      };
    }
    const code = generateCode();
    const otpSalt = randomBytes(12);
    await later(OTP_SEND_MS);
    const hash = await digest(`${code}:${base64(otpSalt)}`);
    const issuedAt = Date.now();
    pendingOtp = {
      hash,
      salt: otpSalt,
      expiresAt: issuedAt + MOCK_OTP_TTL_MS,
      attemptsLeft: MOCK_OTP_MAX_ATTEMPTS,
    };
    resendNotBefore = issuedAt + MOCK_OTP_RESEND_MS;
    return {
      ok: true,
      maskedEmail: maskEmail(account.email),
      expiresAt: pendingOtp.expiresAt,
      resendAt: resendNotBefore,
      inboxCode: code,
    };
  },

  async verifyOtp(code: string): Promise<OtpVerifyResult> {
    await later(VERIFY_MS);
    if (!pendingOtp) return { ok: false, code: "otp_missing" };
    if (Date.now() > pendingOtp.expiresAt) {
      pendingOtp = null;
      return { ok: false, code: "otp_expired" };
    }
    if (pendingOtp.attemptsLeft <= 0) {
      pendingOtp = null;
      return { ok: false, code: "otp_attempts" };
    }
    const hash = await digest(`${code}:${base64(pendingOtp.salt)}`);
    if (!constantTimeEqual(hash, pendingOtp.hash)) {
      pendingOtp.attemptsLeft -= 1;
      return { ok: false, code: "otp_invalid", attemptsLeft: pendingOtp.attemptsLeft };
    }
    resetSession = { expiresAt: Date.now() + MOCK_RESET_SESSION_MS };
    pendingOtp = null;
    return { ok: true };
  },

  async resetPassword(newPassword: string): Promise<ResetPasswordResult> {
    await later(RESET_MS);
    if (!resetSession || Date.now() > resetSession.expiresAt) {
      return { ok: false, code: "session_invalid" };
    }
    resetSession = null;
    const nextSalt = randomBytes(16);
    const nextHash = await derive(newPassword, nextSalt);
    salt = nextSalt;
    passwordHash = nextHash;
    return { ok: true };
  },

  /** Test seam: put the mock backend back to its fixture state. */
  reset(): void {
    account.name = "John";
    account.username = "john";
    account.email = "john@example.com";
    account.createdAt = "2024-03-14T09:21:00Z";
    account.status = "Active";
    account.photo = null;
    salt = randomBytes(16);
    passwordHash = null;
    readyPromise = null;
    pendingOtp = null;
    resetSession = null;
    resendNotBefore = 0;
  },
};

/**
 * Profile form rules and formatting.
 *
 * The backend `saveProfile` command re-runs the same rules server-side:
 * `AccountService.validProfileName/Username/Email` pin these bounds and
 * patterns so a direct bridge call cannot store a malformed identity. Nothing
 * here touches storage.
 */

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const USERNAME_PATTERN = /^[a-z0-9._]{3,24}$/i;

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 48;
export const PASSWORD_MIN = 10;

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function isValidUsername(value: string): boolean {
  return USERNAME_PATTERN.test(value.trim());
}

/** `created_at` → "March 14, 2024". Never falls back to today's date. */
export function formatMemberDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/**
 * The prototype's masked address shape: first character of each part, fixed
 * fill, and the real TLD so the user can still recognise the domain.
 */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = String(email).split("@");
  const dot = domain.lastIndexOf(".");
  const tld = dot > -1 ? domain.slice(dot) : "";
  return `${local.charAt(0) || "•"}•••@${domain.charAt(0) || "•"}••••••${tld}`;
}

export type StrengthTone = "weak" | "fair" | "good" | "strong";

export interface PasswordReview {
  rules: {
    length: boolean;
    case: boolean;
    digit: boolean;
    symbol: boolean;
  };
  /** How many of the four rules pass. */
  met: number;
  /** A password needs the length rule plus two more. */
  acceptable: boolean;
  label: "Enter a password" | "Weak" | "Fair" | "Good" | "Strong";
  tone: StrengthTone | "empty";
}

export function reviewPassword(value: string): PasswordReview {
  const rules = {
    length: value.length >= PASSWORD_MIN,
    case: /[a-z]/.test(value) && /[A-Z]/.test(value),
    digit: /[0-9]/.test(value),
    symbol: /[^A-Za-z0-9]/.test(value),
  };
  const met = [rules.length, rules.case, rules.digit, rules.symbol].filter(Boolean).length;
  const tone: StrengthTone | "empty" =
    value === "" ? "empty" : met <= 1 ? "weak" : met === 2 ? "fair" : met === 3 ? "good" : "strong";
  const label =
    value === ""
      ? "Enter a password"
      : met <= 1
        ? "Weak"
        : met === 2
          ? "Fair"
          : met === 3
            ? "Good"
            : "Strong";
  return { rules, met, acceptable: rules.length && met >= 3, label, tone };
}

export function displayNameProblem(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length < DISPLAY_NAME_MIN) return "Enter at least 2 characters.";
  if (trimmed.length > DISPLAY_NAME_MAX) return "Use at most 48 characters.";
  return null;
}

export function usernameProblem(value: string): string | null {
  if (!isValidUsername(value)) return "Use 3–24 letters, numbers, dots or underscores.";
  return null;
}

export function emailProblem(value: string): string | null {
  if (!isValidEmail(value)) return "Enter a valid email address.";
  return null;
}

export function newPasswordProblem(value: string): string | null {
  if (value === "") return "Enter a new password.";
  if (!reviewPassword(value).acceptable) {
    return "Use 10+ characters with upper/lower case, plus a number or symbol.";
  }
  return null;
}

export function confirmationProblem(password: string, confirm: string): string | null {
  if (confirm === "") return "Re-enter the new password.";
  if (password !== confirm) return "The passwords do not match.";
  return null;
}

/** The ceiling for an avatar/photo data URI stored by the profile row. */
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;

/** A cover clip is a short, muted loop, so it gets a larger stored cap. */
export const VIDEO_MAX_BYTES = 8 * 1024 * 1024;

/** Covers and previews tell a clip from a photo by the data URI's MIME type. */
export function isVideoBanner(src: string | null | undefined): boolean {
  return typeof src === "string" && src.startsWith("data:video/");
}

function readDataUri(
  file: File,
  kind: "image" | "video",
  maxBytes: number,
  notify: (message: string) => void,
  onLoad: (dataUri: string) => void
): void {
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    notify(`The ${kind} must be under ${mb} MB.`);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === "string") onLoad(reader.result);
  };
  reader.onerror = () => notify(`That ${kind} could not be read.`);
  reader.readAsDataURL(file);
}

/**
 * Read one picked image into a data URI. The avatar and the cover photo share
 * this path on purpose — two copies of the type/size rules drift apart.
 */
export function readImageFile(
  file: File | undefined,
  notify: (message: string) => void,
  onLoad: (dataUri: string) => void,
  maxBytes: number = IMAGE_MAX_BYTES
): void {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    notify("Choose an image file.");
    return;
  }
  readDataUri(file, "image", maxBytes, notify, onLoad);
}

/**
 * Read a picked cover into a data URI. A cover may be a photo or a short
 * clip; Save sends the URI to the backend profile row with the rest of the
 * editor fields.
 */
export function readBannerFile(
  file: File | undefined,
  notify: (message: string) => void,
  onLoad: (dataUri: string) => void
): void {
  if (!file) return;
  if (file.type.startsWith("video/")) {
    readDataUri(file, "video", VIDEO_MAX_BYTES, notify, onLoad);
    return;
  }
  if (file.type.startsWith("image/")) {
    readDataUri(file, "image", IMAGE_MAX_BYTES, notify, onLoad);
    return;
  }
  notify("Choose an image or video file.");
}

/** Seconds → "04:59", for the OTP countdowns. */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

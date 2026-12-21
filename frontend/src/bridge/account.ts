import { invoke } from "./bridge";
import type { AccountReply } from "./types";

/**
 * The account gate's commands, one typed call each.
 *
 * Java side: vangogh/controller/AccountController.java. `loadAccount` is a
 * synchronous read on the UI thread; each request starts IO-pool work and
 * answers with a generation the page drains through `pollSignUp` until the
 * status is something other than "pending".
 */

/** The gate's screen: signed in, signup, signed out, or one error line. */
export function loadAccount(): Promise<AccountReply> {
  return invoke("loadAccount", {});
}

/** Validates the form and mails a code; the reply is the poll generation. */
export function requestSignUp(
  email: string,
  password: string,
  name: string
): Promise<number> {
  return invoke("requestSignUp", { email, password, name });
}

/** Sends another code for the parked signup; the reply is the poll generation. */
export function requestResendSignUpCode(): Promise<number> {
  return invoke("requestResendSignUpCode", {});
}

/** Redeems the mailed code; the reply is the poll generation. */
export function requestConfirmSignUp(code: string): Promise<number> {
  return invoke("requestConfirmSignUp", { code });
}

/**
 * Checks the password and opens the session; the reply is the poll generation.
 * `remember` false keeps the row for this run only, so the next launch asks
 * for the password again.
 */
export function requestSignIn(
  email: string,
  password: string,
  remember: boolean
): Promise<number> {
  return invoke("requestSignIn", { email, password, remember });
}

/** Drains the sign-in slot; the same one slot and generation as signup. */
export function pollSignIn(generation: number): Promise<AccountReply> {
  return invoke("pollSignIn", { generation });
}

/** Mails a reset code to a claimed address; the reply is the poll generation. */
export function requestPasswordReset(email: string): Promise<number> {
  return invoke("requestPasswordReset", { email });
}

/** Redeems the reset code and writes the new password. */
export function requestConfirmPasswordReset(
  email: string,
  code: string,
  password: string
): Promise<number> {
  return invoke("requestConfirmPasswordReset", { email, code, password });
}

/** Drains the reset slot; the same one slot and generation as signup. */
export function pollPasswordReset(generation: number): Promise<AccountReply> {
  return invoke("pollPasswordReset", { generation });
}

/**
 * Ends the session. One DELETE on the Java side, so it answers at once instead
 * of parking a generation.
 */
export function requestSignOut(): Promise<AccountReply> {
  return invoke("requestSignOut", {});
}

/** Drains the signup slot; "pending" means the worker has not parked yet. */
export function pollSignUp(generation: number): Promise<AccountReply> {
  return invoke("pollSignUp", { generation });
}

/**
 * Saves the profile editor's identity and media. One SQLite update on the Java
 * side (no network or hashing), so it answers synchronously with ok/error.
 */
export function saveProfile(
  name: string,
  username: string,
  email: string,
  photo: string | null,
  banner: string | null
): Promise<AccountReply> {
  return invoke("saveProfile", { name, username, email, photo, banner });
}

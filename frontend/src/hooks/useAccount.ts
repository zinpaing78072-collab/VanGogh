import { useEffect } from "react";
import {
  loadAccount as loadAccountCommand,
  pollPasswordReset,
  pollSignIn,
  pollSignUp,
  requestConfirmPasswordReset,
  requestConfirmSignUp,
  requestPasswordReset,
  requestResendSignUpCode,
  requestSignIn,
  requestSignOut,
  requestSignUp,
} from "../bridge/account";
import { bridgeReady } from "../bridge/bridge";
import {
  accountBackToSignIn,
  accountBackToSignUp,
  accountConfirmed,
  accountNotice,
  accountPasswordReset,
  accountResetCodeSent,
  accountSignedOut,
  accountSignUpSent,
  failAccount,
  finishAccountLoad,
  startAccountBusy,
  startAccountLoad,
} from "../app/actions";
import type { AccountReply } from "../bridge/types";
import { messageOf } from "../lib/format";

/**
 * The account gate's lifecycle: one launch read, then the signup ceremony.
 *
 * The async commands all follow the same shape as `useContent`: a kickoff
 * returns a generation at once, and the drain polls `pollSignUp` until the
 * slot parks something other than `pending`. The request and the drain share
 * one 100 ms cadence.
 *
 * `operationSeq` is the supersede guard. A confirm reply that lands after the
 * user pressed Back, or a signup reply after a second submit, must not repaint
 * the screen the user already left.
 */

const POLL_MS = 100;

const BRIDGE_NOT_READY =
  "The app bridge is not ready yet. Please wait a moment and try again.";

let operationSeq = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function failed(error: unknown): string {
  return "Could not reach the account service: " + messageOf(error);
}

function loadFailed(error: string): void {
  finishAccountLoad({ status: "error", error, account: null, notice: null });
}

/**
 * Drain the one signup slot until it parks. Returns null when a newer
 * operation superseded this one or the poll itself failed (the failure is
 * already painted on the active form).
 */
async function drain(
  generation: number,
  seq: number,
  poll: (generation: number) => Promise<AccountReply> = pollSignUp
): Promise<AccountReply | null> {
  while (seq === operationSeq) {
    let reply: AccountReply;
    try {
      reply = await poll(generation);
    } catch (error) {
      if (seq === operationSeq) failAccount(failed(error));
      return null;
    }
    if (seq !== operationSeq) return null;
    if (reply.status !== "pending") return reply;
    await sleep(POLL_MS);
  }
  return null;
}

/** The gate's first read, and the error card's Retry. */
export async function loadAccount(): Promise<void> {
  const seq = ++operationSeq;
  startAccountLoad();

  if (!bridgeReady()) {
    loadFailed(BRIDGE_NOT_READY);
    return;
  }

  try {
    const reply = await loadAccountCommand();
    if (seq !== operationSeq) return;
    finishAccountLoad(reply);
  } catch (error) {
    if (seq !== operationSeq) return;
    loadFailed(failed(error));
  }
}

/** The signup form: validate, mail a code, and move to the code screen. */
export async function submitSignUp(
  email: string,
  password: string,
  name: string
): Promise<void> {
  const seq = ++operationSeq;
  startAccountBusy();

  if (!bridgeReady()) {
    failAccount(BRIDGE_NOT_READY);
    return;
  }

  try {
    const generation = await requestSignUp(email, password, name);
    if (seq !== operationSeq) return;

    const reply = await drain(generation, seq);
    if (!reply) return;

    if (reply.status === "code-sent") {
      accountSignUpSent(email, reply.notice ?? "");
    } else {
      failAccount(reply.error || "Could not send the code.");
    }
  } catch (error) {
    if (seq === operationSeq) failAccount(failed(error));
  }
}

/**
 * The code screen's Resend: another mail for the same parked signup. Answers
 * `true` only when a code was actually sent, so the page starts its cooldown on
 * a real send rather than on the click.
 */
export async function submitResend(): Promise<boolean> {
  const seq = ++operationSeq;
  startAccountBusy();

  if (!bridgeReady()) {
    failAccount(BRIDGE_NOT_READY);
    return false;
  }

  try {
    const generation = await requestResendSignUpCode();
    if (seq !== operationSeq) return false;

    const reply = await drain(generation, seq);
    if (!reply) return false;

    if (reply.status === "code-sent") {
      accountNotice(reply.notice || "check your inbox for the code");
      return true;
    }
    failAccount(reply.error || "Could not send another code.");
    return false;
  } catch (error) {
    if (seq === operationSeq) failAccount(failed(error));
    return false;
  }
}

/** The code screen's submit: redeem the mailed code and open the shell. */
export async function submitCode(code: string): Promise<void> {
  const seq = ++operationSeq;
  startAccountBusy();

  if (!bridgeReady()) {
    failAccount(BRIDGE_NOT_READY);
    return;
  }

  try {
    const generation = await requestConfirmSignUp(code);
    if (seq !== operationSeq) return;

    const reply = await drain(generation, seq);
    if (!reply) return;

    if (reply.status === "ok" && reply.account) {
      accountConfirmed(reply.account);
    } else if (reply.status === "ok") {
      // The service said yes but carried no profile: a contract slip, not a
      // wrong code. Say so, like `finishAccountLoad` does.
      failAccount("The account reply carried no user.");
    } else {
      failAccount(reply.error || "That code is not right.");
    }
  } catch (error) {
    if (seq === operationSeq) failAccount(failed(error));
  }
}

/**
 * The sign-in form: check the password and open the session. A refusal keeps
 * the screen and the fields, exactly like the signup form's own errors.
 */
export async function submitSignIn(
  email: string,
  password: string,
  remember: boolean
): Promise<void> {
  const seq = ++operationSeq;
  startAccountBusy();

  if (!bridgeReady()) {
    failAccount(BRIDGE_NOT_READY);
    return;
  }

  try {
    const generation = await requestSignIn(email, password, remember);
    if (seq !== operationSeq) return;

    const reply = await drain(generation, seq, pollSignIn);
    if (!reply) return;

    if (reply.status === "ok" && reply.account) {
      accountConfirmed(reply.account);
    } else if (reply.status === "ok") {
      failAccount("The account reply carried no user.");
    } else {
      failAccount(reply.error || "That email or password is not right.");
    }
  } catch (error) {
    if (seq === operationSeq) failAccount(failed(error));
  }
}

/**
 * The forgot-password form: mail a reset code and move to the reset screen.
 * Returns true only when the request was accepted, so the reset screen's
 * Resend button starts its cooldown on a real send.
 */
export async function submitPasswordResetRequest(email: string): Promise<boolean> {
  const seq = ++operationSeq;
  startAccountBusy();

  if (!bridgeReady()) {
    failAccount(BRIDGE_NOT_READY);
    return false;
  }

  try {
    const generation = await requestPasswordReset(email);
    if (seq !== operationSeq) return false;

    const reply = await drain(generation, seq, pollPasswordReset);
    if (!reply) return false;

    if (reply.status === "code-sent") {
      accountResetCodeSent(
        email,
        reply.notice || "if that address has an account, a code is on its way"
      );
      return true;
    }
    failAccount(reply.error || "Could not send the code.");
    return false;
  } catch (error) {
    if (seq === operationSeq) failAccount(failed(error));
    return false;
  }
}

/**
 * The reset form: redeem the mailed code and write the new password. Success
 * returns to sign-in with the confirmation notice; a refusal keeps the form.
 */
export async function submitPasswordReset(
  email: string,
  code: string,
  password: string
): Promise<void> {
  const seq = ++operationSeq;
  startAccountBusy();

  if (!bridgeReady()) {
    failAccount(BRIDGE_NOT_READY);
    return;
  }

  try {
    const generation = await requestConfirmPasswordReset(email, code, password);
    if (seq !== operationSeq) return;

    const reply = await drain(generation, seq, pollPasswordReset);
    if (!reply) return;

    if (reply.status === "ok") {
      accountPasswordReset(
        reply.notice || "your password has been updated — sign in with your new password"
      );
    } else {
      failAccount(reply.error || "Could not reset the password.");
    }
  } catch (error) {
    if (seq === operationSeq) failAccount(failed(error));
  }
}

/**
 * Settings' Sign out: close the session and put the gate back on the sign-in
 * form. The Java command answers synchronously — one DELETE, no drain — so this
 * borrows the same busy flag and error line as the forms.
 */
export async function signOut(): Promise<void> {
  const seq = ++operationSeq;
  startAccountBusy();

  if (!bridgeReady()) {
    failAccount(BRIDGE_NOT_READY);
    return;
  }

  try {
    const reply = await requestSignOut();
    if (seq !== operationSeq) return;

    if (reply.status === "signed-out") {
      accountSignedOut();
    } else {
      failAccount(reply.error || "Could not sign out.");
    }
  } catch (error) {
    if (seq === operationSeq) failAccount(failed(error));
  }
}

/**
 * Development shortcut: open the shell without the sign-in ceremony. It is a
 * page-side identity only — nothing is written to `user` or `session`, so the
 * next launch reads the real account back. The sequence bump discards a launch
 * read or form submit still in flight, exactly like {@link backToSignUp}.
 */
export function devBypass(): void {
  operationSeq += 1;
  accountConfirmed({
    id: 1,
    name: "Dev",
    email: "dev@localhost",
    createdAt: Math.floor(Date.now() / 1000),
    username: "dev",
    photo: null,
    banner: null,
  });
}

/**
 * Back from the code screen: drop the page's copy of the pending address and
 * supersede any confirm still in flight. The Java-side pending signup is
 * replaced by the next `requestSignUp`; there is no `clearPending` command.
 */
export function backToSignUp(): void {
  operationSeq += 1;
  accountBackToSignUp();
}

/**
 * Back from the forgot / reset screens: drop the pending address and supersede
 * any reset request or confirmation still in flight.
 */
export function backToSignIn(): void {
  operationSeq += 1;
  accountBackToSignIn();
}

/**
 * Sign in's "Don't have an account? Sign up" link: open the first-run form and
 * supersede any sign-in request still in flight.
 */
export function goToSignUp(): void {
  operationSeq += 1;
  accountBackToSignUp();
}

/** App runs this once. Nothing else mounts until the read says signed in. */
export function useAccount(): void {
  useEffect(() => {
    void loadAccount();
  }, []);
}

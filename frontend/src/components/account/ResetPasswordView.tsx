import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useStore } from "../../app/store";
import {
  backToSignIn,
  submitPasswordReset,
  submitPasswordResetRequest,
} from "../../hooks/useAccount";

/** The same 60 s floor the signup code screen mirrors. */
const RESEND_COOLDOWN_SECONDS = 60;

/**
 * The reset code screen: enter the mailed code and the new password. The code
 * and both passwords stay uncontrolled so a refusal keeps what was typed; the
 * policy itself lives in Java and answers its own message.
 */
export function ResetPasswordView() {
  const email = useStore((state) => state.account.pendingEmail);
  const busy = useStore((state) => state.account.busy);
  const storeError = useStore((state) => state.account.error);
  const notice = useStore((state) => state.account.notice);
  const [localError, setLocalError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (seconds === 0) return;
    const timer = window.setTimeout(() => setSeconds((current) => current - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  const error = localError ?? storeError;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    const code = (codeRef.current?.value ?? "").trim();
    const password = passwordRef.current?.value ?? "";
    const confirm = confirmRef.current?.value ?? "";

    if (!/^\d{6}$/.test(code)) {
      setLocalError("Enter the six-digit code.");
      return;
    }
    if (password === "") {
      setLocalError("Enter a new password.");
      return;
    }
    if (password !== confirm) {
      setLocalError("The passwords do not match.");
      return;
    }

    setLocalError(null);
    void submitPasswordReset(email, code, password);
  };

  const resend = () => {
    if (busy || seconds > 0 || !email) return;
    setLocalError(null);
    // Like the signup code screen: the cooldown starts on a real send.
    void submitPasswordResetRequest(email).then((sent) => {
      if (sent) setSeconds(RESEND_COOLDOWN_SECONDS);
    });
  };

  return (
    <form className="account-form" id="resetForm" noValidate onSubmit={submit}>
      <header className="account-head">
        <h1 className="account-title" id="accountTitle">
          Set a new password
        </h1>
        <p className="account-sub">
          Reset code sent to <strong>{email || "your email address"}</strong>.
        </p>
      </header>

      <div className="account-field">
        <label className="account-label" htmlFor="resetCode">
          Six-digit code
        </label>
        <input
          className="account-input account-code"
          id="resetCode"
          name="code"
          type="text"
          inputMode="numeric"
          maxLength={6}
          autoComplete="one-time-code"
          pattern="[0-9]*"
          ref={codeRef}
          placeholder="000000"
          autoFocus
        />
      </div>

      <div className="account-field">
        <label className="account-label" htmlFor="resetPassword">
          New password
        </label>
        <input
          className="account-input"
          id="resetPassword"
          name="password"
          type="password"
          autoComplete="new-password"
          ref={passwordRef}
        />
      </div>

      <div className="account-field">
        <label className="account-label" htmlFor="resetConfirm">
          Confirm new password
        </label>
        <input
          className="account-input"
          id="resetConfirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          ref={confirmRef}
        />
      </div>

      <p
        className={notice ? "account-line is-notice" : "account-line"}
        id="resetNotice"
        role="status"
        aria-live="polite"
      >
        {notice}
      </p>

      <p
        className={error ? "account-line is-error" : "account-line"}
        id="resetError"
        role="status"
        aria-live="polite"
      >
        {error ?? ""}
      </p>

      <div className="account-actions">
        <button
          type="submit"
          className="account-btn primary"
          id="resetSubmit"
          disabled={busy}
        >
          {busy ? "Resetting…" : "Reset password"}
        </button>
        <button
          type="button"
          className="account-btn"
          id="resetResend"
          disabled={busy || seconds > 0}
          onClick={resend}
        >
          {seconds > 0 ? `Resend in ${seconds}s` : "Resend code"}
        </button>
      </div>

      <div className="account-foot">
        <button
          type="button"
          className="account-link"
          id="resetBack"
          onClick={backToSignIn}
        >
          Back to sign in
        </button>
      </div>
    </form>
  );
}

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useStore } from "../../app/store";
import { backToSignUp, submitCode, submitResend } from "../../hooks/useAccount";

/** Ruling 11's resend floor; the Java service owns the real cap. */
const RESEND_COOLDOWN_SECONDS = 60;

/**
 * The mailed-code screen. The field is uncontrolled so a wrong code keeps
 * exactly what the user typed; the error sits under it and the form stays put.
 *
 * The resend countdown starts when a send succeeds, not when Resend is pressed:
 * it is the page's copy of the 60 s floor, and a failed send must leave the
 * button pressable.
 */
export function VerifyCodeView() {
  const email = useStore((state) => state.account.pendingEmail);
  const busy = useStore((state) => state.account.busy);
  const storeError = useStore((state) => state.account.error);
  const notice = useStore((state) => state.account.notice);
  const [localError, setLocalError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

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
    if (code.length !== 6) {
      setLocalError("Enter the six-digit code.");
      return;
    }

    setLocalError(null);
    void submitCode(code);
  };

  const resend = () => {
    if (busy || seconds > 0) return;
    setLocalError(null);
    // The cooldown starts on a real send, not on the click: a failed resend
    // must leave the button pressable.
    void submitResend().then((sent) => {
      if (sent) setSeconds(RESEND_COOLDOWN_SECONDS);
    });
  };

  return (
    <form className="account-form" id="verifyForm" noValidate onSubmit={submit}>
      <header className="account-head">
        <p className="account-eyebrow">Van Gogh</p>
        <h1 className="account-title" id="accountTitle">
          Check your inbox
        </h1>
        <p className="account-sub">
          We sent a six-digit code to <strong>{email || "your email address"}</strong>.
        </p>
      </header>

      <div className="account-field">
        <label className="account-label" htmlFor="signupCode">
          Six-digit code
        </label>
        <input
          className="account-input account-code"
          id="signupCode"
          name="code"
          type="text"
          inputMode="numeric"
          maxLength={6}
          autoComplete="one-time-code"
          pattern="[0-9]*"
          ref={codeRef}
          placeholder="000000"
          autoFocus
          aria-describedby="signupCodeHint signupCodeLine"
        />
        <p className="account-hint" id="signupCodeHint">
          The code expires ten minutes after it is sent.
        </p>
      </div>

      <p
        className={notice ? "account-line is-notice" : "account-line"}
        id="accountNotice"
        role="status"
        aria-live="polite"
      >
        {notice}
      </p>

      <p
        className={error ? "account-line is-error" : "account-line"}
        id="signupCodeLine"
        role="status"
        aria-live="polite"
      >
        {error ?? ""}
      </p>

      <div className="account-actions">
        <button
          type="submit"
          className="account-btn primary"
          id="signupConfirm"
          disabled={busy}
        >
          {busy ? "Checking…" : "Confirm code"}
        </button>
        <button
          type="button"
          className="account-btn"
          id="signupResend"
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
          id="signupBack"
          onClick={backToSignUp}
        >
          Back to signup
        </button>
      </div>
    </form>
  );
}

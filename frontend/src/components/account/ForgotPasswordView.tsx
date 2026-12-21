import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useStore } from "../../app/store";
import { backToSignIn, submitPasswordResetRequest } from "../../hooks/useAccount";
import { isValidEmail } from "../../lib/profile";

/**
 * Forgot your password?: the reset request. The address is uncontrolled like
 * the other gate fields; the code screen follows when the request is accepted.
 * An unknown address gets the same notice, so this form never reveals which
 * emails have accounts.
 */
export function ForgotPasswordView() {
  const busy = useStore((state) => state.account.busy);
  const storeError = useStore((state) => state.account.error);
  const [localError, setLocalError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const error = localError ?? storeError;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    const email = (emailRef.current?.value ?? "").trim();
    if (!isValidEmail(email)) {
      setLocalError("Enter a valid email address.");
      return;
    }

    setLocalError(null);
    void submitPasswordResetRequest(email);
  };

  return (
    <form className="account-form" id="forgotForm" noValidate onSubmit={submit}>
      <header className="account-head">
        <h1 className="account-title" id="accountTitle">
          Forgot your password?
        </h1>
        <p className="account-sub">
          Enter the email linked to your account and we&apos;ll send a six-digit
          reset code.
        </p>
      </header>

      <div className="account-field">
        <label className="account-label" htmlFor="forgotEmail">
          Email
        </label>
        <input
          className="account-input"
          id="forgotEmail"
          name="email"
          type="email"
          inputMode="email"
          ref={emailRef}
          autoComplete="email"
          placeholder="you@example.com"
          spellCheck={false}
          autoFocus
        />
      </div>

      <p
        className={error ? "account-line is-error" : "account-line"}
        id="forgotError"
        role="status"
        aria-live="polite"
      >
        {error ?? ""}
      </p>

      <div className="account-actions">
        <button
          type="submit"
          className="account-btn primary"
          id="forgotSubmit"
          disabled={busy}
        >
          {busy ? "Sending…" : "Send reset code"}
        </button>
      </div>

      <div className="account-foot">
        <button
          type="button"
          className="account-link"
          id="forgotBack"
          onClick={backToSignIn}
        >
          Back to sign in
        </button>
      </div>
    </form>
  );
}

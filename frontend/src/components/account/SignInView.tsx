import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useStore } from "../../app/store";
import { accountForgotPassword } from "../../app/actions";
import { goToSignUp, submitSignIn } from "../../hooks/useAccount";
import { isValidEmail } from "../../lib/profile";

/**
 * A claimed profile with no session: the way back in. Same shape as
 * {@link SignUpView} — uncontrolled fields read at submit, because the preview
 * harness assigns `.value` and dispatches `input` in one task.
 *
 * A refusal keeps both fields and the email, so a typo costs one keystroke. The
 * Java side answers the same message for a wrong password and an unknown
 * address, and this view does not add to it.
 *
 * "Remember me" decides whether the next launch reads the session row back or
 * asks for the password again; backing the form with the prototype's habit of
 * saving only the address would promise nothing. Forgot password? opens the
 * reset-request form and mails a six-digit code. Sign up opens the first-run
 * form for anyone with no profile on this machine yet.
 */
export function SignInView() {
  const busy = useStore((state) => state.account.busy);
  const storeError = useStore((state) => state.account.error);
  const notice = useStore((state) => state.account.notice);
  const [localError, setLocalError] = useState<string | null>(null);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const rememberRef = useRef<HTMLInputElement>(null);

  const error = localError ?? storeError;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    const email = (emailRef.current?.value ?? "").trim();
    const password = passwordRef.current?.value ?? "";
    const remember = rememberRef.current?.checked ?? false;

    if (!isValidEmail(email)) {
      setLocalError("Enter a valid email address.");
      return;
    }
    if (password === "") {
      setLocalError("Enter your password.");
      return;
    }

    setLocalError(null);
    void submitSignIn(email, password, remember);
  };

  return (
    <form className="account-form" id="signinForm" noValidate onSubmit={submit}>
      <header className="account-head">
        <h1 className="account-title" id="accountTitle">
          Welcome back
        </h1>
      </header>

      <div className="account-field">
        <label className="account-label" htmlFor="signinEmail">
          Email
        </label>
        <input
          className="account-input"
          id="signinEmail"
          name="email"
          type="email"
          inputMode="email"
          ref={emailRef}
          autoComplete="email"
          placeholder="you@example.com"
          spellCheck={false}
        />
      </div>

      <div className="account-field">
        <label className="account-label" htmlFor="signinPassword">
          Password
        </label>
        <input
          className="account-input"
          id="signinPassword"
          name="password"
          type="password"
          ref={passwordRef}
          autoComplete="current-password"
        />
      </div>

      <div className="account-row">
        <label className="account-check" htmlFor="signinRemember">
          <input
            id="signinRemember"
            name="remember"
            type="checkbox"
            ref={rememberRef}
          />
          <span>Remember me</span>
        </label>
        <button
          type="button"
          className="account-link"
          id="signinForgot"
          disabled={busy}
          onClick={() => accountForgotPassword()}
        >
          Forgot password?
        </button>
      </div>

      <p
        className={notice ? "account-line is-notice" : "account-line"}
        id="signinNotice"
        role="status"
        aria-live="polite"
      >
        {notice}
      </p>

      <p
        className={error ? "account-line is-error" : "account-line"}
        id="signinError"
        role="status"
        aria-live="polite"
      >
        {error ?? ""}
      </p>

      <div className="account-actions">
        <button
          type="submit"
          className="account-btn primary"
          id="signinSubmit"
          disabled={busy}
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </div>

      <div className="account-foot">
        <p className="account-switch">
          Don&apos;t have an account?{" "}
          <button
            type="button"
            className="account-link"
            id="signinSignUp"
            disabled={busy}
            onClick={goToSignUp}
          >
            Sign up
          </button>
        </p>
      </div>
    </form>
  );
}

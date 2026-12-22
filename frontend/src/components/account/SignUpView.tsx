import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useStore } from "../../app/store";
import { backToSignIn, submitSignUp } from "../../hooks/useAccount";
import { isValidEmail } from "../../lib/profile";

/**
 * First run: name, email and password. The inputs are uncontrolled (read the
 * live DOM at submit), exactly like Settings — the preview harness assigns
 * `.value` and dispatches `input` in the same task, which a controlled field
 * would hand to the handler one render late.
 *
 * Only the email shape is checked here. The password policy belongs to Java:
 * the bridge replies with its own message when the password is refused.
 */
export function SignUpView() {
  const busy = useStore((state) => state.account.busy);
  const storeError = useStore((state) => state.account.error);
  const [localError, setLocalError] = useState<string | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const error = localError ?? storeError;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    const name = (nameRef.current?.value ?? "").trim();
    const email = (emailRef.current?.value ?? "").trim();
    const password = passwordRef.current?.value ?? "";

    if (name === "") {
      setLocalError("Enter your name.");
      return;
    }
    if (!isValidEmail(email)) {
      setLocalError("Enter a valid email address.");
      return;
    }
    if (password === "") {
      setLocalError("Enter a password.");
      return;
    }

    setLocalError(null);
    void submitSignUp(email, password, name);
  };

  return (
    <form className="account-form" id="signupForm" noValidate onSubmit={submit}>
      <header className="account-head">
        <h1 className="account-title" id="accountTitle">
          Create your profile
        </h1>
      </header>

      <div className="account-field">
        <label className="account-label" htmlFor="signupName">
          Name
        </label>
        <input
          className="account-input"
          id="signupName"
          name="name"
          type="text"
          ref={nameRef}
          autoComplete="name"
          placeholder="Vincent van Gogh"
          spellCheck={false}
        />
      </div>

      <div className="account-field">
        <label className="account-label" htmlFor="signupEmail">
          Email
        </label>
        <input
          className="account-input"
          id="signupEmail"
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
        <label className="account-label" htmlFor="signupPassword">
          Password
        </label>
        <input
          className="account-input"
          id="signupPassword"
          name="password"
          type="password"
          ref={passwordRef}
          autoComplete="new-password"
        />
      </div>

      <p
        className={error ? "account-line is-error" : "account-line"}
        id="signupError"
        role="status"
        aria-live="polite"
      >
        {error ?? ""}
      </p>

      <div className="account-actions">
        <button
          type="submit"
          className="account-btn primary"
          id="signupSubmit"
          disabled={busy}
        >
          {busy ? "Sending…" : "Send my code"}
        </button>
      </div>

      <div className="account-foot">
        <p className="account-switch">
          Already have an account?{" "}
          <button
            type="button"
            className="account-link"
            id="signupSignIn"
            disabled={busy}
            onClick={backToSignIn}
          >
            Sign in
          </button>
        </p>
      </div>
    </form>
  );
}

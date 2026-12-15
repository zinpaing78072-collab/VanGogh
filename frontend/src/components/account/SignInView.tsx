import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useStore } from "../../app/store";
import { submitSignIn } from "../../hooks/useAccount";
import { isValidEmail } from "../../lib/profile";

/**
 * A claimed profile with no session: the way back in. Same shape as
 * {@link SignUpView} — uncontrolled fields read at submit, because the preview
 * harness assigns `.value` and dispatches `input` in one task.
 *
 * A refusal keeps both fields and the email, so a typo costs one keystroke. The
 * Java side answers the same message for a wrong password and an unknown
 * address, and this view does not add to it.
 */
export function SignInView() {
  const busy = useStore((state) => state.account.busy);
  const storeError = useStore((state) => state.account.error);
  const [localError, setLocalError] = useState<string | null>(null);

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const error = localError ?? storeError;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    const email = (emailRef.current?.value ?? "").trim();
    const password = passwordRef.current?.value ?? "";

    if (!isValidEmail(email)) {
      setLocalError("Enter a valid email address.");
      return;
    }
    if (password === "") {
      setLocalError("Enter your password.");
      return;
    }

    setLocalError(null);
    void submitSignIn(email, password);
  };

  return (
    <form className="account-form" id="signinForm" noValidate onSubmit={submit}>
      <header className="account-head">
        <p className="account-eyebrow">Van Gogh</p>
        <h1 className="account-title" id="accountTitle">
          Welcome back
        </h1>
        <p className="account-sub">
          Sign in to the profile on this Mac. Your lists and favorites stayed here.
        </p>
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
          aria-describedby="signinPasswordHint"
        />
        <p className="account-hint" id="signinPasswordHint">
          Checked on this device; the stored hash never leaves it.
        </p>
      </div>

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
    </form>
  );
}

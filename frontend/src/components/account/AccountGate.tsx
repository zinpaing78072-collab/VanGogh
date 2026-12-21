import { useEffect } from "react";
import { useStore } from "../../app/store";
import { devBypass, loadAccount } from "../../hooks/useAccount";
import { ForgotPasswordView } from "./ForgotPasswordView";
import { ResetPasswordView } from "./ResetPasswordView";
import { SignInView } from "./SignInView";
import { SignUpView } from "./SignUpView";
import { VerifyCodeView } from "./VerifyCodeView";

/**
 * The first screen when no session is signed in: one full-page card over the
 * shared backdrop, with no sidebar and no header. `App` renders this instead
 * of the shell, so none of the shell's hooks mount while the gate is up.
 *
 * The gate owns the frame and the loading/error states; the forms own their
 * fields and messages.
 *
 * The development bypass opens the shell without a password and without
 * touching the database, so the next launch still reads the real session.
 * F8 works when the webview receives it, but macOS maps the bare F-key to a
 * media key by default (`com.apple.keyboard.fnState = 0`), so Ctrl+Shift+D is
 * the reliable trigger. It listens on the window because every gate screen —
 * splash, error, signup, code and sign-in — is covered by the same card.
 */
export function AccountGate() {
  const status = useStore((state) => state.account.status);
  const error = useStore((state) => state.account.error);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const plainF8 =
        event.key === "F8" && !event.altKey && !event.ctrlKey && !event.metaKey;
      const devCombo =
        event.key.toLowerCase() === "d" &&
        event.ctrlKey &&
        event.shiftKey &&
        !event.altKey &&
        !event.metaKey;
      if (!plainF8 && !devCombo) return;
      event.preventDefault();
      devBypass();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (status === "signed-in") return null;

  return (
    <main className="account-gate">
      <div className="account-card" id="accountGate">
        {status === "loading" ? (
          <div className="account-splash" role="status" aria-live="polite">
            <p className="account-splash-line" id="accountLoading">
              Opening your gallery…
            </p>
          </div>
        ) : null}

        {status === "signup" ? <SignUpView /> : null}

        {status === "verify" ? <VerifyCodeView /> : null}

        {status === "signed-out" ? <SignInView /> : null}

        {status === "forgot" ? <ForgotPasswordView /> : null}

        {status === "reset" ? <ResetPasswordView /> : null}

        {status === "error" ? (
          <div className="account-placeholder" id="accountError">
            <header className="account-head">
              <h1 className="account-title">Could not open your account</h1>
            </header>
            <p className="account-line is-error" role="status" aria-live="polite">
              {error ?? "The account could not be read."}
            </p>
            <div className="account-actions">
              <button
                type="button"
                className="account-btn primary"
                id="accountRetry"
                onClick={() => void loadAccount()}
              >
                Retry
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}

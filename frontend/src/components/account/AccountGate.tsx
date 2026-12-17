import { useEffect } from "react";
import { useStore } from "../../app/store";
import { devBypass, loadAccount } from "../../hooks/useAccount";
import { SignInView } from "./SignInView";
import { SignUpView } from "./SignUpView";
import { VerifyCodeView } from "./VerifyCodeView";

/**
 * The first screen when no session is signed in: one full-page card over the
 * shared backdrop, with no sidebar and no header. `App` renders this instead
 * of the shell, so none of the shell's hooks mount while the gate is up.
 *
 * The gate owns the frame and the loading/error states; the three forms own their
 * fields and messages.
 *
 * F8 is the development bypass: it opens the shell without a password and
 * without touching the database, so the next launch still reads the real
 * session. It listens on the window because every gate screen — splash, error,
 * signup, code and sign-in — is covered by the same card.
 */
export function AccountGate() {
  const status = useStore((state) => state.account.status);
  const error = useStore((state) => state.account.error);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "F8" || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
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
            <p className="account-eyebrow">Van Gogh</p>
            <p className="account-splash-line" id="accountLoading">
              Opening your gallery…
            </p>
          </div>
        ) : null}

        {status === "signup" ? <SignUpView /> : null}

        {status === "verify" ? <VerifyCodeView /> : null}

        {status === "signed-out" ? <SignInView /> : null}

        {status === "error" ? (
          <div className="account-placeholder" id="accountError">
            <header className="account-head">
              <p className="account-eyebrow">Van Gogh</p>
              <h1 className="account-title">Could not open your account</h1>
              <p className="account-sub">
                Something went wrong before the app could read your profile.
              </p>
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

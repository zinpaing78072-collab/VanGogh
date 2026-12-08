import { useStore } from "../../app/store";
import { loadAccount } from "../../hooks/useAccount";
import { SignUpView } from "./SignUpView";
import { VerifyCodeView } from "./VerifyCodeView";

/**
 * The first screen when no session is signed in: one full-page card over the
 * shared backdrop, with no sidebar and no header. `App` renders this instead
 * of the shell, so none of the shell's hooks mount while the gate is up.
 *
 * The gate owns the frame and the two placeholder states; the forms own their
 * fields and messages.
 */
export function AccountGate() {
  const status = useStore((state) => state.account.status);
  const error = useStore((state) => state.account.error);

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

        {status === "signed-out" ? (
          <div className="account-placeholder" id="accountSignedOut">
            <header className="account-head">
              <p className="account-eyebrow">Van Gogh</p>
              <h1 className="account-title">You are signed out</h1>
              <p className="account-sub">
                Signing in arrives with the next update. Your lists and favorites stay on
                this Mac.
              </p>
            </header>
          </div>
        ) : null}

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

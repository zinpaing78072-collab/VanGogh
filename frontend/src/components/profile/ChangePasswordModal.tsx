import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { closeProfilePassword } from "../../app/actions";
import {
  confirmationProblem,
  countdown,
  newPasswordProblem,
  reviewPassword,
  type PasswordReview,
} from "../../lib/profile";
import { mockAuth } from "../../lib/mockAuth";
import { cn } from "../../lib/cn";
import { Icon } from "./icons";
import { ProfileModal } from "./ProfileModal";

type Step = "verify" | "otp" | "reset" | "done";
type Busy = "change" | "forgot" | "resend" | "verify" | "reset" | null;

interface Alert {
  message: string;
  success?: boolean;
}

interface PasswordFieldProps {
  id: string;
  label: string;
  inputRef: RefObject<HTMLInputElement | null>;
  autoComplete: string;
  error?: string;
  describedBy?: string;
  onInput: (value: string) => void;
  children?: ReactNode;
}

/** One masked field with its own show/hide control (uncontrolled value). */
function PasswordField({
  id,
  label,
  inputRef,
  autoComplete,
  error,
  describedBy,
  onInput,
  children,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="pm-field">
      <label className="pm-label" htmlFor={id}>
        {label}
      </label>
      <div className="pm-input-wrap">
        <input
          ref={inputRef}
          className="pm-input pm-password-input"
          id={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onInput={(event) => onInput(event.currentTarget.value)}
        />
        <button
          type="button"
          className="pm-eye"
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          title={visible ? "Hide password" : "Show password"}
          onClick={() => {
            setVisible((shown) => !shown);
            inputRef.current?.focus();
          }}
        >
          <Icon name={visible ? "eye-off" : "eye"} />
        </button>
      </div>
      {children}
      <span className="pm-error" id={`${id}Error`}>
        {error ?? ""}
      </span>
    </div>
  );
}

function StrengthMeter({
  review,
  labelId,
  rulesId,
}: {
  review: PasswordReview;
  labelId: string;
  rulesId: string;
}) {
  const tone = review.tone === "empty" ? "" : `is-${review.tone}`;
  return (
    <>
      <div className="pm-strength">
        <span className="pm-strength-track" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <span
              key={index}
              className={cn("pm-strength-seg", tone && index < review.met && tone)}
            />
          ))}
        </span>
        <span className="pm-strength-label" id={labelId} aria-live="polite">
          {review.label}
        </span>
      </div>
      <ul className="pm-rules" id={rulesId}>
        <li className={review.rules.length ? "met" : ""}>10+ characters</li>
        <li className={review.rules.case ? "met" : ""}>Upper &amp; lower case</li>
        <li className={review.rules.digit ? "met" : ""}>A number</li>
        <li className={review.rules.symbol ? "met" : ""}>A symbol</li>
      </ul>
    </>
  );
}

const OTP_MESSAGES: Record<string, string> = {
  otp_expired: "That code has expired. Resend a new one.",
  otp_attempts: "Too many attempts. Resend a new code.",
  otp_missing: "Request a code first.",
};

/**
 * Change Password: Flow A verifies the current password; Flow B sends an OTP
 * to the masked registered address, then resets. All auth decisions belong to
 * `mockAuth` (hashes and attempts live there); this component only renders the
 * steps and the labelled demo inbox.
 */
export function ChangePasswordModal() {
  const currentRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<HTMLInputElement>(null);
  const resetNewRef = useRef<HTMLInputElement>(null);
  const resetConfirmRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);

  const [step, setStep] = useState<Step>("verify");
  const [busy, setBusy] = useState<Busy>(null);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [alert, setAlert] = useState<Alert | null>(null);
  const [review, setReview] = useState<PasswordReview>(() => reviewPassword(""));
  const [resetReview, setResetReview] = useState<PasswordReview>(() => reviewPassword(""));
  const [otpEmail, setOtpEmail] = useState("");
  const [inboxCode, setInboxCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [doneNote, setDoneNote] = useState("");

  useEffect(() => {
    if (step === "verify") currentRef.current?.focus();
    else if (step === "otp") otpRef.current?.focus();
    else if (step === "reset") resetNewRef.current?.focus();
    else doneRef.current?.focus();
  }, [step]);

  useEffect(() => {
    if (step !== "otp") return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [step]);

  const expiresIn = Math.max(0, expiresAt - now);
  const resendIn = Math.max(0, resendAt - now);

  function clearError(field: string): void {
    setErrors((current) =>
      current[field] === undefined ? current : { ...current, [field]: undefined }
    );
  }

  function setStepAndClear(next: Step): void {
    setErrors({});
    setAlert(null);
    setStep(next);
  }

  async function submitChange(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;

    const current = currentRef.current?.value ?? "";
    const next = newRef.current?.value ?? "";
    const confirm = confirmRef.current?.value ?? "";
    const nextErrors: Record<string, string | undefined> = {
      current: current ? undefined : "Enter your current password.",
      new: newPasswordProblem(next) ?? undefined,
      confirm: confirmationProblem(next, confirm) ?? undefined,
    };
    if (!nextErrors.new && next === current) {
      nextErrors.new = "Choose a password different from the current one.";
    }
    setErrors(nextErrors);
    if (nextErrors.current) {
      currentRef.current?.focus();
      return;
    }
    if (nextErrors.new) {
      newRef.current?.focus();
      return;
    }
    if (nextErrors.confirm) {
      confirmRef.current?.focus();
      return;
    }

    setAlert(null);
    setBusy("change");
    try {
      const result = await mockAuth.changePassword(current, next);
      if (!result.ok) {
        setErrors({ current: "That current password is not correct." });
        setAlert({ message: "The mock backend rejected the current password." });
        currentRef.current?.focus();
        return;
      }
      setDoneNote("Password changed. The mock account now stores the new PBKDF2 hash.");
      setStepAndClear("done");
    } catch {
      setAlert({ message: "The mock backend failed. Try again." });
    } finally {
      setBusy(null);
    }
  }

  async function requestCode(source: "forgot" | "resend"): Promise<void> {
    if (busy) return;
    setBusy(source);
    setAlert(null);
    try {
      const result = await mockAuth.requestOtp();
      if (!result.ok) {
        setOtpEmail(result.maskedEmail);
        setExpiresAt(result.expiresAt);
        setResendAt(Date.now() + result.resendInMs);
        setNow(Date.now());
        setStep("otp");
        if (source === "resend") {
          setAlert({ message: "Please wait before requesting another code." });
        }
        return;
      }
      setOtpEmail(result.maskedEmail);
      setInboxCode(result.inboxCode);
      setExpiresAt(result.expiresAt);
      setResendAt(result.resendAt);
      setNow(Date.now());
      setErrors({});
      if (otpRef.current) otpRef.current.value = "";
      setStep("otp");
      if (source === "resend") {
        setAlert({ message: "A new code was generated for the mock inbox.", success: true });
      }
    } catch {
      setAlert({
        message:
          source === "forgot"
            ? "The mock backend could not send a code."
            : "The mock backend could not send another code.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function submitOtp(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const code = (otpRef.current?.value ?? "").replace(/\D/g, "");
    if (code.length !== 6) {
      setErrors({ otp: "Enter the 6-digit code." });
      otpRef.current?.focus();
      return;
    }
    setErrors({});
    setAlert(null);
    setBusy("verify");
    try {
      const result = await mockAuth.verifyOtp(code);
      if (!result.ok) {
        const message =
          result.code === "otp_invalid"
            ? `That code is not right. ${result.attemptsLeft} attempt${
                result.attemptsLeft === 1 ? "" : "s"
              } left.`
            : (OTP_MESSAGES[result.code] ?? "Verification failed.");
        setErrors({ otp: message });
        otpRef.current?.select();
        return;
      }
      if (resetNewRef.current) resetNewRef.current.value = "";
      if (resetConfirmRef.current) resetConfirmRef.current.value = "";
      setResetReview(reviewPassword(""));
      setStepAndClear("reset");
    } catch {
      setErrors({ otp: "The mock backend could not verify the code." });
    } finally {
      setBusy(null);
    }
  }

  async function submitReset(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const next = resetNewRef.current?.value ?? "";
    const confirm = resetConfirmRef.current?.value ?? "";
    const nextErrors: Record<string, string | undefined> = {
      resetNew: newPasswordProblem(next) ?? undefined,
      resetConfirm: confirmationProblem(next, confirm) ?? undefined,
    };
    setErrors(nextErrors);
    if (nextErrors.resetNew) {
      resetNewRef.current?.focus();
      return;
    }
    if (nextErrors.resetConfirm) {
      resetConfirmRef.current?.focus();
      return;
    }

    setAlert(null);
    setBusy("reset");
    try {
      const result = await mockAuth.resetPassword(next);
      if (!result.ok) {
        setAlert({ message: "The verified session expired. Request a new code." });
        return;
      }
      setDoneNote("Password reset. The mock account stores only a PBKDF2 hash.");
      setStepAndClear("done");
    } catch {
      setAlert({ message: "The mock backend could not reset the password." });
    } finally {
      setBusy(null);
    }
  }

  function backToVerify(): void {
    if (otpRef.current) otpRef.current.value = "";
    setStepAndClear("verify");
  }

  const alertId =
    step === "otp" ? "otpAlert" : step === "reset" ? "resetPasswordAlert" : "passwordAlert";

  return (
    <ProfileModal
      titleId="passwordTitle"
      dialogId="passwordDialog"
      stacked
      className="pm-dialog-password"
      onClose={closeProfilePassword}
    >
      <header className="pm-head">
        <div>
          <p className="pm-kicker">Security</p>
          <h2 className="pm-title" id="passwordTitle">
            Change password
          </h2>
        </div>
        <div className="pm-head-actions">
          <span className="pm-mock-badge" title="This prototype never talks to a real auth server">
            Mock auth
          </span>
          <button
            type="button"
            className="pm-close"
            data-close="password"
            aria-label="Close change password"
            onClick={closeProfilePassword}
          >
            <Icon name="close" />
          </button>
        </div>
      </header>

      <div className="pm-scroll pm-password-body">
        {step === "verify" ? (
          <section className="pm-step" data-pw-step="verify">
            <p className="pm-lede">Confirm your current password, then choose a new one.</p>

            <form id="passwordForm" noValidate onSubmit={submitChange}>
              <PasswordField
                id="currentPassword"
                label="Current password"
                inputRef={currentRef}
                autoComplete="current-password"
                error={errors.current}
                describedBy="currentPasswordError"
                onInput={() => clearError("current")}
              />

              <PasswordField
                id="newPassword"
                label="New password"
                inputRef={newRef}
                autoComplete="new-password"
                error={errors.new}
                describedBy="strengthLabel passwordRules newPasswordError"
                onInput={(value) => {
                  setReview(reviewPassword(value));
                  if (value) clearError("new");
                }}
              >
                <StrengthMeter
                  review={review}
                  labelId="strengthLabel"
                  rulesId="passwordRules"
                />
              </PasswordField>

              <PasswordField
                id="confirmPassword"
                label="Confirm new password"
                inputRef={confirmRef}
                autoComplete="new-password"
                error={errors.confirm}
                describedBy="confirmPasswordError"
                onInput={(value) => {
                  if (value) clearError("confirm");
                }}
              />

              {alert ? (
                <p
                  className={cn("pm-alert", alert.success && "is-success")}
                  id={alertId}
                  role="alert"
                >
                  {alert.message}
                </p>
              ) : null}

              <div className="pm-step-actions">
                <button
                  type="button"
                  className="pm-btn pm-btn-ghost"
                  data-close="password"
                  onClick={closeProfilePassword}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="pm-btn pm-btn-primary"
                  id="savePasswordBtn"
                  disabled={busy !== null}
                >
                  {busy === "change" ? (
                    <>
                      <span className="pm-spinner" aria-hidden="true" />
                      Checking…
                    </>
                  ) : (
                    "Save new password"
                  )}
                </button>
              </div>

              <p className="pm-forgot">
                <button
                  type="button"
                  className="pm-link"
                  id="forgotPasswordBtn"
                  disabled={busy !== null}
                  onClick={() => void requestCode("forgot")}
                >
                  {busy === "forgot" ? "Sending code…" : "Forgot current password?"}
                </button>
              </p>
            </form>
          </section>
        ) : null}

        {step === "otp" ? (
          <section className="pm-step" data-pw-step="otp">
            <span className="pm-step-badge">Email verification</span>
            <p className="pm-lede">
              Enter the 6-digit code sent to <strong id="otpEmailMasked">{otpEmail}</strong>.
            </p>
            <p className="pm-fineprint">
              If the address is registered, the code arrives shortly. It expires after 5
              minutes.
            </p>

            <form id="otpForm" noValidate onSubmit={submitOtp}>
              <div className="pm-field">
                <label className="pm-label" htmlFor="otpInput">
                  One-time code
                </label>
                <input
                  ref={otpRef}
                  className="pm-otp-input"
                  id="otpInput"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  autoComplete="one-time-code"
                  placeholder="••••••"
                  aria-describedby="otpError"
                  aria-invalid={errors.otp ? true : undefined}
                  onInput={() => clearError("otp")}
                />
                <span className="pm-error" id="otpError">
                  {errors.otp ?? ""}
                </span>
              </div>

              <div className="pm-otp-meta">
                <span id="otpExpiry">
                  {expiresIn > 0 ? `Expires in ${countdown(expiresIn)}` : "Code expired"}
                </span>
                <button
                  type="button"
                  className="pm-link"
                  id="resendOtpBtn"
                  disabled={busy !== null || resendIn > 0}
                  onClick={() => void requestCode("resend")}
                >
                  {busy === "resend"
                    ? "Sending…"
                    : resendIn > 0
                      ? `Resend in ${Math.ceil(resendIn / 1000)}s`
                      : "Resend code"}
                </button>
              </div>

              {alert ? (
                <p
                  className={cn("pm-alert", alert.success && "is-success")}
                  id={alertId}
                  role="alert"
                >
                  {alert.message}
                </p>
              ) : null}

              <div className="pm-step-actions">
                <button type="button" className="pm-btn pm-btn-ghost" id="otpBackBtn" onClick={backToVerify}>
                  Back
                </button>
                <button
                  type="submit"
                  className="pm-btn pm-btn-primary"
                  id="verifyOtpBtn"
                  disabled={busy !== null}
                >
                  {busy === "verify" ? (
                    <>
                      <span className="pm-spinner" aria-hidden="true" />
                      Verifying…
                    </>
                  ) : (
                    "Verify code"
                  )}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {step === "reset" ? (
          <section className="pm-step" data-pw-step="reset">
            <span className="pm-step-badge pm-step-badge-ok">Email verified</span>
            <p className="pm-lede">
              Choose a new password. It replaces the old one as soon as you save.
            </p>

            <form id="resetPasswordForm" noValidate onSubmit={submitReset}>
              <PasswordField
                id="resetNewPassword"
                label="New password"
                inputRef={resetNewRef}
                autoComplete="new-password"
                error={errors.resetNew}
                describedBy="resetStrengthLabel resetPasswordRules resetNewPasswordError"
                onInput={(value) => {
                  setResetReview(reviewPassword(value));
                  if (value) clearError("resetNew");
                }}
              >
                <StrengthMeter
                  review={resetReview}
                  labelId="resetStrengthLabel"
                  rulesId="resetPasswordRules"
                />
              </PasswordField>

              <PasswordField
                id="resetConfirmPassword"
                label="Confirm new password"
                inputRef={resetConfirmRef}
                autoComplete="new-password"
                error={errors.resetConfirm}
                describedBy="resetConfirmPasswordError"
                onInput={(value) => {
                  if (value) clearError("resetConfirm");
                }}
              />

              {alert ? (
                <p
                  className={cn("pm-alert", alert.success && "is-success")}
                  id={alertId}
                  role="alert"
                >
                  {alert.message}
                </p>
              ) : null}

              <div className="pm-step-actions">
                <button
                  type="button"
                  className="pm-btn pm-btn-ghost"
                  data-close="password"
                  onClick={closeProfilePassword}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="pm-btn pm-btn-primary"
                  id="resetPasswordBtn"
                  disabled={busy !== null}
                >
                  {busy === "reset" ? (
                    <>
                      <span className="pm-spinner" aria-hidden="true" />
                      Saving…
                    </>
                  ) : (
                    "Reset password"
                  )}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {step === "done" ? (
          <section className="pm-step pm-success" data-pw-step="done">
            <span className="pm-success-mark" aria-hidden="true">
              <Icon name="check" />
            </span>
            <h3>Password updated</h3>
            <p id="passwordDoneNote">{doneNote}</p>
            <button
              ref={doneRef}
              type="button"
              className="pm-btn pm-btn-primary"
              data-close="password"
              onClick={closeProfilePassword}
            >
              Done
            </button>
          </section>
        ) : null}
      </div>

      <details className="pm-mock-panel">
        <summary>Prototype test data (mock auth)</summary>
        <div className="pm-mock-body">
          <p>
            No request leaves this page. The mock backend keeps only PBKDF2/SHA-256
            digests and generates each OTP when it is requested.
          </p>
          <p>
            Mock inbox:{" "}
            <code id="mockInboxValue">{inboxCode ?? "no code requested yet"}</code>
          </p>
          <button
            type="button"
            className="pm-btn pm-btn-ghost pm-btn-sm"
            id="fillFixtureBtn"
            onClick={() => {
              if (!currentRef.current) return;
              currentRef.current.value = mockAuth.getFixturePassword();
              clearError("current");
            }}
          >
            Fill current password with fixture
          </button>
          <p className="pm-mock-warning">
            Test data, not a stored credential: it is written straight into the masked
            input and stops matching once the password changes.
          </p>
        </div>
      </details>
    </ProfileModal>
  );
}

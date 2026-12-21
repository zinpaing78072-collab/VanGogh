import { useEffect, useRef, useState, type FormEvent } from "react";
import { profileSaved } from "../../app/actions";
import type { ProfileState } from "../../app/types";
import { saveProfile } from "../../bridge/account";
import {
  displayNameProblem,
  emailProblem,
  formatMemberDate,
  isVideoBanner,
  readBannerFile,
  readImageFile,
  usernameProblem,
} from "../../lib/profile";
import { messageOf } from "../../lib/format";
import { cn } from "../../lib/cn";
import { Icon } from "./icons";
import { ProfileModal } from "./ProfileModal";

interface EditProfileModalProps {
  profile: ProfileState;
  onCancel: () => void;
  onOpenPassword: () => void;
  notify: (message: string) => void;
  /** The Change Password dialog is stacked on top. */
  behind?: boolean;
}

interface FieldErrors {
  name?: string;
  username?: string;
  email?: string;
}

/**
 * The main profile dialog: personal information, a masked password row, and
 * the read-only account facts. Inputs stay uncontrolled so the preview harness
 * can drive them exactly like the Settings form, and the validation helpers run
 * on the live DOM values at submit.
 */
export function EditProfileModal({
  profile,
  onCancel,
  onOpenPassword,
  notify,
  behind = false,
}: EditProfileModalProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(profile.photo);
  const [banner, setBanner] = useState<string | null>(profile.banner);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  /** The backend's refusal stays here: the stored profile is not touched. */
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    nameRef.current?.focus();
    nameRef.current?.select();
  }, []);

  function clearError(field: keyof FieldErrors): void {
    setFormError(null);
    setErrors((current) =>
      current[field] === undefined ? current : { ...current, [field]: undefined }
    );
  }

  function choosePhoto(): void {
    photoInputRef.current?.click();
  }

  function chooseBanner(): void {
    bannerInputRef.current?.click();
  }

  function readPhoto(file: File | undefined): void {
    setFormError(null);
    readImageFile(file, notify, setPhoto);
  }

  function readBanner(file: File | undefined): void {
    setFormError(null);
    readBannerFile(file, notify, setBanner);
  }

  async function save(): Promise<void> {
    if (saving) return;
    const name = nameRef.current?.value.trim() ?? "";
    const username = usernameRef.current?.value.trim() ?? "";
    const email = emailRef.current?.value.trim() ?? "";
    const next: FieldErrors = {
      name: displayNameProblem(name) ?? undefined,
      username: usernameProblem(username) ?? undefined,
      email: emailProblem(email) ?? undefined,
    };
    setErrors(next);
    setFormError(null);

    if (next.name) {
      nameRef.current?.focus();
      return;
    }
    if (next.username) {
      usernameRef.current?.focus();
      return;
    }
    if (next.email) {
      emailRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const reply = await saveProfile(name, username, email, photo, banner);
      if (reply.status === "ok" && reply.account) {
        profileSaved(reply.account);
        notify("Profile updated.");
        return;
      }
      setFormError(reply.error || "Could not save profile.");
    } catch (error) {
      setFormError("Could not reach the account service: " + messageOf(error));
    }
    setSaving(false);
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void save();
  }

  return (
    <ProfileModal
      titleId="editProfileTitle"
      dialogId="editProfileDialog"
      behind={behind}
      onClose={saving ? () => undefined : onCancel}
    >
      <header className="pm-head">
        <div>
          <h2 className="pm-title" id="editProfileTitle">
            Edit Profile
          </h2>
        </div>
        <button
          type="button"
          className="pm-close"
          data-close="edit"
          aria-label="Close edit profile"
          disabled={saving}
          onClick={onCancel}
        >
          <Icon name="close" />
        </button>
      </header>

      <div className="pm-scroll">
        <form id="editProfileForm" aria-label="Edit profile" noValidate onSubmit={submit}>
          <section className="pm-section" aria-labelledby="personalTitle">
            <div className="pm-section-head">
              <h3 className="pm-section-title" id="personalTitle">
                Personal information
              </h3>
            </div>

            <div className="pm-photo-row">
              <div className={cn("pm-photo-preview", photo && "has-photo")}>
                {photo ? (
                  <img id="editPhotoImg" src={photo} alt="Profile preview" />
                ) : (
                  <Icon name="user" />
                )}
              </div>
              <div className="pm-photo-copy">
                <p className="pm-photo-title">Profile photo</p>
                <button
                  type="button"
                  className="pm-btn pm-btn-ghost pm-btn-sm"
                  id="changePhotoBtn"
                  disabled={saving}
                  onClick={choosePhoto}
                >
                  Change photo
                </button>
                <input
                  ref={photoInputRef}
                  id="photoInput"
                  type="file"
                  accept="image/*"
                  hidden
                  disabled={saving}
                  onChange={(event) => {
                    readPhoto(event.currentTarget.files?.[0]);
                    event.currentTarget.value = "";
                  }}
                />
              </div>
            </div>

            <div className="pm-cover-row">
              <div className={cn("pm-cover-preview", banner && "has-cover")}>
                {banner ? (
                  isVideoBanner(banner) ? (
                    <video
                      id="editBannerVideo"
                      src={banner}
                      muted
                      playsInline
                      preload="metadata"
                      aria-label="Cover preview"
                    />
                  ) : (
                    <img id="editBannerImg" src={banner} alt="Cover preview" />
                  )
                ) : (
                  <span className="pm-cover-empty" aria-hidden="true">
                    ✶
                  </span>
                )}
              </div>
              <div className="pm-photo-copy">
                <p className="pm-photo-title">Cover banner</p>
                <p className="pm-photo-hint">
                  An image up to 2 MB, or a short clip up to 8 MB. Sits across
                  the top of your profile.
                </p>
                <div className="pm-cover-actions">
                  <button
                    type="button"
                    className="pm-btn pm-btn-ghost pm-btn-sm"
                    id="changeBannerBtn"
                    disabled={saving}
                    onClick={chooseBanner}
                  >
                    Change banner
                  </button>
                  {banner ? (
                    <button
                      type="button"
                      className="pm-btn pm-btn-ghost pm-btn-sm"
                      id="removeBannerBtn"
                      disabled={saving}
                      onClick={() => {
                        setFormError(null);
                        setBanner(null);
                      }}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <input
                  ref={bannerInputRef}
                  id="bannerInput"
                  type="file"
                  accept="image/*,video/*"
                  hidden
                  disabled={saving}
                  onChange={(event) => {
                    readBanner(event.currentTarget.files?.[0]);
                    event.currentTarget.value = "";
                  }}
                />
              </div>
            </div>

            <div className="pm-field-grid">
              <div className="pm-field">
                <label className="pm-label" htmlFor="editDisplayName">
                  Display name
                </label>
                <input
                  ref={nameRef}
                  className="pm-input"
                  id="editDisplayName"
                  name="displayName"
                  type="text"
                  maxLength={48}
                  autoComplete="name"
                  defaultValue={profile.name}
                  disabled={saving}
                  aria-describedby="editDisplayNameError"
                  aria-invalid={errors.name ? true : undefined}
                  onInput={() => clearError("name")}
                />
                <span className="pm-error" id="editDisplayNameError">
                  {errors.name ?? ""}
                </span>
              </div>

              <div className="pm-field">
                <label className="pm-label" htmlFor="editUsername">
                  Username
                </label>
                <div className="pm-input-wrap has-prefix">
                  <span className="pm-input-prefix" aria-hidden="true">
                    @
                  </span>
                  <input
                    ref={usernameRef}
                    className="pm-input"
                    id="editUsername"
                    name="username"
                    type="text"
                    maxLength={24}
                    autoComplete="username"
                    spellCheck={false}
                    defaultValue={profile.username}
                    disabled={saving}
                    aria-describedby="editUsernameError"
                    aria-invalid={errors.username ? true : undefined}
                    onInput={() => clearError("username")}
                  />
                </div>
                <span className="pm-error" id="editUsernameError">
                  {errors.username ?? ""}
                </span>
              </div>

              <div className="pm-field pm-field-wide">
                <label className="pm-label" htmlFor="editEmail">
                  Email address
                </label>
                <input
                  ref={emailRef}
                  className="pm-input"
                  id="editEmail"
                  name="email"
                  type="email"
                  maxLength={120}
                  autoComplete="email"
                  defaultValue={profile.email}
                  disabled={saving}
                  aria-describedby="editEmailError"
                  aria-invalid={errors.email ? true : undefined}
                  onInput={() => clearError("email")}
                />
                <span className="pm-error" id="editEmailError">
                  {errors.email ?? ""}
                </span>
              </div>
            </div>
          </section>

          <section className="pm-section" aria-labelledby="securityTitle">
            <div className="pm-section-head">
              <h3 className="pm-section-title" id="securityTitle">
                Security
              </h3>
            </div>

            <div className="pm-security-row">
              <div>
                <p className="pm-label">Password</p>
                <p className="pm-security-mask" id="securityMask" aria-label="Password is set">
                  ••••••••••
                </p>
              </div>
              <button
                type="button"
                className="pm-btn pm-btn-outline"
                id="changePasswordBtn"
                disabled={saving}
                onClick={onOpenPassword}
              >
                Change password
              </button>
            </div>
          </section>

          <section className="pm-section" aria-labelledby="accountTitle">
            <div className="pm-section-head">
              <h3 className="pm-section-title" id="accountTitle">
                Account information
              </h3>
              <span className="pm-readonly-badge">Read-only</span>
            </div>

            <dl className="pm-account-grid">
              <div className="pm-account-item">
                <span className="pm-account-icon" aria-hidden="true">
                  <Icon name="calendar" />
                </span>
                <div>
                  <dt>Member since</dt>
                  <dd id="accountCreatedAt">{formatMemberDate(profile.createdAt)}</dd>
                </div>
              </div>

              <div className="pm-account-item">
                <span className="pm-account-icon" aria-hidden="true">
                  <Icon name="shield" />
                </span>
                <div>
                  <dt>Account status</dt>
                  <dd>
                    <span className="pm-status-dot" aria-hidden="true" />
                    <span id="accountStatus">{profile.status}</span>
                  </dd>
                </div>
              </div>
            </dl>
          </section>
        </form>
      </div>

      <footer className="pm-foot">
        <span className="pm-error" id="editProfileError" role="alert">
          {formError ?? ""}
        </span>
        <div className="pm-actions">
          <button
            type="button"
            className="pm-btn pm-btn-ghost"
            data-close="edit"
            disabled={saving}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="pm-btn pm-btn-primary"
            id="saveProfileBtn"
            disabled={saving}
            aria-busy={saving || undefined}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </footer>
    </ProfileModal>
  );
}

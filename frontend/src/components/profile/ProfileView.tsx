import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  cancelProfileEdit,
  closeProfile,
  openProfilePassword,
  startProfileEdit,
} from "../../app/actions";
import { useStore } from "../../app/store";
import { cn } from "../../lib/cn";
import { formatStat } from "../../lib/format";
import { formatMemberDate } from "../../lib/profile";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { EditProfileModal } from "./EditProfileModal";
import { Icon } from "./icons";
import { PROFILE_COLLECTIONS, PROFILE_STATS } from "./profileData";

/**
 * The profile page: identity, three headline numbers, and four collection
 * tiles. The identity is session store state; the numbers and collections are
 * fixtures. Edit Profile and Change Password are portaled dialogs driven by the
 * same store flags, so `escapeProfile` can unwind them one layer at a time.
 */
export function ProfileView({ hidden }: { hidden: boolean }) {
  const profile = useStore((state) => state.profile);
  const view = useStore((state) => state.view);
  const domain = useStore((state) => state.activeDomain);
  const open = view === "profile";
  const wasOpen = useRef(false);
  const returnScroll = useRef(0);
  const openedOn = useRef(domain);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    },
    []
  );

  // The dialogs live on document.body; this class is what blurs the shell.
  const modalOpen = open && (profile.editing || profile.passwordOpen);
  useEffect(() => {
    document.body.classList.toggle("modal-open", modalOpen);
    return () => document.body.classList.remove("modal-open");
  }, [modalOpen]);

  // A page change that bypassed Back (a sidebar click) must not leave a stale
  // dialog floating over an unrelated view.
  useEffect(() => {
    if (!open && (profile.editing || profile.passwordOpen)) cancelProfileEdit();
  }, [open, profile.editing, profile.passwordOpen]);

  // The page is taller than the grid, so entering it starts at the top. Back
  // restores the covered view's position — unless the user left via the
  // sidebar, where switchDomain owns the target form's scroll.
  useEffect(() => {
    if (open && !wasOpen.current) {
      openedOn.current = domain;
      returnScroll.current = window.scrollY;
      window.scrollTo(0, 0);
    } else if (!open && wasOpen.current && domain === openedOn.current) {
      window.scrollTo(0, returnScroll.current);
    }
    wasOpen.current = open;
  }, [open, domain]);

  return (
    <>
      <section
        className={cn("profile-view", hidden && "hidden")}
        id="profileView"
        aria-labelledby="profileName"
      >
        <div className="profile-inner">
          <div className="profile-topbar">
            <button
              type="button"
              className="profile-back"
              id="profileBack"
              onClick={closeProfile}
            >
              <Icon name="back" />
              Back
            </button>

            <button
              type="button"
              className="profile-edit"
              id="editProfile"
              aria-haspopup="dialog"
              aria-controls="editProfileDialog"
              aria-expanded={profile.editing}
              onClick={profile.editing ? cancelProfileEdit : startProfileEdit}
            >
              <Icon name="pencil" />
              Edit Profile
            </button>
          </div>

          <header className="profile-hero">
            <div
              className={cn("profile-avatar", profile.photo && "has-photo")}
              id="profileAvatar"
              aria-hidden="true"
            >
              {profile.photo ? (
                <img id="profileAvatarImg" src={profile.photo} alt="" />
              ) : (
                <Icon name="user" />
              )}
            </div>
            <div className="profile-identity">
              <h1 className="profile-name" id="profileName">
                {profile.name}
              </h1>
              <p className="profile-member" id="profileMember">
                Member since {formatMemberDate(profile.createdAt)}
              </p>
            </div>
          </header>

          <section className="profile-universe" aria-labelledby="universeTitle">
            <header className="profile-universe-head">
              <h2 className="profile-section-title" id="universeTitle">
                My Entertainment Universe
              </h2>
              <p className="profile-section-sub">
                The stories, songs and worlds you keep close.
              </p>
            </header>

            <ul className="profile-stats">
              {PROFILE_STATS.map((stat) => (
                <li className="profile-stat" key={stat.key} data-stat={stat.key}>
                  <span className="profile-stat-icon" aria-hidden="true">
                    <Icon name={stat.icon} />
                  </span>
                  <span className="profile-stat-copy">
                    <span className="profile-stat-value">{formatStat(stat.value)}</span>
                    <span className="profile-stat-label">{stat.label}</span>
                  </span>
                </li>
              ))}
            </ul>

            <h3 className="profile-collections-title">Collections</h3>

            <div className="profile-collection-grid" id="profileCollections">
              {PROFILE_COLLECTIONS.map((collection) => (
                <article
                  className="profile-collection"
                  key={collection.key}
                  data-collection={collection.key}
                >
                  <div className="profile-collection-art" aria-hidden="true">
                    <span className="profile-collection-ghost">{collection.count}</span>
                    <span className="profile-collection-mark">
                      <Icon name={collection.icon} />
                    </span>
                  </div>
                  <div className="profile-collection-body">
                    <h4 className="profile-collection-title">{collection.title}</h4>
                    <p className="profile-collection-count">{collection.count} items</p>
                    <button
                      type="button"
                      className="profile-collection-link"
                      disabled
                      title="Collections are a preview for now"
                    >
                      View collection
                      <Icon name="arrow-right" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      </section>

      {profile.editing ? (
        <EditProfileModal
          profile={profile}
          behind={profile.passwordOpen}
          onCancel={cancelProfileEdit}
          onOpenPassword={openProfilePassword}
          notify={notify}
        />
      ) : null}

      {profile.passwordOpen ? <ChangePasswordModal /> : null}

      {createPortal(
        <div
          className={cn("pm-toast", toast && "visible")}
          role="status"
          aria-live="polite"
        >
          {toast ?? ""}
        </div>,
        document.body
      )}
    </>
  );
}

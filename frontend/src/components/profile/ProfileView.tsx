import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  cancelProfileEdit,
  openProfilePassword,
} from "../../app/actions";
import { useStore } from "../../app/store";
import { cn } from "../../lib/cn";
import { formatStat } from "../../lib/format";
import { formatMemberDate, isVideoBanner } from "../../lib/profile";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { EditProfileModal } from "./EditProfileModal";
import { ProfileAmbient } from "./ProfileAmbient";
import { Icon } from "./icons";
import { PROFILE_COLLECTIONS, PROFILE_STATS } from "./profileData";
import { useBannerAmbient } from "./useBannerAmbient";

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Follow the OS motion setting live. The banner clip starts without autoplay
 * under reduced motion, and toggling the setting while the page is open pauses
 * or resumes it in place.
 */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(query.matches);
    query.addEventListener?.("change", apply);
    return () => query.removeEventListener?.("change", apply);
  }, []);
  return reduced;
}

/**
 * The profile page: identity, three headline numbers, and four collection
 * tiles. The identity is session store state; the numbers and collections are
 * fixtures. The full-width hero is the chosen banner photo or clip, veiled by
 * a masked blur under the identity; before one is picked, a full-bleed band
 * painted from the active skin's tokens stands in. Edit Profile and Change
 * Password are portaled dialogs driven by the same store flags, so
 * `escapeProfile` can unwind them one layer at a time.
 */
export function ProfileView({ hidden }: { hidden: boolean }) {
  const profile = useStore((state) => state.profile);
  const accountUser = useStore((state) => state.account.user);
  const view = useStore((state) => state.view);
  const domain = useStore((state) => state.activeDomain);
  const open = view === "profile";
  const wasOpen = useRef(false);
  const returnScroll = useRef(0);
  const openedOn = useRef(domain);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const bannerIsVideo = isVideoBanner(profile.banner);
  const reducedMotion = useReducedMotion();
  const coverVideoRef = useRef<HTMLVideoElement | null>(null);
  const lastReducedMotion = useRef(reducedMotion);
  const ambient = useBannerAmbient({
    banner: profile.banner,
    isVideo: bannerIsVideo,
    active: open,
    reducedMotion,
    videoRef: coverVideoRef,
  });
  const ambientTint = ambient?.tint ?? null;

  // Setting changes after mount pause the clip on its first frame or resume
  // it. The initial value is handled by the autoplay attribute, so jsdom never
  // has to call an unimplemented media method.
  useEffect(() => {
    if (lastReducedMotion.current === reducedMotion) return;
    lastReducedMotion.current = reducedMotion;
    const video = coverVideoRef.current;
    if (!video) return;
    if (reducedMotion) {
      if (!video.paused) video.pause();
      try {
        video.currentTime = 0;
      } catch {
        /* Metadata has not loaded yet; the clip is already at its first frame. */
      }
    } else if (video.paused) {
      const played = video.play();
      if (played && typeof played.catch === "function") played.catch(() => undefined);
    }
  }, [reducedMotion]);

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
        style={
          ambientTint
            ? ({
                "--profile-ambient-border": ambientTint.border,
                "--profile-ambient-glow": ambientTint.glow,
              } as CSSProperties)
            : undefined
        }
      >
        <ProfileAmbient tint={ambientTint} previous={ambient?.previous ?? null} />
        <header
          className={cn(
            "profile-hero",
            profile.banner ? "has-cover" : "profile-hero-band"
          )}
        >
          {profile.banner ? (
            <>
              <div className="profile-cover">
                {bannerIsVideo ? (
                  <video
                    ref={coverVideoRef}
                    id="profileCoverVideo"
                    className="profile-cover-media"
                    src={profile.banner}
                    autoPlay={!reducedMotion}
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    aria-hidden="true"
                    tabIndex={-1}
                  />
                ) : (
                  <img
                    id="profileCoverImg"
                    className="profile-cover-media"
                    src={profile.banner}
                    alt=""
                  />
                )}
              </div>
              <div className="profile-cover-blur" aria-hidden="true" />
            </>
          ) : (
            <div className="profile-cover profile-cover-band" aria-hidden="true">
              <span className="profile-cover-star">✶</span>
              <span className="profile-cover-star">✶</span>
              <span className="profile-cover-star">✶</span>
              <svg className="profile-cover-curl" viewBox="0 0 200 120">
                <path d="M-10 96c34-46 62-46 78-20s44 22 58-14 34-40 74-30" />
                <path d="M-10 118c38-40 70-36 84-8s46 18 62-16 32-30 74-22" />
              </svg>
            </div>
          )}
          <div className="profile-hero-body">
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
                {accountUser?.name ?? profile.name}
              </h1>
              <p className="profile-member" id="profileMember">
                Member since{" "}
                {accountUser && Number.isFinite(accountUser.createdAt)
                  ? formatMemberDate(new Date(accountUser.createdAt * 1000).toISOString())
                  : formatMemberDate(profile.createdAt)}
              </p>
            </div>
          </div>
        </header>

        <div className="profile-inner">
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

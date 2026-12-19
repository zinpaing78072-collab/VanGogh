import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  cancelProfileEdit,
  openCollection,
  openFavorites,
  openLibrary,
  openProfilePassword,
} from "../../app/actions";
import { useStore } from "../../app/store";
import type { Collection, LibraryItem } from "../../app/types";
import { useLibraryArt } from "../../hooks/useLibrary";
import { cn } from "../../lib/cn";
import { itemKey } from "../../lib/library";
import { formatMemberDate, isVideoBanner } from "../../lib/profile";
import { CardArtwork } from "../cards/CardShell";
import { BookPlaceholder, CoverPlaceholder, PosterPlaceholder } from "../cards/Placeholder";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { EditProfileModal } from "./EditProfileModal";
import { ProfileAmbient } from "./ProfileAmbient";
import { Icon } from "./icons";
import { PROFILE_STATS, type ProfileStatKey } from "./profileData";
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

/** The form's own placeholder when a tile's latest item has no artwork yet. */
function placeholderFor(form: LibraryItem["form"]) {
  if (form === "music") return <CoverPlaceholder />;
  if (form === "book") return <BookPlaceholder />;
  return <PosterPlaceholder />;
}

/**
 * The profile page: identity, three live library numbers, and the newest four
 * collections. Identity is session store state; counts, collection tiles and
 * their artwork come from the shared library slice. The full-bleed hero is the
 * chosen banner photo or clip, veiled by a masked blur under the identity;
 * before one is picked, a band painted from the active skin stands in. Edit
 * Profile and Change Password are portaled dialogs driven by the same store
 * flags, so `escapeProfile` can unwind them one layer at a time.
 */
export function ProfileView({ hidden }: { hidden: boolean }) {
  const profile = useStore((state) => state.profile);
  const accountUser = useStore((state) => state.account.user);
  const library = useStore((state) => state.library);
  const view = useStore((state) => state.view);
  const open = view === "profile";
  const lastView = useRef(view);
  const wasOpen = useRef(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const bannerIsVideo = isVideoBanner(profile.banner);
  const reducedMotion = useReducedMotion();
  useLibraryArt(hidden, library.items.length);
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

  // Entering starts at the top of the taller page. Leaving is handled by the
  // destination: closeCollection restores the Profile scroll and closeProfile
  // restores the scroll of the view Profile covered. Re-entering from a
  // collection therefore leaves the window where closeCollection put it.
  useEffect(() => {
    const previous = lastView.current;
    lastView.current = view;
    if (view === "profile" && !wasOpen.current) {
      if (previous !== "collection") window.scrollTo(0, 0);
    }
    wasOpen.current = open;
  }, [open, view]);

  const libraryReady = library.status === "ready";
  const savedCount = library.items.length;
  const favoriteCount = library.items.filter((item) => item.favorite === true).length;
  const collectionCount = library.collections.length;
  const statText = (key: ProfileStatKey): string => {
    if (!libraryReady) return "—";
    const count =
      key === "saved" ? savedCount : key === "favorites" ? favoriteCount : collectionCount;
    return count.toLocaleString("en-US");
  };
  const openStat = (key: ProfileStatKey) => {
    if (key === "saved") openLibrary(false);
    else if (key === "favorites") openLibrary(true);
    else openFavorites();
  };

  const recentCollections = libraryReady
    ? library.collections.slice(-4).reverse()
    : [];
  const itemBySavedId = new Map<number, LibraryItem>();
  for (const item of library.items) {
    if (typeof item.savedId === "number") itemBySavedId.set(item.savedId, item);
  }
  const latestMember = (collection: Collection): LibraryItem | null => {
    const memberIds = collection.memberIds ?? [];
    for (let index = memberIds.length - 1; index >= 0; index -= 1) {
      const member = itemBySavedId.get(memberIds[index]!);
      if (member) return member;
    }
    return null;
  };
  const collectionItemCount = (collectionId: number): number =>
    library.items.filter((item) => item.collectionIds.includes(collectionId)).length;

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
            </header>

            <ul className="profile-stats">
              {PROFILE_STATS.map((stat) => (
                <li className="profile-stat" key={stat.key} data-stat={stat.key}>
                  <button
                    type="button"
                    className="profile-stat-btn"
                    onClick={() => openStat(stat.key)}
                  >
                    <span className="profile-stat-icon" aria-hidden="true">
                      <Icon name={stat.icon} />
                    </span>
                    <span className="profile-stat-copy">
                      <span className="profile-stat-value">{statText(stat.key)}</span>
                      <span className="profile-stat-label">{stat.label}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            <div className="profile-collections-head">
              <h3 className="profile-collections-title">Collections</h3>
              {libraryReady && collectionCount > 4 ? (
                <button
                  type="button"
                  className="profile-collections-all"
                  id="profileViewAllCollections"
                  onClick={openFavorites}
                >
                  View all collections
                  <Icon name="arrow-right" />
                </button>
              ) : null}
            </div>

            {library.status === "error" ? (
              <p className="profile-collections-state" id="profileCollectionsError">
                Could not load collections.
              </p>
            ) : null}

            {libraryReady && collectionCount === 0 ? (
              <div className="profile-collections-empty" id="profileCollectionsEmpty">
                <p className="profile-collections-empty-title">No collections yet</p>
                <button
                  type="button"
                  className="profile-collections-new"
                  id="profileNewCollection"
                  onClick={() => openCollection(null)}
                >
                  <Icon name="plus" />
                  New collection
                </button>
              </div>
            ) : null}

            {libraryReady && collectionCount > 0 ? (
              <ul className="profile-collection-grid" id="profileCollections">
                {recentCollections.map((collection) => {
                  const count = collectionItemCount(collection.id);
                  const latest = latestMember(collection);
                  return (
                    <li className="profile-collection-cell" key={collection.id}>
                      <button
                        type="button"
                        className="profile-collection"
                        data-collection={collection.id}
                        data-accent={collection.accent}
                        style={
                          {
                            "--profile-tile-accent": `var(--collection-${collection.accent})`,
                          } as CSSProperties
                        }
                        aria-label={`Open ${collection.name}`}
                        onClick={() => openCollection(collection.id)}
                      >
                        {latest ? (
                          <CardArtwork
                            className="profile-collection-art"
                            alt={latest.title}
                            dataUri={library.art[itemKey(latest)]}
                            placeholder={placeholderFor(latest.form)}
                          />
                        ) : (
                          <span
                            className="profile-collection-art profile-collection-art-empty"
                            aria-hidden="true"
                          >
                            <span className="profile-collection-mark">
                              <Icon name="playlist" />
                            </span>
                          </span>
                        )}
                        <span className="profile-collection-body">
                          <span className="profile-collection-title">
                            {collection.name}
                          </span>
                          <span className="profile-collection-count">
                            {count} {count === 1 ? "item" : "items"}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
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

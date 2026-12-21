import { useEffect, useRef, useState } from "react";
import { useStore } from "../../app/store";
import {
  cancelProfileEdit,
  closeProfile,
  openProfile,
  openSettings,
  restoreHomeSet,
  setCollectionFilter,
  setLibraryItemFilter,
  setSearchesFilter,
  startProfileEdit,
  toggleAi,
} from "../../app/actions";
import { loadContent } from "../../hooks/useContent";
import { homeSearch, surprise } from "../../hooks/useHome";
import { cn } from "../../lib/cn";
import type { DomainKey } from "../../app/types";
import { UserProfile } from "../profile/UserProfile";
import { BackdropControls } from "./BackdropControls";

interface HeaderProps {
  domain: DomainKey;
}

/**
 * Search + AI toggle.
 *
 * The input is uncontrolled on purpose: the preview harness sets `.value` and
 * clicks Search in the same task, and a controlled field would still be holding
 * the previous render's string. The store's query is mirrored into the field
 * when a load or a session restore changes it.
 *
 * The bar has three widths, chosen by the view: the full query row on Home and
 * a form, the box alone on a library page, and the quick-action cluster alone
 * where the page has no query of its own (Settings, Create).
 */
export function Header({ domain }: HeaderProps) {
  const ai = useStore((state) => state.ai);
  const view = useStore((state) => state.view);
  const detailReturn = useStore((state) => state.detailReturn);
  const searchMode =
    view === "lists" ||
    view === "favorites" ||
    view === "collection" ||
    view === "searches" ||
    view === "searchset"
      ? "plain"
      : view === "settings" ||
          view === "create" ||
          view === "projects" ||
          view === "project" ||
          view === "artifact"
        ? "none"
        : "full";
  const showSearch = searchMode !== "none";
  // AI and Surprise act on a form's results, so a library page keeps the box
  // and drops both rather than offering actions with nothing behind them.
  const showQueryExtras = searchMode === "full";
  const profile = useStore((state) => state.profile);
  // On Home the box mirrors Home's query; on a tab it mirrors that form's.
  // Library and My Searches pages mirror their local list filters.
  const onHome = view === "home" || (view === "detail" && detailReturn === "home");
  const storedQuery = useStore((state) =>
    state.view === "searches"
      ? state.searches.nameFilter
      : state.view === "lists"
        ? state.library.itemFilter
        : state.view === "favorites"
          ? state.library.collectionFilter
          : onHome
            ? state.home.query
            : state.sessions[state.activeDomain].browse.query
  );
  // The reset bumps a counter as well: the user may have typed without
  // submitting, so an empty store query alone would not clear the field.
  const searchReset = useStore((state) => state.searchReset);
  const inputRef = useRef<HTMLInputElement>(null);
  const [userOpen, setUserOpen] = useState(false);
  // Navigating from the pill (Profile, Settings, a sidebar link) must not leave
  // the account menu floating over the new page. Adjust during render (the
  // React-documented pattern) instead of cascading an effect.
  const [menuView, setMenuView] = useState(view);
  if (view !== menuView) {
    setMenuView(view);
    if (userOpen) setUserOpen(false);
  }

  useEffect(() => {
    if (inputRef.current && inputRef.current.value !== storedQuery) {
      inputRef.current.value = storedQuery;
    }
  }, [storedQuery, searchReset, view]);

  const submit = () => {
    const term = (inputRef.current?.value ?? "").trim();
    if (view === "searches") {
      if (inputRef.current) inputRef.current.value = term;
      setSearchesFilter(term);
      return;
    }
    if (view === "lists") {
      if (inputRef.current) inputRef.current.value = term;
      setLibraryItemFilter(term);
      return;
    }
    if (view === "favorites") {
      if (inputRef.current) inputRef.current.value = term;
      setCollectionFilter(term);
      return;
    }
    const kind = term === "" ? "trending" : ai ? "recommend" : "search";
    if (onHome) {
      // One query, four rows. A blank submit restores the cached set and
      // fires nothing, so the box is also Home's "reset" control.
      if (term === "") restoreHomeSet();
      else homeSearch(term, kind);
      return;
    }
    // An empty box is the explicit "show me trending now" action: it bypasses
    // the cached snapshot. A typed search never touches the snapshot.
    void loadContent(domain, kind, term, term === "");
  };

  return (
    <header
      className={cn(
        "app-header",
        view === "profile" && "profile-mode",
        !showSearch && "no-search"
      )}
    >
      {showSearch ? (
        <div className="search-bar">
          <input
            type="text"
            id="searchInput"
            className="search-input"
            placeholder="Search movies, books, music, games…"
            ref={inputRef}
            defaultValue={storedQuery}
            onKeyDown={(event) => {
              if (event.key === "Enter") submit();
            }}
          />
          {showQueryExtras ? (
            <>
              <button
                type="button"
                id="aiToggle"
                className="ai-toggle"
                aria-pressed={ai}
                aria-label="AI recommendations"
                title={ai ? "AI recommendations on" : "AI recommendations off"}
                onClick={toggleAi}
              >
                AI
              </button>
              <button
                type="button"
                id="surpriseBtn"
                className="surprise-btn"
                title="Draw a new set from three random saved items"
                onClick={() => void surprise()}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
                </svg>
                Surprise
              </button>
            </>
          ) : null}
          <button id="searchBtn" className="search-btn" onClick={submit}>
            Search
          </button>
        </div>
      ) : null}

      <div className="profile-bar">
        <button
          type="button"
          className="profile-back"
          id="profileBack"
          onClick={closeProfile}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m12 19-7-7 7-7" />
            <path d="M19 12H5" />
          </svg>
          Back
        </button>

        <button
          type="button"
          className="profile-edit"
          id="editProfile"
          aria-haspopup="dialog"
          aria-controls="editProfileDialog"
          aria-expanded={profile.editing}
          title="Edit profile"
          onClick={profile.editing ? cancelProfileEdit : startProfileEdit}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
          <span className="profile-edit-label">Edit Profile</span>
        </button>
      </div>

      <div className="quick-actions">
        <BackdropControls />
        <UserProfile
          id="profileBtn"
          menuId="account-popover"
          label="Profile"
          open={userOpen}
          onToggle={() => setUserOpen((open) => !open)}
          onClose={() => setUserOpen(false)}
          active={view === "profile"}
          actions={[
            {
              id: "profileMenuBtn",
              label: "Profile",
              icon: "◉",
              onSelect: openProfile,
            },
            {
              id: "settingsMenuBtn",
              label: "Settings",
              icon: "⚙",
              onSelect: openSettings,
            },
          ]}
        />
      </div>
    </header>
  );
}

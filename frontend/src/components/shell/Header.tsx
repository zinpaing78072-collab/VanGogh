import { useEffect, useRef } from "react";
import { useStore } from "../../app/store";
import {
  cancelProfileEdit,
  closeProfile,
  openProfile,
  restoreHomeSet,
  startProfileEdit,
  toggleAi,
} from "../../app/actions";
import { loadContent } from "../../hooks/useContent";
import { homeSearch, surprise } from "../../hooks/useHome";
import { cn } from "../../lib/cn";
import type { DomainKey } from "../../app/types";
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
 * Settings is the one destination with nothing to search, so the bar is left
 * out there and the header keeps only the notification + profile cluster. The
 * bar is conditional render, not CSS hiding: leaving Settings remounts the
 * input, and `defaultValue` hands the session's query straight back.
 */
export function Header({ domain }: HeaderProps) {
  const ai = useStore((state) => state.ai);
  const view = useStore((state) => state.view);
  const detailReturn = useStore((state) => state.detailReturn);
  const profile = useStore((state) => state.profile);
  // On Home the box mirrors Home's query; on a tab it mirrors that form's.
  const onHome = view === "home" || (view === "detail" && detailReturn === "home");
  const storedQuery = useStore((state) =>
    onHome ? state.home.query : state.sessions[state.activeDomain].browse.query
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const showSearch = view !== "settings";

  useEffect(() => {
    if (inputRef.current && inputRef.current.value !== storedQuery) {
      inputRef.current.value = storedQuery;
    }
  }, [storedQuery]);

  const submit = () => {
    const term = (inputRef.current?.value ?? "").trim();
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
    <header className={cn("app-header", view === "profile" && "profile-mode")}>
      {showSearch && (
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
          <button id="searchBtn" className="search-btn" onClick={submit}>
            Search
          </button>
        </div>
      )}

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
        <button
          type="button"
          className="icon-btn round"
          aria-label="Notifications"
          aria-disabled="true"
          title="Notifications (coming soon)"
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
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.7 21a2 2 0 0 1-3.4 0" />
          </svg>
        </button>
        <button
          type="button"
          className={cn("icon-btn round avatar", view === "profile" && "active")}
          id="profileBtn"
          aria-label="Profile"
          aria-current={view === "profile" ? "page" : undefined}
          title="Profile"
          onClick={openProfile}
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
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21v-1a8 8 0 0 1 16 0v1" />
          </svg>
        </button>
      </div>
    </header>
  );
}

import { useEffect, useRef, useState } from "react";
import { useStore } from "../../app/store";
import { cn } from "../../lib/cn";

/**
 * The My Books / My Games navigation bar.
 *
 * The My Music prototype's top bar, shared by the two local libraries: the
 * wordmark appears only once the sidebar has collapsed to icons, the nav items
 * switch the shelf's lane, and the right corner holds the + import popover, the
 * activity popover and the account menu. The bar owns its popovers; Escape
 * closes one before the page's own handler can leave the view.
 */

export interface LibraryNavItem {
  id: string;
  label: string;
  count?: number;
}

export interface LibraryNavAction {
  /** A stable id for the preview harness and tests. */
  id?: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  /** The first action is the primary one. */
  primary?: boolean;
  onClick: () => void;
}

export interface LibraryNavNote {
  title: string;
  text: string;
  time?: string;
}

interface LibraryNavBarProps {
  /** The wordmark's suffix, e.g. BOOKS. */
  tag: string;
  /** Accessible name for the nav landmark. */
  label: string;
  collapsed: boolean;
  items: readonly LibraryNavItem[];
  active: string;
  onSelect: (id: string) => void;
  /** The collapsed wordmark returns to the shelf's first lane. */
  onHome: () => void;
  add: {
    label: string;
    eyebrow: string;
    heading: string;
    actions: readonly LibraryNavAction[];
    note?: string;
  };
  notes: readonly LibraryNavNote[];
  onProfile: () => void;
  onSettings: () => void;
}

type Popover = "add" | "notes" | "user" | null;

/** The avatar fallback, the same initials My Music paints. */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "U";
}

export function LibraryNavBar({
  tag,
  label,
  collapsed,
  items,
  active,
  onSelect,
  onHome,
  add,
  notes,
  onProfile,
  onSettings,
}: LibraryNavBarProps) {
  const profile = useStore((state) => state.profile);
  const [open, setOpen] = useState<Popover>(null);

  // Escape closes the popover first. The page's Escape handler listens on the
  // document too; this capture-phase listener stops it while one is open.
  useEffect(() => {
    if (open === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  // A popover belongs to its page: a click anywhere else closes it.
  const barRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (barRef.current?.contains(event.target as Node)) return;
      setOpen(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const toggle = (next: Exclude<Popover, null>) => {
    setOpen((current) => (current === next ? null : next));
  };

  return (
    <header className="library-bar" ref={barRef} data-library-tag={tag}>
      {collapsed ? (
        <button
          type="button"
          className="library-bar-brand"
          title={`${label} home`}
          onClick={() => {
            setOpen(null);
            onHome();
          }}
        >
          <span className="library-bar-mark" aria-hidden="true">
            ◈
          </span>
          <span className="library-bar-word">VAN GOGH</span>
          <span className="library-bar-tag">{tag}</span>
        </button>
      ) : null}

      <nav className="library-bar-nav" aria-label={label}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={cn("library-bar-item", active === item.id && "is-active")}
            aria-current={active === item.id ? "page" : undefined}
            onClick={() => {
              setOpen(null);
              onSelect(item.id);
            }}
          >
            {item.label}
            {item.count && item.count > 0 ? (
              <span className="library-bar-count" aria-hidden="true">
                {item.count}
              </span>
            ) : null}
          </button>
        ))}
      </nav>

      <div className="library-bar-actions">
        <div className="library-bar-anchor">
          <button
            type="button"
            className="icon-btn library-bar-add"
            id={`${tag.toLowerCase()}-add-toggle`}
            aria-label={add.label}
            aria-haspopup="dialog"
            aria-expanded={open === "add"}
            title={add.label}
            onClick={() => toggle("add")}
          >
            ＋
          </button>
          {open === "add" ? (
            <div className="library-bar-popover" role="dialog" aria-label={add.label}>
              <header className="library-bar-popover-head">
                <div>
                  <div className="library-bar-eyebrow">{add.eyebrow}</div>
                  <h2>{add.heading}</h2>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Close ${add.label}`}
                  onClick={() => setOpen(null)}
                >
                  ×
                </button>
              </header>
              <div className="library-bar-shortcuts">
                {add.actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    className={cn("library-bar-action", action.primary && "is-primary")}
                    id={action.id}
                    disabled={action.disabled}
                    onClick={action.onClick}
                  >
                    <span>
                      {action.label}
                      {action.hint ? (
                        <span className="library-bar-action-hint">{action.hint}</span>
                      ) : null}
                    </span>
                  </button>
                ))}
              </div>
              {add.note ? (
                <p className="library-bar-note" role="status" aria-live="polite">
                  {add.note}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="library-bar-anchor">
          <button
            type="button"
            className="icon-btn library-bar-bell"
            aria-label="Notifications"
            aria-haspopup="dialog"
            aria-expanded={open === "notes"}
            title="Notifications"
            onClick={() => toggle("notes")}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6.5 9a5.5 5.5 0 0 1 11 0v3.2l1.6 2.6a.8.8 0 0 1-.7 1.2H5.6a.8.8 0 0 1-.7-1.2L6.5 12.2V9Z" />
              <path d="M10 19a2.2 2.2 0 0 0 4 0" />
            </svg>
          </button>
          {open === "notes" ? (
            <div className="library-bar-popover" role="dialog" aria-label="Notifications">
              <header className="library-bar-popover-head">
                <div>
                  <div className="library-bar-eyebrow">ACTIVITY</div>
                  <h2>Notifications</h2>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Close notifications"
                  onClick={() => setOpen(null)}
                >
                  ×
                </button>
              </header>
              <div className="library-bar-notes">
                {notes.length === 0 ? (
                  <p className="library-bar-note">Nothing to report yet.</p>
                ) : (
                  notes.map((note) => (
                    <div className="library-bar-note-row" key={note.title + note.text}>
                      <span className="library-bar-dot" aria-hidden="true" />
                      <div className="library-bar-note-main">
                        <strong>{note.title}</strong>
                        <span>{note.text}</span>
                      </div>
                      {note.time ? <span className="library-bar-note-time">{note.time}</span> : null}
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </div>

        <div className="library-bar-anchor">
          <button
            type="button"
            className="library-bar-avatar"
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={open === "user"}
            onClick={() => toggle("user")}
          >
            <span className="library-bar-orb">
              {profile.photo ? <img src={profile.photo} alt="" /> : initialsOf(profile.name)}
            </span>
            <span className="library-bar-name">{profile.name}</span>
            <span className="library-bar-caret" aria-hidden="true">
              ▾
            </span>
          </button>
          {open === "user" ? (
            <div className="library-bar-popover" role="menu" aria-label="Account menu">
              <div className="library-bar-user-card">
                <span className="library-bar-orb is-large">
                  {profile.photo ? <img src={profile.photo} alt="" /> : initialsOf(profile.name)}
                </span>
                <div>
                  <strong>{profile.name}</strong>
                  <span>@{profile.username}</span>
                </div>
              </div>
              <button
                type="button"
                className="library-bar-menu-row"
                role="menuitem"
                onClick={() => {
                  setOpen(null);
                  onProfile();
                }}
              >
                <span aria-hidden="true">◎</span> Profile
              </button>
              <button
                type="button"
                className="library-bar-menu-row"
                role="menuitem"
                onClick={() => {
                  setOpen(null);
                  onSettings();
                }}
              >
                <span aria-hidden="true">⚙</span> Settings
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

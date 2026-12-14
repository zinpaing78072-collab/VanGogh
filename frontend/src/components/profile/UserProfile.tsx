import { useEffect, useRef, type RefObject } from "react";
import { useStore } from "../../app/store";
import { cn } from "../../lib/cn";

export interface UserProfileAction {
  /** Optional DOM id, useful for the preview harness and tests. */
  id?: string;
  label: string;
  /** The small glyph the menu row draws before the label. */
  icon: string;
  onSelect: () => void;
  danger?: boolean;
}

interface UserProfileProps {
  /** The trigger's DOM id; every shell keeps a stable hook for its own tests. */
  id?: string;
  /** The popover's DOM id. */
  menuId?: string;
  /** The trigger's accessible name. */
  label?: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  actions: readonly UserProfileAction[];
  /** Lights the pill while the profile page is the current view. */
  active?: boolean;
}

/** The avatar fallback used everywhere the signed-in user is shown. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "U";
}

/**
 * The signed-in user's pill and account menu.
 *
 * My Music introduced the design (avatar + name + caret, opening a small
 * account menu); this is that exact markup, shared by the music top bar and the
 * app header so every page shows the same John. The caller owns `open`, because
 * My Music closes its other popovers when the account menu opens (and the app
 * header closes it when the view changes).
 */
export function UserProfile({
  id,
  menuId,
  label = "Account menu",
  open,
  onToggle,
  onClose,
  actions,
  active = false,
}: UserProfileProps) {
  const profile = useStore((state) => state.profile);
  const anchorRef = useRef<HTMLDivElement>(null);

  // A menu that survives a click elsewhere or an Escape is a trap; both are
  // handled here so the music bar and the app header behave identically.
  useCloseOnOutside(anchorRef, open, onClose);

  return (
    <div className="menu-anchor user-profile" ref={anchorRef}>
      <button
        type="button"
        className={cn("avatar-btn", active && "active")}
        id={id}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-current={active ? "page" : undefined}
        onClick={onToggle}
      >
        <span className="avatar">
          {profile.photo ? <img src={profile.photo} alt="" /> : initialsOf(profile.name)}
        </span>
        <span className="avatar-name">{profile.name}</span>
        <span className="avatar-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div
          className="popover user-popover"
          id={menuId}
          role="menu"
          aria-label="Account menu"
        >
          <div className="user-card">
            <span className="avatar avatar-lg">
              {profile.photo ? <img src={profile.photo} alt="" /> : initialsOf(profile.name)}
            </span>
            <div>
              <strong>{profile.name}</strong>
              <span>@{profile.username}</span>
            </div>
          </div>
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={cn("menu-row", action.danger && "danger")}
              id={action.id}
              role="menuitem"
              onClick={() => {
                onClose();
                action.onSelect();
              }}
            >
              <span aria-hidden="true">{action.icon}</span> {action.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Close the menu on an outside click or Escape, without stealing page keys. */
function useCloseOnOutside(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void
) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [ref, open, onClose]);
}

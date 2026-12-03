import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/cn";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function focusableItems(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
}

interface ProfileModalProps {
  /** The id of the element that names the dialog. */
  titleId: string;
  dialogId: string;
  /** Secondary dialog: a stronger scrim and a higher layer. */
  stacked?: boolean;
  /** The editor is still mounted behind the password dialog. */
  behind?: boolean;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * The shared portal shell for the two profile dialogs.
 *
 * The layer lives on `document.body`, outside `.app-shell`, so the page can
 * blur behind it while the dialog stays crisp. Escape is not handled here:
 * `escapeProfile` owns the three-stage stack (password → editor → page).
 */
export function ProfileModal({
  titleId,
  dialogId,
  stacked = false,
  behind = false,
  className,
  onClose,
  children,
}: ProfileModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      previousFocus.current?.focus();
    };
  }, []);

  useEffect(() => {
    if (behind) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const items = focusableItems(dialog);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [behind]);

  return createPortal(
    <div className={cn("pm-layer", stacked && "pm-layer-stacked")}>
      <div className="pm-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        className={cn("pm-dialog", behind && "pm-dialog-behind", className)}
        id={dialogId}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

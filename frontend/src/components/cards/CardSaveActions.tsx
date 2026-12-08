import { useCallback, useEffect, useRef, useState } from "react";
import { useSavedItem } from "../../hooks/useLibrary";
import { cn } from "../../lib/cn";
import type { LibraryDraft, LibraryForm } from "../../bridge/types";
import { CardMenu } from "./CardMenu";

interface CardSaveActionsProps {
  form: LibraryForm;
  id: string;
  /** The card's title, for the buttons' accessible names. */
  title: string;
  /** Built lazily: nothing is composed unless the user saves from the grid. */
  build: () => LibraryDraft;
  /**
   * A repeat copy of the card painted so a flowing Home rail has something to
   * scroll into. It looks and points the same as the first copy, but its
   * controls stay out of the tab order: the first copy already carries them.
   */
  decorative?: boolean;
}

function BookmarkIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3h12v18l-6-4-6 4z" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </svg>
  );
}

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
    </svg>
  );
}

/**
 * The save controls on a browse card: the bookmark adds/removes the row from My
 * Lists, the star flags it Favorite, and the ellipsis opens the collection
 * menu (right-clicking anywhere on the card does the same). All three write
 * through the same library store the detail pages and the queue use, so a card
 * saved here shows up immediately in My Lists and a detail page opened
 * afterwards reads it as saved.
 *
 * The wrapper stops the click so the card's own onClick does not open the
 * detail underneath the button. The contextmenu listener hangs on the card
 * itself, so the whole surface — not just this corner — opens the menu.
 */
export function CardSaveActions({
  form,
  id,
  title,
  build,
  decorative = false,
}: CardSaveActionsProps) {
  const saved = useSavedItem(form, id, build);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenuAt(null), []);

  useEffect(() => {
    const card = actionsRef.current?.closest<HTMLElement>(".movie-card");
    if (!card) return;
    const openAt = (event: MouseEvent) => {
      event.preventDefault();
      const rect = card.getBoundingClientRect();
      const keyboard = event.clientX === 0 && event.clientY === 0;
      setMenuAt({
        x: keyboard ? rect.left + rect.width / 2 : event.clientX,
        y: keyboard ? rect.top + Math.min(rect.height / 2, 120) : event.clientY,
      });
    };
    card.addEventListener("contextmenu", openAt);
    return () => card.removeEventListener("contextmenu", openAt);
  }, []);

  return (
    <div
      ref={actionsRef}
      className="card-actions"
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className={cn("card-action-btn", saved.watchlist && "active")}
        data-card-save={`${form}:${id}`}
        aria-pressed={saved.watchlist}
        tabIndex={decorative ? -1 : undefined}
        title={saved.watchlist ? "Remove from My Lists" : "Save to My Lists"}
        aria-label={
          saved.watchlist
            ? `Remove ${title} from My Lists`
            : `Save ${title} to My Lists`
        }
        onClick={saved.toggleWatchlist}
      >
        <BookmarkIcon filled={saved.watchlist} />
      </button>
      <button
        type="button"
        className={cn("card-action-btn", saved.favorite && "active")}
        data-card-favorite={`${form}:${id}`}
        aria-pressed={saved.favorite}
        tabIndex={decorative ? -1 : undefined}
        title={saved.favorite ? "Remove from Favorites" : "Add to Favorites"}
        aria-label={
          saved.favorite
            ? `Remove ${title} from Favorites`
            : `Add ${title} to Favorites`
        }
        onClick={saved.toggleFavorite}
      >
        <StarIcon filled={saved.favorite} />
      </button>
      <button
        type="button"
        className="card-action-btn"
        data-card-menu={`${form}:${id}`}
        aria-haspopup="dialog"
        aria-expanded={menuAt !== null}
        tabIndex={decorative ? -1 : undefined}
        title="Collections"
        aria-label={`File ${title} in collections`}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setMenuAt({ x: rect.right - 8, y: rect.bottom + 6 });
        }}
      >
        <MoreIcon />
      </button>
      {menuAt ? (
        <CardMenu
          title={title}
          collectionIds={saved.collectionIds}
          anchor={menuAt}
          build={build}
          onClose={closeMenu}
        />
      ) : null}
    </div>
  );
}

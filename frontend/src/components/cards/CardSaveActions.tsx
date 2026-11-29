import { useSavedItem } from "../../hooks/useLibrary";
import { cn } from "../../lib/cn";
import type { LibraryDraft, LibraryForm } from "../../bridge/types";

interface CardSaveActionsProps {
  form: LibraryForm;
  id: string;
  /** The card's title, for the buttons' accessible names. */
  title: string;
  /** Built lazily: nothing is composed unless the user saves from the grid. */
  build: () => LibraryDraft;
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
 * The two save controls on a browse card: the bookmark adds/removes the row
 * from My Lists, the star flags it Favorite. Both write through the same
 * library store the detail pages and the queue use, so a card saved here shows
 * up immediately in My Lists and a detail page opened afterwards reads it as
 * saved.
 *
 * The wrapper stops the click so the card's own onClick does not open the
 * detail underneath the button.
 */
export function CardSaveActions({ form, id, title, build }: CardSaveActionsProps) {
  const saved = useSavedItem(form, id, build);

  return (
    <div className="card-actions" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        className={cn("card-action-btn", saved.watchlist && "active")}
        data-card-save={`${form}:${id}`}
        aria-pressed={saved.watchlist}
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
    </div>
  );
}

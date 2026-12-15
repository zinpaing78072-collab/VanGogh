import { openSavedSet } from "../../app/actions";
import { useStore } from "../../app/store";
import { switchHome } from "../../app/navigation";
import type { DomainKey, SavedSearch } from "../../app/types";
import { DOMAINS } from "../../bridge/domains";
import { cn } from "../../lib/cn";
import {
  cardCount,
  firstCards,
  savedLabel,
  scopeShort,
  shelfCards,
  shownForms,
} from "../../lib/savedSearch";
import { BookPlaceholder, CoverPlaceholder, PosterPlaceholder } from "../cards/Placeholder";

interface MySearchesViewProps {
  hidden: boolean;
}

const OPEN_ICON = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m9 18 6-6-6-6" />
  </svg>
);

function thumbPlaceholder(form: DomainKey) {
  if (form === "movie" || form === "game") return <PosterPlaceholder />;
  if (form === "music") return <CoverPlaceholder />;
  return <BookPlaceholder />;
}

function SearchRow({ entry }: { entry: SavedSearch }) {
  const forms = shownForms(entry.shelves);
  const thumbs = firstCards(entry);
  const shown = thumbs.slice(0, 4);
  const extra = cardCount(entry.shelves) - shown.length;

  return (
    <button
      type="button"
      className="search-row"
      data-open={entry.id}
      aria-label={`Open saved search ${entry.name}`}
      onClick={() => openSavedSet(entry.id)}
    >
      <span className="search-row-main">
        <span className="search-row-name">{entry.name}</span>
        <span className="search-row-query">
          Query: <em>{entry.query.trim() === "" ? "trending" : `“${entry.query}”`}</em>
        </span>
        <span className="search-row-chips">
          <span className="search-chip scope-chip">{scopeShort(entry.scope)}</span>
          {forms.map((form) => (
            <span key={form} className="search-chip" data-form={form}>
              {DOMAINS[form].label} {shelfCards(entry.shelves, form).length}
            </span>
          ))}
          <span className="search-chip frozen-chip">frozen</span>
        </span>
      </span>

      <span className="search-row-thumbs" aria-hidden="true">
        {shown.map((thumb) => (
          <span key={thumb.form} className="search-row-thumb">
            {thumb.art ? (
              <img src={thumb.art} alt="" loading="lazy" decoding="async" />
            ) : (
              thumbPlaceholder(thumb.form)
            )}
          </span>
        ))}
        {extra > 0 ? <span className="search-row-more">+{extra}</span> : null}
      </span>

      <span className="search-row-side">
        <span className="search-row-date">{savedLabel(entry.savedAt)}</span>
        <span className="search-row-open">
          Open {OPEN_ICON}
        </span>
      </span>
    </button>
  );
}

/**
 * My Searches — the saved list.
 *
 * A library destination of its own: the app header's search box, no "new
 * search" button, one row per saved result set. Opening a row paints that set
 * from its frozen shelves; nothing here runs a query.
 */
export function MySearchesView({ hidden }: MySearchesViewProps) {
  const status = useStore((state) => state.searches.status);
  const error = useStore((state) => state.searches.error);
  const entries = useStore((state) => state.searches.entries);

  return (
    <main
      className={cn("container", "searches-container", hidden && "hidden")}
      id="searchesView"
    >
      <header className="searches-head">
        <p className="searches-eyebrow">Library // My Searches</p>
        <h1 className="searches-title">
          My Searches <span className="searches-count">{entries.length}</span>
        </h1>
        <p className="searches-lede">
          Queries you kept. Opening one paints its shelves exactly as saved, with
          no network call.
        </p>
      </header>

      {status === "error" ? (
        <p className="searches-notice is-error" role="status">
          {error || "Could not load saved searches."}
        </p>
      ) : null}

      {status === "loading" && entries.length === 0 ? (
        <p className="searches-hint" role="status">
          Reading saved searches…
        </p>
      ) : null}

      {status === "ready" && entries.length === 0 ? (
        <div className="searches-empty" id="emptySearches">
          <span className="searches-empty-mark" aria-hidden="true">
            ⌕
          </span>
          <p className="searches-empty-kicker">No saved searches</p>
          <h2>Keep a set you want to come back to</h2>
          <p>
            Run a search, then choose <strong>Save this search</strong>. Its
            shelves and artwork are kept together.
          </p>
          <button type="button" className="search-btn-ghost" onClick={switchHome}>
            Back to Home
          </button>
        </div>
      ) : null}

      {entries.length > 0 ? (
        <div className="search-list" id="savedSearches" aria-label="Saved searches">
          {entries.map((entry) => (
            <SearchRow key={entry.id} entry={entry} />
          ))}
        </div>
      ) : null}
    </main>
  );
}

import { useEffect, useState } from "react";
import { closeSavedSet, openDetail, setSearchesNotice } from "../../app/actions";
import { useStore } from "../../app/store";
import type { DomainKey, SavedSearch } from "../../app/types";
import { DOMAINS } from "../../bridge/domains";
import type { Book, Game, Movie, Song } from "../../bridge/types";
import { cn } from "../../lib/cn";
import {
  cardCount,
  cardKey,
  rerunQuery,
  savedLabel,
  shelfCards,
  shownForms,
} from "../../lib/savedSearch";
import { rerunSavedSearch } from "../../hooks/useSavedSearches";
import { BookCard } from "../cards/BookCard";
import { MusicCard } from "../cards/MusicCard";
import { PosterCard } from "../cards/PosterCard";
import { ProfileModal } from "../profile/ProfileModal";

interface SavedSearchViewProps {
  hidden: boolean;
}

const BACK_ICON = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m15 18-6-6 6-6" />
  </svg>
);

const UPDATE_ICON = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M21 12a9 9 0 1 1-3-6.7" />
    <path d="M21 4v5h-5" />
  </svg>
);

function SavedCard({
  form,
  item,
  index,
  art,
  onOpen,
}: {
  form: DomainKey;
  item: unknown;
  index: number;
  art: Record<string, string>;
  onOpen: () => void;
}) {
  const artwork = art[cardKey(form, item)];
  switch (form) {
    case "movie":
      return (
        <PosterCard
          domain="movie"
          item={item as Movie}
          index={index}
          artwork={artwork}
          onOpen={onOpen}
          rail
        />
      );
    case "game":
      return (
        <PosterCard
          domain="game"
          item={item as Game}
          index={index}
          artwork={artwork}
          onOpen={onOpen}
          rail
        />
      );
    case "music":
      return (
        <MusicCard item={item as Song} index={index} artwork={artwork} onOpen={onOpen} rail />
      );
    case "book":
      return (
        <BookCard item={item as Book} index={index} artwork={artwork} onOpen={onOpen} rail />
      );
  }
}

function SavedRail({
  form,
  cards,
  art,
}: {
  form: DomainKey;
  cards: unknown[];
  art: Record<string, string>;
}) {
  return (
    <section className="home-row" data-form={form} data-saved-row={form}>
      <div className="home-row-head">
        <h2 className="home-row-title">{DOMAINS[form].label}</h2>
      </div>
      <div
        className="home-rail"
        data-rail={form}
        aria-label={`${DOMAINS[form].label} saved picks`}
      >
        <div className="home-rail-track">
          <div className="home-rail-set">
            {cards.map((item, index) => (
              <SavedCard
                key={cardKey(form, item)}
                form={form}
                item={item}
                index={index}
                art={art}
                onOpen={() => {
                  window.scrollTo(0, 0);
                  openDetail(form, item);
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function MissingSet() {
  return (
    <div className="searches-empty" id="searchSetMissing">
      <p className="searches-empty-kicker">Saved search</p>
      <h2>This set is no longer here</h2>
      <p>It may have been replaced while another save was open.</p>
      <button type="button" className="search-btn-ghost" onClick={closeSavedSet}>
        Back to My Searches
      </button>
    </div>
  );
}

/**
 * One saved set: its frozen shelves, painted from the entry itself.
 *
 * The page is offline by construction — no request runs on open. Cards still
 * open the real per-form detail pages, which fetch live. Update is the one
 * action that goes back to the network, and it asks first.
 */
export function SavedSearchView({ hidden }: SavedSearchViewProps) {
  const entries = useStore((state) => state.searches.entries);
  const openId = useStore((state) => state.searches.openId);
  const updating = useStore((state) => state.searches.updating);
  const notice = useStore((state) => state.searches.notice);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const entry = openId ? entries.find((item) => item.id === openId) ?? null : null;

  // Escape is staged here: the confirm dialog first, then the set. The App
  // does not register an Escape for this view.
  useEffect(() => {
    if (hidden) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (confirmOpen) return; // The dialog's own effect closes it.
      closeSavedSet();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [hidden, confirmOpen]);

  if (!entry) {
    return (
      <main
        className={cn("container", "searches-container", hidden && "hidden")}
        id="searchSetView"
      >
        <MissingSet />
      </main>
    );
  }

  const forms = shownForms(entry.shelves);

  return (
    <main
      className={cn("container", "searches-container", hidden && "hidden")}
      id="searchSetView"
    >
      <button type="button" className="fav-back" id="backToSearches" onClick={closeSavedSet}>
        {BACK_ICON}
        My Searches
      </button>

      <header className="searches-head">
        <div className="searches-set-head">
          <div>
            <h1 className="searches-title">{entry.name}</h1>
            <p className="searches-set-meta">{savedLabel(entry.savedAt)}</p>
          </div>
          <button
            type="button"
            className="search-btn-primary"
            id="updateResultsBtn"
            disabled={updating}
            onClick={() => setConfirmOpen(true)}
          >
            {UPDATE_ICON}
            {updating ? "Updating…" : "Update results"}
          </button>
        </div>
      </header>

      {notice ? (
        <p className="searches-notice" role="status">
          {notice}
        </p>
      ) : null}

      {forms.length === 0 ? (
        <div className="searches-empty">
          <h2>This set has no cards</h2>
          <p>The query was saved as an empty answer. Update it to try again.</p>
        </div>
      ) : (
        <div className="searches-rows">
          {forms.map((form) => (
            <SavedRail
              key={form}
              form={form}
              cards={shelfCards(entry.shelves, form)}
              art={entry.art}
            />
          ))}
        </div>
      )}

      {confirmOpen ? (
        <UpdateDialog
          entry={entry}
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => {
            setConfirmOpen(false);
            setSearchesNotice("");
            void rerunSavedSearch(entry);
          }}
        />
      ) : null}
    </main>
  );
}

function UpdateDialog({
  entry,
  onClose,
  onConfirm,
}: {
  entry: SavedSearch;
  onClose: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <ProfileModal
      titleId="updateSearchTitle"
      dialogId="updateSearchDialog"
      className="pm-dialog-search"
      onClose={onClose}
    >
      <div className="pm-head">
        <div>
          <p className="pm-kicker">My Searches // Update</p>
          <h2 className="pm-title" id="updateSearchTitle">
            Run this query again?
          </h2>
        </div>
        <button type="button" className="pm-close" aria-label="Close" onClick={onClose}>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div className="pm-scroll">
        <p className="pm-lede">
          “{entry.name}” will run <strong>“{rerunQuery(entry) || "trending"}”</strong>{" "}
          again. Any cards that come back new are added to the front of each shelf;
          its {cardCount(entry.shelves)} saved cards are kept.
        </p>
        <p className="pm-hint">
          New cards go to the front of each shelf; the cards already saved are kept.
        </p>
      </div>
      <div className="pm-foot">
        <div className="pm-actions">
          <button type="button" className="pm-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pm-btn pm-btn-primary" onClick={onConfirm}>
            Update results
          </button>
        </div>
      </div>
    </ProfileModal>
  );
}

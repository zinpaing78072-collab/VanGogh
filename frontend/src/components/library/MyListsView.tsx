import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  openDetail,
  setLibraryFormFilter,
  setLibraryStatusFilter,
  toggleLibraryFavoritesOnly,
} from "../../app/actions";
import { useStore } from "../../app/store";
import type { LibraryFormFilter, LibraryItem, LibraryStatusFilter } from "../../app/types";
import { CardArtwork } from "../cards/CardShell";
import { BookPlaceholder, CoverPlaceholder, PosterPlaceholder } from "../cards/Placeholder";
import {
  advanceLibraryStatus,
  removeLibraryEntry,
  toggleLibraryFavorite,
  useLibraryArt,
} from "../../hooks/useLibrary";
import { cn } from "../../lib/cn";
import {
  FORM_LABELS,
  STATUS_LABELS,
  itemKey,
  nextStatus,
  shortSaved,
  sortBySaved,
} from "../../lib/library";
import { libraryCard } from "../../lib/libraryCard";

/**
 * My Lists — the v5 queue.
 *
 * One library across the four content forms, newest save first, filtered by a
 * status dropdown, form chips and a Favorites toggle. Each row is horizontal so
 * the artwork keeps its real shape: 2:3 for films, books and games, 1:1 for
 * albums. Every row opens its content form's detail view, and the three actions
 * favorite, advance and remove write straight to SQLite.
 */

const STATUS_FILTERS: LibraryStatusFilter[] = ["all", "want", "progress", "done"];

const FORM_FILTERS: Array<{ value: LibraryFormFilter; label: string }> = [
  { value: "all", label: "All forms" },
  { value: "movie", label: FORM_LABELS.movie },
  { value: "music", label: FORM_LABELS.music },
  { value: "book", label: FORM_LABELS.book },
  { value: "game", label: FORM_LABELS.game },
];

const STATUS_FILTER_LABELS: Record<LibraryStatusFilter, string> = {
  all: "All saved",
  ...STATUS_LABELS,
};

const STAR = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
  </svg>
);

const ADVANCE = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

const TRASH = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
  </svg>
);

const CHEVRON = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

function placeholderFor(form: LibraryItem["form"]): ReactNode {
  switch (form) {
    case "music":
      return <CoverPlaceholder />;
    case "book":
      return <BookPlaceholder />;
    default:
      return <PosterPlaceholder />;
  }
}

interface StatusMenuProps {
  counts: Record<LibraryStatusFilter, number>;
  value: LibraryStatusFilter;
}

function StatusMenu({ counts, value }: StatusMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="lib-status-wrap" ref={wrapRef}>
      <button
        type="button"
        className="lib-select lib-status-select"
        id="libraryStatusButton"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        Status <span className="lib-status-value">{STATUS_FILTER_LABELS[value]}</span>
        {CHEVRON}
      </button>
      <div className={cn("lib-menu", !open && "hidden")} id="libraryStatusMenu" role="menu">
        {STATUS_FILTERS.map((filter) => (
          <button
            key={filter}
            type="button"
            role="menuitemradio"
            aria-checked={filter === value}
            data-status-filter={filter}
            onClick={() => {
              setLibraryStatusFilter(filter);
              setOpen(false);
            }}
          >
            {STATUS_FILTER_LABELS[filter]}
            <span className="count" data-status-count={filter}>
              {counts[filter]}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

interface QueueCardProps {
  item: LibraryItem;
  index: number;
  artwork?: string;
}

function QueueCard({ item, index, artwork }: QueueCardProps) {
  const square = item.form === "music";
  const next = nextStatus(item.status);
  const open = () => openDetail(item.form, libraryCard(item));

  return (
    <article
      className="lib-qcard"
      data-status={item.status}
      data-id={itemKey(item)}
      style={{ "--i": index } as CSSProperties}
      tabIndex={0}
      role="button"
      aria-label={`Open ${item.title}`}
      onClick={open}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        open();
      }}
    >
      <CardArtwork
        className={cn("lib-qposter", square && "square")}
        alt={item.title}
        dataUri={artwork}
        placeholder={placeholderFor(item.form)}
      />

      <div className="lib-qcopy">
        <div className="lib-qtop">
          <span className={cn("lib-pill", `status-${item.status}`)}>
            {STATUS_LABELS[item.status]}
          </span>
          {item.favorite ? (
            <span className="lib-pill favorite">
              {STAR}
              Favorite
            </span>
          ) : null}
        </div>
        <div className="lib-qtitle">{item.title}</div>
        <div className="lib-qmeta">
          {[item.creator, item.year, item.meta].filter(Boolean).join(" · ")}
        </div>
        {item.note ? <p className="lib-qnote">{item.note}</p> : null}
        <div className="lib-qfoot">
          <span>{FORM_LABELS[item.form]}</span>
          <span className="dot" />
          <span>Saved {shortSaved(item.savedAt) || "—"}</span>
        </div>
        {item.status === "progress" ? (
          <div className="lib-qprogress">
            <i style={{ width: `${item.progress || 35}%` }} />
          </div>
        ) : null}
      </div>

      <div className="lib-qactions">
        <button
          type="button"
          className="lib-icon-btn"
          data-q-fav={itemKey(item)}
          aria-pressed={item.favorite}
          title={item.favorite ? "Remove from Favorites" : "Add to Favorites"}
          aria-label={item.favorite ? "Remove from Favorites" : "Add to Favorites"}
          onClick={(event) => {
            event.stopPropagation();
            void toggleLibraryFavorite(item);
          }}
        >
          {STAR}
        </button>
        <button
          type="button"
          className="lib-icon-btn"
          data-q-advance={itemKey(item)}
          title={`Move to ${STATUS_LABELS[next]}`}
          aria-label={`Move ${item.title} to ${STATUS_LABELS[next]}`}
          onClick={(event) => {
            event.stopPropagation();
            void advanceLibraryStatus(item);
          }}
        >
          {ADVANCE}
        </button>
        <button
          type="button"
          className="lib-icon-btn"
          data-q-remove={itemKey(item)}
          title="Remove"
          aria-label={`Remove ${item.title} from My Lists`}
          onClick={(event) => {
            event.stopPropagation();
            void removeLibraryEntry(item);
          }}
        >
          {TRASH}
        </button>
      </div>
    </article>
  );
}

interface MyListsViewProps {
  hidden: boolean;
}

export function MyListsView({ hidden }: MyListsViewProps) {
  const library = useStore((state) => state.library);
  useLibraryArt(hidden, library.items.length);

  const visible = sortBySaved(
    library.items.filter((item) => {
      if (library.statusFilter !== "all" && item.status !== library.statusFilter) return false;
      if (library.formFilter !== "all" && item.form !== library.formFilter) return false;
      if (library.favoritesOnly && !item.favorite) return false;
      return true;
    })
  );

  const counts: Record<LibraryStatusFilter, number> = {
    all: library.items.length,
    want: 0,
    progress: 0,
    done: 0,
  };
  library.items.forEach((item) => {
    counts[item.status] += 1;
  });

  return (
    <main className={cn("container", "lib-container", hidden && "hidden")} id="listsView">
      <div className="lib-pagehead">
        <div className="lib-heading">
          <p className="lib-eyebrow">Library</p>
          <h1 className="lib-title">My Lists</h1>
          <p className="lib-sub">
            Everything you saved, across films, music, books and games. One queue,
            filtered by status and form — the artwork keeps its real shape.
          </p>
        </div>
      </div>

      <div className="lib-counts" id="librarySummary" aria-live="polite">
        <span>
          <b>{counts.all}</b> saved
        </span>
        <span className="dot" />
        <span>
          <b>{counts.want}</b> want to
        </span>
        <span className="dot" />
        <span>
          <b>{counts.progress}</b> in progress
        </span>
        <span className="dot" />
        <span>
          <b>{counts.done}</b> finished
        </span>
      </div>

      <div className="lib-panel lib-toolbar">
        <StatusMenu counts={counts} value={library.statusFilter} />

        <div className="lib-chips" role="group" aria-label="Content form">
          {FORM_FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              className="lib-chip"
              data-queue-form={filter.value}
              aria-pressed={library.formFilter === filter.value}
              onClick={() => setLibraryFormFilter(filter.value)}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <div className="lib-toolbar-spacer" />

        <button
          type="button"
          className="lib-select"
          id="libraryFavoritesOnly"
          aria-pressed={library.favoritesOnly}
          title="Show favorites only"
          onClick={toggleLibraryFavoritesOnly}
        >
          {STAR}
          Favorites only
        </button>
      </div>

      {library.status === "error" ? (
        <div className="lib-empty" id="libraryEmpty">
          <strong>Could not load My Lists</strong>
          {library.error || "The library database is unavailable."}
        </div>
      ) : null}

      <div className="lib-queue" id="libraryQueue">
        {visible.map((item, index) => (
          <QueueCard
            key={itemKey(item)}
            item={item}
            index={index}
            artwork={library.art[itemKey(item)]}
          />
        ))}
      </div>

      {library.status !== "error" && visible.length === 0 ? (
        <div className="lib-empty" id="libraryEmpty">
          <strong>Nothing in this status</strong>
          Pick another status from the dropdown, or save a card from any content form.
        </div>
      ) : null}
    </main>
  );
}

import { useState, type CSSProperties } from "react";
import {
  openCollection,
  openDetail,
  openLibrary,
} from "../../app/actions";
import { useStore } from "../../app/store";
import type { Collection, LibraryItem } from "../../app/types";
import { CardArtwork } from "../cards/CardShell";
import { BookPlaceholder, CoverPlaceholder, PosterPlaceholder } from "../cards/Placeholder";
import { useLibraryArt } from "../../hooks/useLibrary";
import { cn } from "../../lib/cn";
import { FORM_LABELS, itemKey, sortBySaved } from "../../lib/library";
import { libraryCard } from "../../lib/libraryCard";

/**
 * Favorites — the shelves screen.
 *
 * Saved rows are filed into named collections; an item can hang in several
 * shelves, and the star is an independent flag. A lane shows every filed member
 * (starred or not), while "Unfiled" stays the starred rows that belong to no
 * shelf — a plain save lives in My Lists, not here. All filing happens on a
 * collection's page (the lanes carry no card controls), so a lane is: a header
 * with the Edit button, and the cards. The index jumps between lanes.
 */

const NEW_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

function placeholderFor(form: LibraryItem["form"]) {
  if (form === "movie") return <PosterPlaceholder />;
  if (form === "music") return <CoverPlaceholder />;
  return <BookPlaceholder />;
}

function LaneCard({
  item,
  artwork,
  index,
}: {
  item: LibraryItem;
  artwork?: string;
  index: number;
}) {
  const square = item.form === "music";
  return (
    <article
      className="fav-card"
      data-fav-card
      data-id={itemKey(item)}
      style={{ "--i": index } as CSSProperties}
      tabIndex={0}
      role="button"
      aria-label={`Open ${item.title}`}
      onClick={() => openDetail(item.form, libraryCard(item))}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        openDetail(item.form, libraryCard(item));
      }}
    >
      <CardArtwork
        className={cn("fav-art", square && "square")}
        alt={item.title}
        dataUri={artwork}
        placeholder={placeholderFor(item.form)}
      />
      <div className="fav-copy">
        <div className="fav-card-title">{item.title}</div>
        <div className="fav-card-meta">
          {[item.creator, item.year].filter(Boolean).join(" · ")}
        </div>
        <div className="fav-card-foot">{FORM_LABELS[item.form]}</div>
      </div>
    </article>
  );
}

function Lane({
  id,
  title,
  blurb,
  accent,
  items,
  art,
}: {
  id: number | null;
  title: string;
  blurb: string;
  accent: Collection["accent"] | null;
  items: LibraryItem[];
  art: Record<string, string>;
}) {
  return (
    <section className="fav-lane" id={`lane-${id ?? "unfiled"}`} data-lane={id ?? "unfiled"}>
      <div className="fav-lane-head">
        <div>
          <div className="fav-lane-title">
            <span
              className="fav-swatch"
              style={{ "--c": accent ? `var(--collection-${accent})` : "var(--text-muted)" } as CSSProperties}
              aria-hidden="true"
            />
            {title}
            <span className="fav-n">{items.length}</span>
          </div>
          <p className="fav-lane-desc">{blurb}</p>
        </div>
        {id !== null ? (
          <button
            type="button"
            className="fav-edit"
            data-collection-edit={id}
            onClick={() => openCollection(id)}
            aria-label={`Edit ${title}`}
          >
            Edit
          </button>
        ) : null}
      </div>
      <div className="fav-rail" role="list" aria-label={`${title} saved items`}>
        {items.map((item, index) => (
          <div role="listitem" key={itemKey(item)}>
            <LaneCard item={item} index={index} artwork={art[itemKey(item)]} />
          </div>
        ))}
        {items.length === 0 ? (
          <div className="fav-lane-empty">
            {id === null
              ? "No starred rows are waiting to be filed."
              : "Nothing filed yet — open it to add saved items."}
          </div>
        ) : null}
      </div>
    </section>
  );
}

const UNFILED_BLURB = "Starred, not filed yet. Open a collection to add saved items.";

interface FavoritesViewProps {
  hidden: boolean;
}

export function FavoritesView({ hidden }: FavoritesViewProps) {
  const library = useStore((state) => state.library);
  useLibraryArt(hidden, library.items.length);

  const saved = sortBySaved(library.items);
  const known = new Set(library.collections.map((collection) => collection.id));
  const shelvesOf = (item: LibraryItem) =>
    item.collectionIds.filter((id) => known.has(id));
  const filed = saved.filter((item) => shelvesOf(item).length > 0);
  const unfiled = saved.filter(
    (item) => item.favorite && shelvesOf(item).length === 0
  );
  const shown = saved.filter((item) => item.favorite || shelvesOf(item).length > 0);
  const hasShelves = library.collections.length > 0;

  const [activeJump, setActiveJump] = useState<string>("all");
  const jumpId =
    activeJump !== "all" && activeJump !== "unfiled" && !known.has(Number(activeJump))
      ? "all"
      : activeJump;

  const jump = (id: string) => {
    setActiveJump(id);
    const lane = document.getElementById(`lane-${id}`);
    if (!lane) return;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    lane.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };

  return (
    <main
      className={cn("container", "lib-container", "fav-container", hidden && "hidden")}
      id="favoritesView"
    >
      {library.status === "error" ? (
        <div className="lib-empty" id="favoritesEmpty">
          <strong>Could not load My Collections</strong>
          {library.error || "The library database is unavailable."}
        </div>
      ) : null}

      {library.status !== "error" && !hasShelves && shown.length === 0 ? (
        <div className="lib-empty" id="favoritesEmpty">
          <strong>Nothing filed yet</strong>
          Star something in My Saved, or open a collection and tick saved items.
          <button type="button" className="fav-new" id="favoritesToLists" onClick={() => openLibrary(false)}>
            Go to My Saved
          </button>
        </div>
      ) : null}

      {library.status !== "error" && (hasShelves || shown.length > 0) ? (
        <div className="fav-layout">
          <aside className="fav-index" id="favoritesIndex" aria-label="Collections">
            <p className="fav-index-label">Index</p>
            <button
              type="button"
              data-jump="all"
              className={cn(jumpId === "all" && "active")}
              onClick={() => jump("all")}
            >
              All collections <span className="fav-n">{shown.length}</span>
            </button>
            {library.collections.map((collection) => {
              const count = filed.filter((item) =>
                shelvesOf(item).includes(collection.id)
              ).length;
              return (
                <button
                  key={collection.id}
                  type="button"
                  data-jump={collection.id}
                  className={cn(jumpId === String(collection.id) && "active")}
                  onClick={() => jump(String(collection.id))}
                >
                  <span
                    className="fav-swatch"
                    style={{ "--c": `var(--collection-${collection.accent})` } as CSSProperties}
                    aria-hidden="true"
                  />
                  {collection.name} <span className="fav-n">{count}</span>
                </button>
              );
            })}
            <button
              type="button"
              data-jump="unfiled"
              className={cn(jumpId === "unfiled" && "active")}
              onClick={() => jump("unfiled")}
            >
              <span className="fav-swatch" style={{ "--c": "var(--text-muted)" } as CSSProperties} aria-hidden="true" />
              Unfiled <span className="fav-n">{unfiled.length}</span>
            </button>
            <button
              type="button"
              className="fav-index-new"
              id="newCollection"
              onClick={() => openCollection(null)}
            >
              {NEW_ICON}
              New collection
            </button>
          </aside>

          <div className="fav-lanes" id="favoritesLanes">
            {library.collections.map((collection) => (
              <Lane
                key={collection.id}
                id={collection.id}
                title={collection.name}
                blurb={collection.blurb}
                accent={collection.accent}
                items={filed.filter((item) => shelvesOf(item).includes(collection.id))}
                art={library.art}
              />
            ))}
            <Lane id={null} title="Unfiled" blurb={UNFILED_BLURB} accent={null} items={unfiled} art={library.art} />
          </div>
        </div>
      ) : null}
    </main>
  );
}

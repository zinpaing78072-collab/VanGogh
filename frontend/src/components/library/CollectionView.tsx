import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  closeCollection,
  focusCollection,
  openCreateFromCollection,
  openDetail,
} from "../../app/actions";
import { useStore } from "../../app/store";
import type { LibraryItem } from "../../app/types";
import type { CollectionAccent } from "../../bridge/types";
import {
  deleteCollectionShelf,
  saveCollectionDraft,
  toggleCollectionMember,
} from "../../hooks/useLibrary";
import { cn } from "../../lib/cn";
import { FORM_LABELS, itemKey, sortBySaved } from "../../lib/library";
import { libraryCard } from "../../lib/libraryCard";

/**
 * One collection's page: the only place saved items get filed.
 *
 * Name, colour and blurb save with one button (a draft has to exist before
 * anything can point at it). The membership checklist below writes each tick
 * immediately, the way the star does, so Back never loses a change. Delete
 * lives here with a sentence that promises the items themselves are safe.
 *
 * Membership belongs to a My Lists row, not to the star, so an unstarred save
 * can be filed too.
 */

const ACCENTS: Array<{ value: CollectionAccent; label: string }> = [
  { value: "pink", label: "Pink" },
  { value: "violet", label: "Violet" },
  { value: "cyan", label: "Cyan" },
  { value: "lime", label: "Lime" },
];

const BACK_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M15 6l-6 6 6 6" />
  </svg>
);

const DELETE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" />
  </svg>
);

interface CollectionViewProps {
  hidden: boolean;
}

export function CollectionView({ hidden }: CollectionViewProps) {
  const collectionId = useStore((state) => state.collectionId);
  const collections = useStore((state) => state.library.collections);
  const items = useStore((state) => state.library.items);
  const libraryStatus = useStore((state) => state.library.status);

  const stored = collectionId === null
    ? null
    : collections.find((collection) => collection.id === collectionId) ?? null;
  const members = useMemo(
    () =>
      stored
        ? sortBySaved(items).filter((item) => item.collectionIds.includes(stored.id))
        : [],
    [items, stored]
  );
  const missing = collectionId !== null && stored === null && libraryStatus === "ready";

  const [name, setName] = useState(stored?.name ?? "");
  const [accent, setAccent] = useState<CollectionAccent>(stored?.accent ?? "violet");
  const [blurb, setBlurb] = useState(stored?.blurb ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [query, setQuery] = useState("");

  // Switching shelves (or starting a fresh draft) reloads the fields; a reply
  // that only changed membership must not stomp what is being typed. The move
  // from a fresh draft to the row its first Save created is the same shelf, so
  // it keeps the "Saved" note and the text exactly as typed.
  const previousId = useRef<number | null>(null);
  useEffect(() => {
    const sameShelf = previousId.current !== null && previousId.current === collectionId;
    previousId.current = collectionId;
    if (sameShelf) return;
    setName(stored?.name ?? "");
    setAccent(stored?.accent ?? "violet");
    setBlurb(stored?.blurb ?? "");
    setError(null);
    setSaved(false);
    setConfirming(false);
    setQuery("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionId]);;

  const queue = useMemo(() => sortBySaved(items), [items]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return queue;
    return queue.filter((item) =>
      [item.title, item.creator, FORM_LABELS[item.form]]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    );
  }, [queue, query]);

  const member = (item: LibraryItem) =>
    collectionId !== null && item.collectionIds.includes(collectionId);

  const save = async () => {
    setSaving(true);
    setError(null);
    const reply = await saveCollectionDraft({
      id: stored ? String(stored.id) : "",
      name,
      accent,
      blurb,
    });
    setSaving(false);
    if (reply.status !== "ok") {
      setError(reply.error || "Could not save the collection.");
      return;
    }
    if (!stored) {
      const created = reply.collections.find(
        (collection) => collection.name === name.trim()
      );
      if (created) focusCollection(created.id);
    }
    setSaved(true);
  };

  const remove = async () => {
    if (!stored) return;
    const reply = await deleteCollectionShelf(stored.id);
    if (reply.status === "ok") {
      closeCollection();
      return;
    }
    setError(reply.error || "Could not delete the collection.");
    setConfirming(false);
  };

  return (
    <main
      className={cn("container", "lib-container", "fav-container", hidden && "hidden")}
      id="collectionView"
    >
      <button type="button" className="fav-back" id="collectionBack" onClick={closeCollection}>
        {BACK_ICON}
        My Collections
      </button>

      {missing ? (
        <div className="lib-empty" id="collectionMissing">
          <strong>This collection is gone</strong>
          It was deleted somewhere else. Back to My Collections to pick another one.
        </div>
      ) : null}

      {!missing ? (
        <>
          <p className="fav-eyebrow">
            Library // My Collections // {stored ? stored.name : "New collection"}
          </p>
          <div className="fav-head">
            <div>
              <h1 className="fav-title" id="collectionTitle">
                {stored ? stored.name : "New collection"}
              </h1>
              <p className="fav-lede">
                {stored
                  ? "Rename it, repaint it, or choose which saved items belong to it."
                  : "Name it, then tick the saved items that belong to it."}
              </p>
            </div>
          </div>

          <div className="coll-form" id="collectionForm">
            <label className="coll-field">
              <span>Name</span>
              <input
                type="text"
                id="collectionName"
                value={name}
                maxLength={60}
                placeholder="Neon Noir"
                onChange={(event) => {
                  setName(event.target.value);
                  setSaved(false);
                }}
              />
            </label>

            <div className="coll-field">
              <span>Colour</span>
              <div className="coll-accents" role="group" aria-label="Collection colour">
                {ACCENTS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={cn("coll-accent", accent === option.value && "active")}
                    style={{ "--c": `var(--collection-${option.value})` } as CSSProperties}
                    data-accent={option.value}
                    aria-pressed={accent === option.value}
                    aria-label={option.label}
                    title={option.label}
                    onClick={() => {
                      setAccent(option.value);
                      setSaved(false);
                    }}
                  />
                ))}
              </div>
            </div>

            <label className="coll-field coll-field-wide">
              <span>Description</span>
              <input
                type="text"
                id="collectionBlurb"
                value={blurb}
                maxLength={120}
                placeholder="Rain, chrome and bad decisions."
                onChange={(event) => {
                  setBlurb(event.target.value);
                  setSaved(false);
                }}
              />
            </label>

            <div className="coll-form-actions">
              <button
                type="button"
                className="fav-new"
                id="collectionSave"
                disabled={saving || name.trim().length === 0}
                onClick={() => void save()}
              >
                {stored ? "Save changes" : "Create collection"}
              </button>
              {stored ? (
                <button
                  type="button"
                  className="fav-edit"
                  id="collectionCreate"
                  disabled={members.length === 0}
                  title="Open Create with up to five works from this collection"
                  onClick={() =>
                    openCreateFromCollection(members, stored.name, members.length)
                  }
                >
                  Create from this
                </button>
              ) : null}
              {saved ? <span className="coll-saved" role="status">Saved</span> : null}
            </div>
            {error ? (
              <p className="coll-error" id="collectionError" role="alert">{error}</p>
            ) : null}
          </div>

          <section className="coll-members" aria-label="Saved items in this collection">
            <div className="coll-members-head">
              <h2>
                Saved items
                <span className="fav-n">
                  {collectionId === null ? "0" : queue.filter(member).length}
                </span>
              </h2>
              <input
                type="search"
                className="coll-search"
                id="collectionMemberSearch"
                value={query}
                placeholder="Search saved items…"
                aria-label="Search saved items"
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>

            {collectionId === null ? (
              <p className="coll-hint" id="collectionHint">
                Save the collection first, then the checkboxes appear.
              </p>
            ) : null}

            <ul className="coll-list" id="collectionMembers">
              {visible.map((item) => (
                <li className="coll-row" key={itemKey(item)}>
                  <label className="coll-tick">
                    <input
                      type="checkbox"
                      data-member={itemKey(item)}
                      checked={member(item)}
                      disabled={collectionId === null}
                      onChange={() => {
                        if (collectionId === null) return;
                        void toggleCollectionMember(collectionId, item);
                      }}
                    />
                    <span className="coll-row-copy">
                      <span className="coll-row-title">{item.title}</span>
                      <span className="coll-row-meta">
                        {[item.creator, item.year, FORM_LABELS[item.form]]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="coll-open"
                    aria-label={`Open ${item.title}`}
                    title={`Open ${item.title}`}
                    onClick={() => openDetail(item.form, libraryCard(item))}
                  >
                    Open
                  </button>
                </li>
              ))}
            </ul>

            {queue.length === 0 ? (
              <p className="coll-hint">No saved items yet — save something first.</p>
            ) : null}
          </section>

          {stored ? (
            <section className="coll-danger" aria-label="Delete collection">
              {!confirming ? (
                <button
                  type="button"
                  className="coll-delete"
                  id="collectionDelete"
                  onClick={() => setConfirming(true)}
                >
                  {DELETE_ICON}
                  Delete collection
                </button>
              ) : (
                <div className="coll-confirm" id="collectionConfirm">
                  <p>
                    Delete <strong>{stored.name}</strong>? Your saved items stay saved and
                    go back to Unfiled.
                  </p>
                  <div className="coll-confirm-actions">
                    <button type="button" className="coll-delete" onClick={() => void remove()}>
                      Delete
                    </button>
                    <button type="button" className="fav-edit" onClick={() => setConfirming(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import type { LibraryDraft } from "../../bridge/types";
import {
  createCollectionWith,
  toggleCardCollection,
  useCollections,
} from "../../hooks/useLibrary";
import { cn } from "../../lib/cn";

interface CardMenuProps {
  title: string;
  /** The shelves the card is already filed into; empty when unsaved. */
  collectionIds: number[];
  /** Viewport coordinates for the menu's top-left corner. */
  anchor: { x: number; y: number };
  build: () => LibraryDraft;
  onClose: () => void;
}

const CHECK_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m5 12 4 4L19 6" />
  </svg>
);

const PLUS_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/**
 * The card's collection menu: a portal at the pointer so a grid card's
 * overflow never clips it, with one tick per shelf and inline creation.
 *
 * Filing writes on the tick itself, the way the star does. A card that is not
 * in My Lists yet is saved first with its star off, so the menu can file a
 * plain save without turning it into a favorite. Escape and an outside
 * pointerdown both close the menu; the card underneath never opens its detail.
 */
export function CardMenu({
  title,
  collectionIds,
  anchor,
  build,
  onClose,
}: CardMenuProps) {
  const collections = useCollections();
  const held = collectionIds;

  const menuRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [pos, setPos] = useState(anchor);
  const [placed, setPlaced] = useState(false);
  const [adding, setAdding] = useState(collections.length === 0);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Clamp to the viewport after the menu has its real size, before paint.
  useLayoutEffect(() => {
    const node = menuRef.current;
    if (!node) return;
    const margin = 8;
    const rect = node.getBoundingClientRect();
    setPos({
      x: Math.max(margin, Math.min(anchor.x, window.innerWidth - rect.width - margin)),
      y: Math.max(margin, Math.min(anchor.y, window.innerHeight - rect.height - margin)),
    });
    setPlaced(true);
  }, [anchor.x, anchor.y]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const node = menuRef.current;
      if (node && !node.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The browse view also listens for Escape; the menu closes first.
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  useEffect(() => {
    if (adding) {
      inputRef.current?.focus();
    } else {
      firstRef.current?.focus();
    }
  }, [adding]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError(null);
    const reply = await createCollectionWith(trimmed, build());
    setCreating(false);
    if (reply.status !== "ok") {
      setError(reply.error || "Could not create the collection.");
      return;
    }
    setName("");
    setAdding(false);
  };

  return createPortal(
    <div
      ref={menuRef}
      className="card-menu"
      id="cardMenu"
      role="dialog"
      aria-label={`Collections for ${title}`}
      style={{ left: pos.x, top: pos.y, visibility: placed ? "visible" : "hidden" }}
    >
      <p className="card-menu-label">Collections</p>

      <div className="card-menu-list">
        {collections.map((collection, index) => {
          const member = held.includes(collection.id);
          return (
            <button
              key={collection.id}
              ref={index === 0 ? firstRef : undefined}
              type="button"
              className={cn("card-menu-item", member && "active")}
              data-collection={collection.id}
              aria-pressed={member}
              title={member ? `Remove from ${collection.name}` : `Add to ${collection.name}`}
              onClick={() => void toggleCardCollection(build(), collection.id)}
            >
              <span className="card-menu-tick" aria-hidden="true">
                {member ? CHECK_ICON : null}
              </span>
              <span className="card-menu-name">{collection.name}</span>
            </button>
          );
        })}
        {collections.length === 0 ? (
          <p className="card-menu-empty">No collections yet.</p>
        ) : null}
      </div>

      <div className="card-menu-foot">
        {adding ? (
          <form className="card-menu-create" onSubmit={(event) => void submit(event)}>
            <input
              ref={inputRef}
              type="text"
              value={name}
              maxLength={60}
              placeholder="New collection"
              aria-label="New collection name"
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
            <button type="submit" disabled={creating || name.trim().length === 0}>
              {creating ? "…" : "Create"}
            </button>
          </form>
        ) : (
          <button
            type="button"
            className="card-menu-item card-menu-new"
            data-card-menu-new
            onClick={() => {
              setAdding(true);
              setError(null);
            }}
          >
            <span className="card-menu-tick" aria-hidden="true">
              {PLUS_ICON}
            </span>
            <span className="card-menu-name">New collection</span>
          </button>
        )}
        {error ? (
          <p className="card-menu-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>,
    document.body
  );
}

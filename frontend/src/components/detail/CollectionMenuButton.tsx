import { useRef, useState } from "react";
import type { LibraryDraft } from "../../bridge/types";
import { cn } from "../../lib/cn";
import { CardMenu } from "../cards/CardMenu";

interface CollectionMenuButtonProps {
  /** The form's action class, so the button matches its own row. */
  className: string;
  title: string;
  /** The shelves the item is already filed into; empty when unsaved. */
  collectionIds: number[];
  build: () => LibraryDraft;
}

/**
 * A detail page's Collections action: the same menu a card opens on right-click,
 * anchored to this button. Filing writes immediately; an unsaved item is saved
 * first with its star off, so a detail page can file a plain save too. The
 * button stays lit while the item sits in at least one shelf.
 */
export function CollectionMenuButton({
  className,
  title,
  collectionIds,
  build,
}: CollectionMenuButtonProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={cn(className, collectionIds.length > 0 && "active")}
        data-action="collections"
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        onClick={() => {
          const rect = buttonRef.current?.getBoundingClientRect();
          if (!rect) return;
          setAnchor({ x: rect.left, y: rect.bottom + 6 });
        }}
      >
        <span aria-hidden="true">▤</span> Collections
      </button>
      {anchor ? (
        <CardMenu
          title={title}
          collectionIds={collectionIds}
          anchor={anchor}
          build={build}
          onClose={() => setAnchor(null)}
        />
      ) : null}
    </>
  );
}

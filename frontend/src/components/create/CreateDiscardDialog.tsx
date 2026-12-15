import { useEffect } from "react";
import { cancelCreateDiscard, confirmCreateDiscard } from "../../app/actions";
import { useStore } from "../../app/store";
import { CreateIcon } from "./CreateIcon";

/** The one navigation prompt: a dirty artifact may not be left silently. */
export function CreateDiscardDialog() {
  const open = useStore((state) => state.create.discardOpen);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancelCreateDiscard();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="cg-modal-backdrop"
      role="presentation"
      onClick={cancelCreateDiscard}
    >
      <div
        className="cg-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cgDiscardTitle"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="cgDiscardTitle">Discard unsaved changes?</h2>
        <p>
          This concept has edits that have not been saved. Leaving now loses them. Save
          first if you want to keep the file as it is.
        </p>
        <div className="cg-modal-actions">
          <button type="button" className="cg-btn" onClick={cancelCreateDiscard}>
            <CreateIcon name="pen" /> Keep editing
          </button>
          <button type="button" className="cg-btn danger" onClick={confirmCreateDiscard}>
            Discard changes
          </button>
        </div>
      </div>
    </div>
  );
}
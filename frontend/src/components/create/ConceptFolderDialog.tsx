import { useEffect } from "react";
import { cancelRootConfirm } from "../../app/actions";
import { useStore } from "../../app/store";
import { switchConceptRoot } from "../../hooks/useCreate";
import { folderName } from "../../lib/create";
import { CreateIcon } from "./CreateIcon";

/**
 * The one prompt a folder switch gets. It is the only place the "nothing moves"
 * rule becomes visible: the old folder keeps every file, it just stops being
 * listed.
 */
export function ConceptFolderDialog() {
  const path = useStore((state) => state.create.rootConfirm);

  useEffect(() => {
    if (!path) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancelRootConfirm();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [path]);

  if (!path) return null;

  return (
    <div className="cg-modal-backdrop" role="presentation" onClick={cancelRootConfirm}>
      <div
        className="cg-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cgRootTitle"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="cgRootTitle">Use “{folderName(path)}” for concepts?</h2>
        <p className="cg-modal-path">{path}</p>
        <p>
          Projects in this folder are listed instead. Files in your current folder stay
          where they are — nothing is moved or deleted.
        </p>
        <div className="cg-modal-actions">
          <button type="button" className="cg-btn" onClick={cancelRootConfirm}>
            <CreateIcon name="arrowLeft" /> Cancel
          </button>
          <button
            type="button"
            className="cg-btn primary"
            onClick={() => void switchConceptRoot(path)}
          >
            <CreateIcon name="folder" /> Switch folder
          </button>
        </div>
      </div>
    </div>
  );
}

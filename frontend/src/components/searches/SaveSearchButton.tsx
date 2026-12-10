import { useEffect, useRef, useState, type FormEvent } from "react";
import { openSavedSet } from "../../app/actions";
import { getState, useStore } from "../../app/store";
import type { SearchScope } from "../../bridge/types";
import {
  ALL_FORMS,
  savePrefill,
  scopeLabel,
  snapshotOf,
  type ResultSnapshot,
} from "../../lib/savedSearch";
import { saveSearchEntry } from "../../hooks/useSavedSearches";
import { ProfileModal } from "../profile/ProfileModal";

interface SaveSearchButtonProps {
  /** The page that owns the button: Home's four shelves or one form's. */
  scope: SearchScope;
}

const SAVE_ICON = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
    <path d="M17 21v-8H7v8M7 3v5h8" />
  </svg>
);

/**
 * "Save this search": freezes the result set the page is showing.
 *
 * The button reads only readiness and a card count; the snapshot itself is
 * taken on the click, so the dialog freezes exactly what the user saw. A name
 * already in the list comes back as a question — Replace or rename — and the
 * write is the same command either way.
 */
export function SaveSearchButton({ scope }: SaveSearchButtonProps) {
  const ready = useStore((state) =>
    scope === "home"
      ? state.home.status === "ready" &&
        ALL_FORMS.every((form) => state.home.rows[form].status === "ready")
      : state.sessions[scope].browse.status === "ready"
  );
  const cards = useStore((state) =>
    scope === "home"
      ? ALL_FORMS.reduce((sum, form) => sum + state.home.rows[form].items.length, 0)
      : state.sessions[scope].browse.items.length
  );

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"save" | "replace">("save");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<ResultSnapshot | null>(null);
  const [toast, setToast] = useState<{ text: string; id: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const input = inputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const start = () => {
    const shot = snapshotOf(getState(), scope);
    if (!shot.ready || shot.cards === 0) return;
    setSnapshot(shot);
    setMode("save");
    setName(savePrefill(shot));
    setError("");
    setBusy(false);
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    setError("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!snapshot || busy) return;
    const trimmed = name.trim();
    if (trimmed === "") {
      setError("Give this search a name.");
      inputRef.current?.focus();
      return;
    }

    setBusy(true);
    setError("");
    const outcome = await saveSearchEntry({
      id: null,
      name: trimmed,
      query: snapshot.query,
      scope: snapshot.scope,
      kind: snapshot.kind,
      shelves: snapshot.shelves,
      art: snapshot.art,
      replace: mode === "replace",
    });
    setBusy(false);

    if (outcome.status === "ok") {
      setOpen(false);
      setToast({ text: "Saved to My Searches.", id: outcome.entry.id });
      return;
    }
    if (outcome.status === "duplicate") {
      setMode("replace");
      return;
    }
    setError(outcome.error);
  };

  const disabled = !ready || cards === 0;

  return (
    <>
      <button
        type="button"
        className="search-btn-primary save-search-btn"
        id={scope === "home" ? "saveHomeSearch" : "saveBrowseSearch"}
        disabled={disabled}
        title={
          disabled
            ? "Wait for the shelves to finish loading"
            : "Keep this result set and its artwork"
        }
        onClick={start}
      >
        {SAVE_ICON}
        Save this search
      </button>

      {open && snapshot ? (
        <ProfileModal
          titleId="saveSearchTitle"
          dialogId="saveSearchDialog"
          className="pm-dialog-search"
          onClose={close}
        >
          <div className="pm-head">
            <div>
              <p className="pm-kicker">Library // My Searches</p>
              <h2 className="pm-title" id="saveSearchTitle">
                Save this search
              </h2>
            </div>
            <button type="button" className="pm-close" aria-label="Close" onClick={close}>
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

          <form className="pm-form" onSubmit={submit}>
            <div className="pm-scroll">
              <label className="pm-field pm-field-wide">
                <span className="pm-label">Name</span>
                <input
                  ref={inputRef}
                  className="pm-input"
                  id="saveSearchName"
                  type="text"
                  maxLength={60}
                  autoComplete="off"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <p className="pm-hint" id="saveSearchScope">
                This freezes <strong>{scopeLabel(snapshot.scope)}</strong>,{" "}
                {snapshot.cards} {snapshot.cards === 1 ? "card" : "cards"} and their
                artwork. Opening it later will not fetch.
              </p>
              {mode === "replace" ? (
                <p className="pm-error" id="saveSearchWarning">
                  A saved search with this name already exists. Rename it above, or
                  replace its shelves and artwork.
                </p>
              ) : null}
              <p className="pm-error" id="saveSearchError">
                {error}
              </p>
            </div>
            <div className="pm-foot">
              <div className="pm-actions">
                <button type="button" className="pm-btn" onClick={close}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="pm-btn pm-btn-primary"
                  id="saveSearchSubmit"
                  disabled={busy}
                >
                  {mode === "replace" ? "Replace search" : "Save search"}
                </button>
              </div>
            </div>
          </form>
        </ProfileModal>
      ) : null}

      {toast ? (
        <div className="search-toast" role="status" aria-live="polite">
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => {
              setToast(null);
              openSavedSet(toast.id);
            }}
          >
            Open
          </button>
        </div>
      ) : null}
    </>
  );
}

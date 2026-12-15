import { useEffect, useState } from "react";
import type { LocalMovieEpisode, LocalMovieKind } from "../../bridge/types";
import { cn } from "../../lib/cn";

/**
 * The two My Movies dialogs.
 *
 * `FolderKindDialog` is the question a folder import asks first: a film folder
 * keeps today's page and its video dropdown, a series folder becomes watched
 * episodes on a rail. `KeepEpisodeDialog` is the reverse trip: turning a series
 * into a film needs to know which episode stays as the row's video, because the
 * others remain stored for a switch back.
 *
 * Escape closes the dialog before it reaches the page's own handler, so the
 * detail stays open underneath.
 */
function useDialogEscape(open: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);
}

export function FolderKindDialog({
  open,
  idPrefix,
  title,
  note,
  onClose,
  onPick,
}: {
  open: boolean;
  idPrefix: string;
  title: string;
  note: string;
  onClose: () => void;
  onPick: (kind: LocalMovieKind) => void;
}) {
  useDialogEscape(open, onClose);
  if (!open) return null;
  return (
    <div className="mm-dialog-scrim" onClick={onClose}>
      <div
        className="mm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}Title`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="mm-dialog-head">
          <p className="mm-kicker">Add a folder</p>
          <h2 id={`${idPrefix}Title`}>{title}</h2>
          <p className="mm-dialog-note">{note}</p>
        </header>

        <div className="mm-dialog-options">
          <button
            type="button"
            className="mm-dialog-option"
            id={`${idPrefix}Movie`}
            data-action="pick-movie-folder"
            onClick={() => onPick("movie")}
          >
            <strong>Movie</strong>
            <span>One video plays. Any other videos stay in the dropdown.</span>
          </button>
          <button
            type="button"
            className="mm-dialog-option"
            id={`${idPrefix}Series`}
            data-action="pick-series-folder"
            onClick={() => onPick("series")}
          >
            <strong>TV series</strong>
            <span>Every video becomes an episode on the watch rail.</span>
          </button>
        </div>

        <button type="button" className="mm-dialog-cancel" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function KeepEpisodeDialog({
  open,
  title,
  episodes,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  episodes: LocalMovieEpisode[];
  onClose: () => void;
  onConfirm: (path: string) => void;
}) {
  const [chosen, setChosen] = useState("");

  useDialogEscape(open, onClose);

  // The chosen episode resets on close; while blank, the player's current
  // episode (or the first one) is the answer, so no effect has to sync state.
  const active = episodes.some((episode) => episode.path === chosen)
    ? chosen
    : (episodes.find((episode) => episode.selected) ?? episodes[0])?.path ?? "";

  if (!open) return null;
  return (
    <div className="mm-dialog-scrim" onClick={onClose}>
      <div
        className="mm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mmKeepEpisodeTitle"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="mm-dialog-head">
          <p className="mm-kicker">Switch to a movie</p>
          <h2 id="mmKeepEpisodeTitle">Which video stays as the movie?</h2>
          <p className="mm-dialog-note">
            {title} keeps its episodes and their progress, so switching back to a series loses
            nothing.
          </p>
        </header>

        {episodes.length === 0 ? (
          <p className="mm-dialog-note">This series has no episodes yet.</p>
        ) : (
          <div className="mm-dialog-list" role="radiogroup" aria-label="Episode to keep">
            {episodes.map((episode) => (
              <label
                key={episode.path}
                className={cn("mm-dialog-choice", active === episode.path && "is-active")}
              >
                <input
                  type="radio"
                  name="mmKeepEpisode"
                  value={episode.path}
                  checked={active === episode.path}
                  onChange={() => setChosen(episode.path)}
                />
                <span className="mm-dialog-choice-order">{episode.ordinal}</span>
                <span className="mm-dialog-choice-title">{episode.title}</span>
              </label>
            ))}
          </div>
        )}

        <div className="mm-dialog-actions">
          <button
            type="button"
            className="mm-action mm-action-primary"
            data-action="confirm-kind-movie"
            onClick={() => {
              setChosen("");
              onConfirm(active);
            }}
          >
            Use this video
          </button>
          <button
            type="button"
            className="mm-action"
            onClick={() => {
              setChosen("");
              onClose();
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

import type { RefObject } from "react";
import { SEEK_STEPS, isSeekStep, type SeekStep } from "../../lib/playerPrefs";
import type { VideoPlayerHandle } from "./VideoPlayer";

/**
 * The player strip under a film or series player.
 *
 * Video.js owns play, seek, volume and full screen, but a fixed-step skip, the
 * next episode and the settings a viewer sets once belong in the page's own
 * chrome where they are reachable without opening a menu. The step, auto-play
 * next and the default volume are page state (`hooks/usePlayerPrefs`), so the
 * arrow keys and these controls can never disagree and every later film and
 * episode opens with the same player.
 */
export function PlayerControls({
  player,
  label,
  step,
  onStepChange,
  autoNext,
  onAutoNextChange,
  volume,
  onVolumeChange,
  onPrevious,
  onNext,
}: {
  player: RefObject<VideoPlayerHandle | null>;
  label: string;
  step: SeekStep;
  onStepChange: (step: SeekStep) => void;
  /** A series offers the next-episode roll; a film passes nothing. */
  autoNext?: boolean;
  onAutoNextChange?: (autoNext: boolean) => void;
  /** The volume new players start at, 0..1. */
  volume?: number;
  onVolumeChange?: (volume: number) => void;
  onPrevious?: () => void;
  onNext?: () => void;
}) {
  return (
    <div className="mm-player-bar" role="group" aria-label={`${label} playback`}>
      {onPrevious || onNext ? (
        <div className="mm-player-episodes" role="group" aria-label="Episode controls">
          <button
            type="button"
            className="mm-action mm-action-quiet mm-episode-step"
            data-action="prev-episode"
            disabled={!onPrevious}
            aria-label="Previous episode"
            title="Previous episode"
            onClick={() => onPrevious?.()}
          >
            <span aria-hidden="true">«|</span> Prev
          </button>
          <button
            type="button"
            className="mm-action mm-action-quiet mm-episode-step"
            data-action="next-episode"
            disabled={!onNext}
            aria-label="Next episode"
            title="Next episode"
            onClick={() => onNext?.()}
          >
            Next <span aria-hidden="true">|»</span>
          </button>
        </div>
      ) : null}

      <button
        type="button"
        className="mm-action mm-seek"
        data-action="seek-back"
        aria-label={`Back ${step} seconds`}
        title={`Back ${step} seconds (←)`}
        onClick={() => player.current?.seekBy(-step)}
      >
        <span aria-hidden="true">«</span> {step}s
      </button>
      <button
        type="button"
        className="mm-action mm-seek"
        data-action="seek-forward"
        aria-label={`Forward ${step} seconds`}
        title={`Forward ${step} seconds (→)`}
        onClick={() => player.current?.seekBy(step)}
      >
        {step}s <span aria-hidden="true">»</span>
      </button>
      <span className="mm-player-keys">
        ←/→ skip · ↑/↓ volume · F full screen
      </span>

      <label className="mm-player-step">
        <span>Seek step</span>
        <select
          className="mm-player-step-select"
          data-action="seek-step"
          value={step}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (isSeekStep(next)) onStepChange(next);
          }}
        >
          {SEEK_STEPS.map((seconds) => (
            <option key={seconds} value={seconds}>
              {seconds} seconds
            </option>
          ))}
        </select>
      </label>

      {onVolumeChange ? (
        <label className="mm-player-volume">
          <span>Volume</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            data-action="player-volume"
            value={Math.round((volume ?? 0.8) * 100)}
            aria-label="Default volume"
            onChange={(event) => onVolumeChange(Number(event.target.value) / 100)}
          />
        </label>
      ) : null}

      {onAutoNextChange ? (
        <label className="mm-player-check">
          <input
            type="checkbox"
            data-action="auto-next"
            checked={Boolean(autoNext)}
            onChange={(event) => onAutoNextChange(event.target.checked)}
          />{" "}
          Auto-play next
        </label>
      ) : null}
    </div>
  );
}

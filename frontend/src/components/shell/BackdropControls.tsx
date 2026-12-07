import { useEffect, useRef, useState } from "react";
import { messageOf } from "../../lib/format";
import {
  BACKDROP_BLUR,
  BACKDROP_BRIGHTNESS,
  DEFAULT_BACKDROP,
  saveBackdrop,
  setBackdrop,
  useTheme,
  type BackdropTuning,
} from "../../theme/theme";

/**
 * The header's background control: one round toggle, two sliders.
 *
 * Brightness and blur apply to the .backdrop wrapper only, so the cards never
 * re-render a filter, and each theme remembers its own pair. The slider previews
 * live; the bridge save waits for a short pause so one drag is one file write.
 */

const SAVE_DELAY_MS = 300;

export function BackdropControls() {
  const { theme, backdrops } = useTheme();
  const tuning = backdrops[theme] ?? DEFAULT_BACKDROP;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    // Capture so an open control swallows Escape before the view handlers that
    // also listen on document (Settings closes on the same key).
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const change = (patch: Partial<BackdropTuning>) => {
    const next = { ...tuning, ...patch };
    setError("");
    setBackdrop(theme, next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void saveBackdrop(theme, next).catch((reason) => setError(messageOf(reason)));
    }, SAVE_DELAY_MS);
  };

  const brightness = Math.round(tuning.brightness * 100);
  const blur = Math.round(tuning.blur);

  return (
    <div className="backdrop-control" ref={wrapRef}>
      <button
        type="button"
        id="backdropBtn"
        className="icon-btn round"
        aria-label="Artwork brightness and blur"
        aria-expanded={open}
        aria-controls="backdropPanel"
        title="Background"
        onClick={() => setOpen((current) => !current)}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      </button>

      <div
        className="backdrop-menu"
        id="backdropPanel"
        role="group"
        aria-label="Background"
        hidden={!open}
      >
        <p className="backdrop-title">Background</p>

        <label className="backdrop-field" htmlFor="backdropBrightness">
          <span className="backdrop-field-head">
            Brightness <output htmlFor="backdropBrightness">{brightness}%</output>
          </span>
          <input
            id="backdropBrightness"
            type="range"
            min={BACKDROP_BRIGHTNESS.min * 100}
            max={BACKDROP_BRIGHTNESS.max * 100}
            step={BACKDROP_BRIGHTNESS.step * 100}
            value={brightness}
            onChange={(event) => change({ brightness: Number(event.target.value) / 100 })}
          />
        </label>

        <label className="backdrop-field" htmlFor="backdropBlur">
          <span className="backdrop-field-head">
            Blur <output htmlFor="backdropBlur">{blur}px</output>
          </span>
          <input
            id="backdropBlur"
            type="range"
            min={BACKDROP_BLUR.min}
            max={BACKDROP_BLUR.max}
            step={BACKDROP_BLUR.step}
            value={blur}
            onChange={(event) => change({ blur: Number(event.target.value) })}
          />
        </label>

        <p className="backdrop-status" role="status" aria-live="polite">
          {error}
        </p>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../../../lib/cn";
import type { Track } from "../../../lib/music";
import { useTheme } from "../../../theme/theme";
import { FullscreenIcon } from "../playerIcons";
import { myMusicPlayer } from "../transport";
import { VIZ_MODES, Visualizer, readPalette, type VizMode } from "./visualizer";

/**
 * The Now playing stage.
 *
 * React owns the chrome (mode tabs, HUD switch); the canvas loop and vendor
 * lifecycles live in `Visualizer`. The HUD is written through refs because it
 * ticks at 12 Hz and must not re-render the view.
 */
export function VisualizerStage({ track, active }: { track: Track | null; active: boolean }) {
  const { theme } = useTheme();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const waveHostRef = useRef<HTMLDivElement>(null);
  const threeHostRef = useRef<HTMLDivElement>(null);
  const hudValueRef = useRef<HTMLSpanElement>(null);
  const hudBarRef = useRef<HTMLElement>(null);
  const hudReadoutRef = useRef<HTMLSpanElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);
  const vizRef = useRef<Visualizer | null>(null);

  const [mode, setMode] = useState<VizMode>("spectrum");
  const [status, setStatus] = useState("Web Audio ready");
  const [hud, setHud] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    const waveHost = waveHostRef.current;
    const threeHost = threeHostRef.current;
    if (!canvas || !wrapper || !waveHost || !threeHost) return;

    let instance: Visualizer;
    try {
      instance = new Visualizer({
        canvas,
        wrapper,
        waveHost,
        threeHost,
        palette: readPalette(),
        getProgress: () => {
          const snapshot = myMusicPlayer.snapshot();
          return snapshot.duration > 0 ? snapshot.seconds / snapshot.duration : 0;
        },
        onSeek: (ratio) => {
          const snapshot = myMusicPlayer.snapshot();
          if (snapshot.duration > 0) myMusicPlayer.seek(ratio * snapshot.duration);
        },
        onFrame: (frame, current) => {
          const value = hudValueRef.current;
          if (value) value.textContent = current.toUpperCase();
          const bar = hudBarRef.current;
          if (bar) bar.style.width = Math.round(Math.min(1, frame.energy) * 100) + "%";
          const readout = hudReadoutRef.current;
          if (readout) {
            const pct = (value: number) => Math.round(Math.min(1, value) * 100);
            readout.textContent = `B ${pct(frame.bass)} · M ${pct(frame.mid)} · T ${pct(frame.treble)}`;
          }
        },
        onStatus: setStatus,
      });
    } catch (error) {
      console.warn("[visualizer] the stage could not start", error);
      if (statusRef.current) statusRef.current.textContent = "Visualizer unavailable";
      return;
    }

    vizRef.current = instance;
    return () => {
      vizRef.current = null;
      instance.destroy();
    };
  }, []);

  useEffect(() => {
    vizRef.current?.setActive(active);
  }, [active]);

  useEffect(() => {
    vizRef.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    vizRef.current?.setTrack(track);
  }, [track]);

  // A theme swap repaints the canvas; the skin sheet may still be loading when
  // the theme id lands, so read the tokens on the next frame.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      vizRef.current?.setPalette(readPalette());
    });
    return () => window.cancelAnimationFrame(frame);
  }, [theme]);

  useEffect(() => {
    const onChange = () => {
      setFullscreen(document.fullscreenElement === wrapperRef.current);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    try {
      if (document.fullscreenElement === wrapper) await document.exitFullscreen();
      else await wrapper.requestFullscreen();
    } catch {
      setStatus("Fullscreen is not available here");
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && target.closest("input, select, textarea, button, a, [contenteditable]")) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "f") {
        event.preventDefault();
        void toggleFullscreen();
      } else if (key === "v") {
        event.preventDefault();
        setMode((current) => {
          const index = VIZ_MODES.findIndex((item) => item.id === current);
          return VIZ_MODES[(index + 1) % VIZ_MODES.length]?.id ?? "spectrum";
        });
      } else if (event.key === " ") {
        event.preventDefault();
        myMusicPlayer.toggle();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, toggleFullscreen]);

  return (
    <section className="stage panel" id="stage">
      <div className="stage-head">
        <div className="mode-tabs" id="mode-tabs" role="group" aria-label="Visualizer mode">
          {VIZ_MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn("mode-tab", mode === item.id && "is-active")}
              data-mode={item.id}
              aria-pressed={mode === item.id}
              title={item.hint}
              onClick={() => setMode(item.id)}
            >
              <strong>{item.label}</strong>
              <small>{item.hint}</small>
            </button>
          ))}
        </div>
        <div className="stage-tools">
          <label className="switch">
            <input
              type="checkbox"
              id="hud-toggle"
              checked={hud}
              onChange={(event) => setHud(event.target.checked)}
            />{" "}
            HUD
          </label>
          <button
            type="button"
            className="icon-btn"
            id="fullscreen-btn"
            aria-label="Fullscreen visualizer"
            title="Fullscreen visualizer (F)"
            onClick={() => void toggleFullscreen()}
          >
            <FullscreenIcon />
          </button>
        </div>
      </div>

      <div className="viz-wrap" id="viz-wrap" data-mode={mode} ref={wrapperRef}>
        <canvas id="viz-canvas" aria-label="Audio visualizer" ref={canvasRef} />
        <div className="wavesurfer-host" id="wavesurfer-host" ref={waveHostRef} />
        <div className="three-host" id="three-host" ref={threeHostRef} />
        <div className={cn("viz-hud", !hud && "is-hidden")} id="viz-hud">
          <span className="hud-label">VISUALIZER</span>
          <span className="hud-value" id="hud-mode" ref={hudValueRef}>
            SPECTRUM
          </span>
          <span className="hud-meter">
            <i id="hud-bar" ref={hudBarRef} />
          </span>
          <span className="hud-readout" id="hud-readout" ref={hudReadoutRef}>
            B 0 · M 0 · T 0
          </span>
        </div>
        {fullscreen && (
          <button
            type="button"
            className="btn ghost viz-exit"
            onClick={() => void toggleFullscreen()}
          >
            Exit fullscreen
          </button>
        )}
      </div>

      <div className="viz-foot">
        <span id="viz-status" ref={statusRef}>{status}</span>
        <span className="kbd-hint">F fullscreen · V cycle visualizer · Space play/pause</span>
      </div>
    </section>
  );
}

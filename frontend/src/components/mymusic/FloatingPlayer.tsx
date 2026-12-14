import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { openMyMusic } from "../../app/actions";
import { useHiatusActive } from "../../app/hiatus";
import { useStore } from "../../app/store";
import { cn } from "../../lib/cn";
import { formatTime } from "../../lib/format";
import { EMPTY_COVER, coverSrc } from "./covers";
import { MiniVisualizer } from "./MiniVisualizer";
import {
  dismissMiniPlayer,
  moveMiniPlayer,
  noteMiniTrack,
  showMiniPlayer,
  setMiniVisualizer,
  useMiniPlayer,
} from "./miniPlayer";
import {
  CloseIcon,
  FullscreenIcon,
  GripIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
} from "./playerIcons";
import { myMusicPlayer, usePlayerValue } from "./transport";

const EDGE = 10;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(Math.max(min, max), value));
}

/**
 * The small player that survives leaving My Music.
 *
 * It is `position: fixed`, so it floats over every view, and it is dragged by
 * its own grip rather than a title bar. Closing obeys the Settings switch:
 * with "stop when closed" on, the X pauses the transport as it hides; with it
 * off, the music keeps playing and the window can be recalled from Settings or
 * by opening My Music again.
 */
export function FloatingPlayer() {
  const view = useStore((state) => state.view);
  const track = usePlayerValue((player) => player.track);
  const playing = usePlayerValue((player) => player.playing);
  const seconds = usePlayerValue((player) => player.seconds);
  const duration = usePlayerValue((player) => player.duration);
  const prefs = useMiniPlayer();
  // Hiatus hides the window and, more importantly, unmounts the mini
  // spectrum: its rAF loop must not run while a game has the machine.
  const hiatus = useHiatusActive();

  const panelRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    dx: number;
    dy: number;
    width: number;
    height: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const trackId = track?.id ?? "";

  // A new track is a reason to reappear even if the last window was dismissed.
  useEffect(() => {
    noteMiniTrack(trackId);
  }, [trackId]);

  // Visiting the full player means the user has seen the controls; leaving it
  // should bring the floating window back.
  useEffect(() => {
    if (view === "mymusic") showMiniPlayer();
  }, [view]);

  // A shrunken window must not strand the player off-screen.
  useEffect(() => {
    if (prefs.x === null || prefs.y === null) return;
    const keepVisible = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      const x = clamp(prefs.x ?? EDGE, EDGE, window.innerWidth - rect.width - EDGE);
      const y = clamp(prefs.y ?? EDGE, EDGE, window.innerHeight - rect.height - EDGE);
      if (x !== prefs.x || y !== prefs.y) moveMiniPlayer(Math.round(x), Math.round(y));
    };
    keepVisible();
    window.addEventListener("resize", keepVisible);
    return () => window.removeEventListener("resize", keepVisible);
  }, [prefs.x, prefs.y]);

  if (hiatus || view === "mymusic" || !track || prefs.dismissed) return null;

  const art = track.cover || coverSrc(track.album);
  const total = Math.max(0, duration);
  const elapsed = Math.min(total, Math.max(0, seconds));
  const progress = total > 0 ? (elapsed / total) * 100 : 0;

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    event.preventDefault();
  };

  const dragMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const x = clamp(event.clientX - drag.dx, EDGE, window.innerWidth - drag.width - EDGE);
    const y = clamp(event.clientY - drag.dy, EDGE, window.innerHeight - drag.height - EDGE);
    moveMiniPlayer(Math.round(x), Math.round(y));
  };

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const moveByKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const panel = panelRef.current;
    if (!panel) return;
    const step = event.shiftKey ? 48 : 16;
    const delta =
      event.key === "ArrowLeft"
        ? { x: -step, y: 0 }
        : event.key === "ArrowRight"
          ? { x: step, y: 0 }
          : event.key === "ArrowUp"
            ? { x: 0, y: -step }
            : event.key === "ArrowDown"
              ? { x: 0, y: step }
              : null;
    if (!delta) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    const x = clamp(rect.left + delta.x, EDGE, window.innerWidth - rect.width - EDGE);
    const y = clamp(rect.top + delta.y, EDGE, window.innerHeight - rect.height - EDGE);
    moveMiniPlayer(Math.round(x), Math.round(y));
  };

  const close = () => {
    if (prefs.stopOnClose) myMusicPlayer.pause();
    dismissMiniPlayer();
  };

  return (
    <section
      className={cn(
        "mini-player",
        (prefs.x === null || prefs.y === null) && "is-corner",
        dragging && "is-dragging"
      )}
      id="mini-player"
      aria-label="Floating player"
      style={prefs.x === null || prefs.y === null ? undefined : { left: prefs.x, top: prefs.y }}
      ref={panelRef}
    >
      <header className="mini-head">
        <button
          type="button"
          className="mini-grip"
          aria-label="Move floating player"
          title="Drag to move · arrow keys nudge"
          onPointerDown={startDrag}
          onPointerMove={dragMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={moveByKey}
        >
          <GripIcon />
        </button>
        <span className="mini-label">NOW PLAYING</span>
        <div className="mini-head-actions">
          <button
            type="button"
            className="mini-tool"
            aria-label="Open My Music"
            title="Maximize — return to My Music"
            onClick={() => openMyMusic()}
          >
            <FullscreenIcon />
          </button>
          <button
            type="button"
            className="mini-tool"
            aria-label={prefs.visualizer ? "Hide visualizer" : "Show visualizer"}
            aria-pressed={prefs.visualizer}
            title={prefs.visualizer ? "Show cover" : "Show visualizer"}
            onClick={() => setMiniVisualizer(!prefs.visualizer)}
          >
            Viz
          </button>
          <button
            type="button"
            className="mini-tool"
            aria-label="Close floating player"
            title="Close floating player"
            onClick={close}
          >
            <CloseIcon />
          </button>
        </div>
      </header>

      <button
        type="button"
        className="mini-body"
        title="Open My Music"
        onClick={() => openMyMusic()}
      >
        {prefs.visualizer ? (
          <span className="mini-media">
            <MiniVisualizer playing={playing} />
          </span>
        ) : (
          <img className="mini-media" src={art || EMPTY_COVER} alt="" draggable={false} />
        )}
        <span className="mini-track">
          <strong className="mini-title">{track.title}</strong>
          <span className="mini-artist">
            {track.artist} · {track.album}
          </span>
        </span>
      </button>

      <span className="mini-progress" aria-hidden="true">
        <i style={{ width: progress + "%" }} />
      </span>

      <footer className="mini-controls">
        <button
          type="button"
          className="mini-btn"
          aria-label="Previous track"
          title="Previous track"
          onClick={() => myMusicPlayer.previous()}
        >
          <PrevIcon />
        </button>
        <button
          type="button"
          className="mini-btn is-play"
          aria-label={playing ? "Pause" : "Play"}
          aria-pressed={playing}
          title={playing ? "Pause" : "Play"}
          onClick={() => myMusicPlayer.toggle()}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button
          type="button"
          className="mini-btn"
          aria-label="Next track"
          title="Next track"
          onClick={() => myMusicPlayer.next()}
        >
          <NextIcon />
        </button>
        <span className="mini-time">
          {formatTime(elapsed)} / {formatTime(total)}
        </span>
      </footer>
    </section>
  );
}

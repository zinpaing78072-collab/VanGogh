import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from "react";
import videojs from "video.js";
import type Player from "video.js/dist/types/player";
import "video.js/dist/video-js.css";
import { cn } from "../../lib/cn";
import { clampVolume, PLAYER_DEFAULTS } from "../../lib/playerPrefs";

/**
 * The in-app video player, inline in a movie's detail page.
 *
 * Video.js paints the local file the loopback server streams. The reader is a
 * pane of the detail page rather than a modal: opening it lays the video beside
 * the movie's tiles, and closing it saves the position so the row resumes where
 * it stopped.
 *
 * The library's own controls (play, seek, volume, playback rate, full screen)
 * are Video.js's, restyled by `mymovies.css` through the role tokens so a skin
 * repaints the pane without the player knowing which one is active.
 */

export interface VideoPlayerHandle {
  /** Move the running video by `delta` seconds, clamped to the file. */
  seekBy(delta: number): void;
  /** Jump straight to a second; a negative or past-end value is clamped. */
  seekTo(seconds: number): void;
}

export interface VideoPlayerProps {
  /** The loopback URL that serves the file with byte ranges. */
  src: string;
  title: string;
  /** Seconds already watched; the player seeks here once metadata lands. */
  startAt?: number;
  /** Called on pause, on a sparse timeupdate, on end and when disconnected. */
  onProgress?: (position: number, duration: number, ended: boolean) => void;
  onEnded?: () => void;
  className?: string;
  /** Seconds an arrow-key skip moves; the page's chosen seek step. */
  seekStep?: number;
  /** Begin playing as soon as the file is ready (an auto-advanced episode). */
  autoPlay?: boolean;
  /** The volume a new player starts at, 0..1; live changes follow. */
  volume?: number;
  /** The page's skip buttons reach the running player through this ref. */
  ref?: Ref<VideoPlayerHandle>;
}

/** Local videos are addressed by extension; the server does not sniff. */
const TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  wmv: "video/x-ms-wmv",
  mpg: "video/mpeg",
  mpeg: "video/mpeg",
  m2ts: "video/mp2t",
  ts: "video/mp2t",
};

export function videoType(path: string): string {
  const clean = String(path || "").split(/[?#]/)[0] ?? "";
  const dot = clean.lastIndexOf(".");
  const extension = dot >= 0 ? clean.slice(dot + 1).toLowerCase() : "";
  return TYPES[extension] ?? "video/mp4";
}

/** A seek write every five seconds plus each pause/end is enough to resume. */
const SAVE_EVERY_MS = 5000;

export function VideoPlayer({
  src,
  title,
  startAt = 0,
  onProgress,
  onEnded,
  className,
  seekStep = 10,
  autoPlay = false,
  volume = PLAYER_DEFAULTS.volume,
  ref,
}: VideoPlayerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<Player | null>(null);
  // Callbacks travel by ref: the player is created once per source, so a
  // re-render must not re-register or restart the file.
  const progressRef = useRef(onProgress);
  const endedRef = useRef(onEnded);
  const lastSaveRef = useRef(0);
  // The arrow keys read the step live, so choosing another one mid-episode
  // changes the next skip without touching the running player.
  const stepRef = useRef(Number(seekStep) || 10);
  // The creation options read these once; later changes follow through the
  // live-volume effect instead of rebuilding the player under the episode.
  const autoPlayRef = useRef(autoPlay);
  const volumeRef = useRef(clampVolume(volume));

  useEffect(() => {
    progressRef.current = onProgress;
    endedRef.current = onEnded;
  }, [onProgress, onEnded]);

  useEffect(() => {
    stepRef.current = Number(seekStep) || 10;
  }, [seekStep]);

  useEffect(() => {
    const next = clampVolume(volume);
    volumeRef.current = next;
    playerRef.current?.volume(next);
  }, [volume]);

  const save = useCallback((ended: boolean) => {
    const player = playerRef.current;
    if (!player) return;
    const position = Number(player.currentTime() ?? 0);
    const duration = Number(player.duration() ?? 0);
    progressRef.current?.(position, duration, ended);
    lastSaveRef.current = Date.now();
  }, []);

  /**
   * The page's skip buttons: clamp inside the file, so a forward skip never
   * asks for a second the file does not have (that would read as the end and
   * stop playback). A skip is a position the reader chose, so the next save
   * is due immediately rather than after the five-second beat.
   */
  const seekTo = useCallback((seconds: number) => {
    const player = playerRef.current;
    if (!player) return;
    const duration = Number(player.duration() ?? 0);
    const ceiling = duration > 0 ? Math.max(0, duration - 0.25) : Infinity;
    const next = Math.max(0, Math.min(ceiling, Number(seconds) || 0));
    player.currentTime(next);
    lastSaveRef.current = 0;
  }, []);

  const seekBy = useCallback(
    (delta: number) => {
      const player = playerRef.current;
      if (!player) return;
      seekTo(Number(player.currentTime() ?? 0) + (Number(delta) || 0));
    },
    [seekTo]
  );

  useImperativeHandle(ref, () => ({ seekBy, seekTo }), [seekBy, seekTo]);

  /**
   * Keyboard shortcuts, while the player is mounted: ←/→ skip by the chosen
   * step, ↑/↓ nudge the volume (unmuting on the way up), F toggles full
   * screen. Typing in a field, a shortcut already handled by a focused control
   * and any modifier combination leave the keys alone.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      // A dialog or lightbox over the page owns the keyboard while it is up.
      if (document.querySelector('[aria-modal="true"]')) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
          return;
        }
      }
      const player = playerRef.current;
      if (!player) return;

      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        seekBy(event.key === "ArrowLeft" ? -stepRef.current : stepRef.current);
        return;
      }

      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        const volume = Number(player.volume() ?? 0);
        const next = Math.max(
          0,
          Math.min(1, Number((volume + (event.key === "ArrowUp" ? 0.1 : -0.1)).toFixed(2)))
        );
        player.volume(next);
        if (next > 0 && player.muted()) player.muted(false);
        return;
      }

      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        if (player.isFullscreen()) player.exitFullscreen();
        else player.requestFullscreen();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [seekBy]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Video.js owns the element's children; create it outside React's tree so
    // reconciliation never fights the player's controls.
    const element = document.createElement("video-js");
    element.classList.add("vjs-big-play-centered", "mm-movie-player");
    element.setAttribute("playsinline", "true");
    host.appendChild(element);

    const player = videojs(element, {
      controls: true,
      autoplay: autoPlayRef.current,
      preload: "metadata",
      fluid: false,
      fill: true,
      playbackRates: [0.5, 1, 1.25, 1.5, 2],
      sources: [{ src, type: videoType(src) }],
      // The pane paints its own message; a missing file must not also draw the
      // player's error dialog over it.
      errorDisplay: false,
    });
    playerRef.current = player;

    player.ready(() => {
      // Volume lands before the resume seek (and before autoplay's first
      // frame), so an auto-advanced episode never blasts at full volume.
      player.volume(volumeRef.current);
      const resume = Number(startAt) || 0;
      if (resume > 0.5 && resume < Number(player.duration() || Infinity) - 1) {
        player.currentTime(resume);
      }
    });

    const onTimeUpdate = () => {
      if (Date.now() - lastSaveRef.current < SAVE_EVERY_MS) return;
      save(false);
    };
    const onPause = () => save(false);
    const onEnded = () => {
      save(true);
      endedRef.current?.();
    };

    player.on("timeupdate", onTimeUpdate);
    player.on("pause", onPause);
    player.on("ended", onEnded);

    return () => {
      // Closing the pane writes the last position; the next open resumes here.
      save(false);
      lastSaveRef.current = 0;
      player.off("timeupdate", onTimeUpdate);
      player.off("pause", onPause);
      player.off("ended", onEnded);
      player.dispose();
      playerRef.current = null;
    };
  }, [src, startAt, save]);

  return (
    <div
      className={cn("mm-video", className)}
      ref={hostRef}
      data-title={title}
      role="group"
      aria-label={`${title} player`}
    />
  );
}

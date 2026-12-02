import { formatTime } from "../../lib/format";
import { myMusicPlayer, useMyMusicPlayer } from "./transport";

const PREVIOUS = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M6 5h2v14H6zM20 5.5v13L9.5 12z" />
  </svg>
);

const NEXT = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M16 5h2v14h-2zM4 5.5v13L14.5 12z" />
  </svg>
);

const PLAY = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5.5v13l11-6.5z" />
  </svg>
);

const PAUSE = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
  </svg>
);

/**
 * The player bar, rendered only inside My Music.
 *
 * It is a timer, not audio: the label says so, and there is no volume control
 * to imply a decoder that does not exist. The seek input drives the clock the
 * same way it will drive `currentTime` later.
 */
export function MusicDock() {
  const player = useMyMusicPlayer();
  const track = player.track;
  if (!track) return null;

  const duration = Math.max(1, Math.round(player.duration));
  const seconds = Math.min(duration, Math.max(0, Math.round(player.seconds)));

  return (
    <footer className="mymusic-dock" id="musicDock" aria-label="Demo player">
      <div className="mymusic-dock-track">
        <span className="mymusic-cover" aria-hidden="true">
          {track.album.trim().charAt(0).toUpperCase() || "♪"}
        </span>
        <div className="mymusic-dock-text">
          <strong className="mymusic-dock-title">{track.title}</strong>
          <span className="mymusic-dock-artist">
            {track.artist} · {track.album}
          </span>
        </div>
        <span className="mymusic-dock-tag">Demo</span>
      </div>

      <div className="mymusic-dock-center">
        <div className="mymusic-transport">
          <button
            type="button"
            className="mymusic-control"
            id="musicPrevious"
            aria-label="Previous track"
            title="Previous track"
            disabled={!player.canPrevious}
            onClick={() => myMusicPlayer.previous()}
          >
            {PREVIOUS}
          </button>
          <button
            type="button"
            className="mymusic-control mymusic-play"
            id="musicPlay"
            aria-label={player.playing ? "Pause" : "Play"}
            aria-pressed={player.playing}
            title={player.playing ? "Pause" : "Play"}
            onClick={() => myMusicPlayer.toggle()}
          >
            {player.playing ? PAUSE : PLAY}
          </button>
          <button
            type="button"
            className="mymusic-control"
            id="musicNext"
            aria-label="Next track"
            title="Next track"
            disabled={!player.canNext}
            onClick={() => myMusicPlayer.next()}
          >
            {NEXT}
          </button>
        </div>

        <div className="mymusic-seek">
          <span id="musicCurrent">{formatTime(player.seconds)}</span>
          <input
            type="range"
            id="musicSeek"
            min={0}
            max={duration}
            step={1}
            value={seconds}
            aria-label="Seek"
            onChange={(event) => myMusicPlayer.seek(Number(event.target.value))}
          />
          <span>{formatTime(player.duration)}</span>
        </div>
      </div>

      <div className="mymusic-dock-right">
        <span className="mymusic-dock-clock">Demo timer</span>
        <span className="mymusic-dock-count">
          {player.queueIndex + 1} / {player.queueLength}
        </span>
      </div>
    </footer>
  );
}

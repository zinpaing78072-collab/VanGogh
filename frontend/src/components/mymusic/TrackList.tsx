import type { Track } from "../../lib/music";
import { formatDuration } from "../../lib/music";
import { cn } from "../../lib/cn";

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

/** Three bars; only the playing state animates (and not under reduced motion). */
function Bars({ playing }: { playing: boolean }) {
  return (
    <span className={cn("mymusic-bars", playing && "playing")} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

interface TrackListProps {
  tracks: Track[];
  activeId: string;
  playing: boolean;
  onPlay: (track: Track) => void;
}

/**
 * The demo rows. The first column is the row's play control: the whole row is
 * one button, so a click anywhere starts that track without nesting a button
 * inside a button. No artwork frame here on purpose — a fixed-size generated
 * cover in a 50-row list is decoration, and the WebKit aspect-ratio trap has
 * nothing to collapse.
 */
export function TrackList({ tracks, activeId, playing, onPlay }: TrackListProps) {
  return (
    <div className="mymusic-list" id="musicTrackList" aria-label="Demo tracks">
      <div className="mymusic-list-head" aria-hidden="true">
        <span>#</span>
        <span>Title</span>
        <span>Artist</span>
        <span>Album</span>
        <span className="mymusic-row-time">Time</span>
        <span />
      </div>

      {tracks.map((track, index) => {
        const active = track.id === activeId;
        return (
          <button
            key={track.id}
            type="button"
            className={cn("mymusic-row", active && "active")}
            data-track-id={track.id}
            aria-current={active ? "true" : undefined}
            aria-label={
              active && playing
                ? `Pause ${track.title} by ${track.artist}`
                : `Play ${track.title} by ${track.artist}`
            }
            onClick={() => onPlay(track)}
          >
            <span className="mymusic-row-index" aria-hidden="true">
              {active ? <Bars playing={playing} /> : String(index + 1).padStart(2, "0")}
            </span>
            <span className="mymusic-row-title">
              <span className="mymusic-row-name">{track.title}</span>
              {track.demo && <span className="mymusic-demo-tag">demo</span>}
            </span>
            <span className="mymusic-row-artist">{track.artist}</span>
            <span className="mymusic-row-album">{track.album}</span>
            <span className="mymusic-row-time">{formatDuration(track.duration)}</span>
            <span className="mymusic-row-play" aria-hidden="true">
              {active && playing ? PAUSE : PLAY}
            </span>
          </button>
        );
      })}
    </div>
  );
}

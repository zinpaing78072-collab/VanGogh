import { formatTime } from "../../lib/format";
import { EMPTY_COVER, coverSrc } from "./covers";
import {
  MutedIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
  StopIcon,
  VolumeIcon,
} from "./playerIcons";
import { myMusicPlayer, useMyMusicPlayer } from "./transport";

/**
 * The player bar, rendered only inside My Music.
 *
 * Playback is a real Howler source for imported files; demo rows keep the
 * silent clock so the page has something to exercise before an import. The dock
 * and the queue read the same store, so the whole page agrees on what is
 * playing. The track block opens Now playing, where the visualizer lives.
 */
export function PlayerDock({
  onOpenSettings,
  onOpenNow,
}: {
  onOpenSettings: () => void;
  onOpenNow: () => void;
}) {
  const player = useMyMusicPlayer();
  const track = player.track;
  const duration = Math.max(0, Math.round(player.duration));
  const seconds = Math.min(duration, Math.max(0, Math.round(player.seconds)));
  const volume = Math.round(player.volume * 100);
  const rate = String(player.rate);
  const art = track ? track.cover || coverSrc(track.album) : EMPTY_COVER;

  const repeatLabel =
    player.repeat === "off" ? "Repeat off" : player.repeat === "all" ? "Repeat all" : "Repeat one";

  return (
    <footer className="player-dock" id="player-dock" aria-label="Player">
      <button
        type="button"
        className="dock-track"
        id="dock-track"
        title="Open Now playing"
        onClick={onOpenNow}
      >
        <img id="dock-art" src={art} alt="" aria-hidden="true" />
        <span className="dock-track-text">
          <span className="dock-title" id="dock-title">
            {track ? track.title : "—"}
          </span>
          <span
            className="dock-artist"
            id="dock-artist"
            title={track?.demo ? "Demo row — no audio file behind it" : "Playing from your local library"}
          >
            {track ? `${track.artist} · ${track.demo ? "Demo" : "Local file"}` : "Local library"}
          </span>
        </span>
      </button>

      <div className="dock-center">
        <div className="transport">
          <button
            type="button"
            className="icon-btn"
            id="prev-btn"
            aria-label="Previous track"
            title="Previous track"
            disabled={!track}
            onClick={() => myMusicPlayer.previous()}
          >
            <PrevIcon />
          </button>
          <button
            type="button"
            className="icon-btn play-btn"
            id="play-btn"
            aria-label={player.playing ? "Pause" : "Play"}
            aria-pressed={player.playing}
            title="Play / pause"
            disabled={!track}
            onClick={() => myMusicPlayer.toggle()}
          >
            {player.playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            type="button"
            className="icon-btn"
            id="stop-btn"
            aria-label="Stop"
            title="Stop"
            disabled={!track}
            onClick={() => {
              myMusicPlayer.seek(0);
              myMusicPlayer.pause();
            }}
          >
            <StopIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            id="next-btn"
            aria-label="Next track"
            title="Next track"
            disabled={!track}
            onClick={() => myMusicPlayer.next()}
          >
            <NextIcon />
          </button>
          <span className="transport-sep" aria-hidden="true" />
          <button
            type="button"
            className="icon-btn"
            id="shuffle-btn"
            aria-label="Shuffle"
            aria-pressed={player.shuffle}
            title="Shuffle"
            onClick={() => myMusicPlayer.toggleShuffle()}
          >
            <ShuffleIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            id="repeat-btn"
            aria-label={repeatLabel}
            aria-pressed={player.repeat !== "off"}
            title={repeatLabel}
            onClick={() => myMusicPlayer.cycleRepeat()}
          >
            {player.repeat === "one" ? <RepeatOneIcon /> : <RepeatIcon />}
          </button>
        </div>

        <div className="seek-row">
          <span id="time-current">{track ? formatTime(seconds) : "0:00"}</span>
          <input
            type="range"
            id="seek"
            min={0}
            max={Math.max(1, duration)}
            step={1}
            value={track ? seconds : 0}
            aria-label="Seek"
            disabled={!track}
            onChange={(event) => myMusicPlayer.seek(Number(event.target.value))}
          />
          <span id="time-total">{track ? formatTime(duration) : "0:00"}</span>
        </div>
      </div>

      <div className="dock-right">
        <button
          type="button"
          className="icon-btn"
          id="mute-btn"
          aria-label={player.muted ? "Unmute" : "Mute"}
          aria-pressed={player.muted}
          title={player.muted ? "Unmute" : "Mute"}
          onClick={() => myMusicPlayer.toggleMute()}
        >
          {player.muted ? <MutedIcon /> : <VolumeIcon />}
        </button>
        <label className="vol-control" title="Volume">
          Vol
          <input
            type="range"
            id="volume"
            min={0}
            max={100}
            value={volume}
            aria-label="Volume"
            onChange={(event) => myMusicPlayer.setVolume(Number(event.target.value) / 100)}
          />
        </label>
        <label className="rate-control">
          Speed
          <select
            id="rate"
            aria-label="Playback speed"
            value={rate}
            onChange={(event) => myMusicPlayer.setRate(Number(event.target.value))}
          >
            <option value="0.5">0.5×</option>
            <option value="0.75">0.75×</option>
            <option value="1">1×</option>
            <option value="1.25">1.25×</option>
            <option value="1.5">1.5×</option>
            <option value="2">2×</option>
          </select>
        </label>
        <button
          type="button"
          className="btn ghost"
          id="eq-btn"
          aria-expanded={false}
          title="Player settings"
          onClick={onOpenSettings}
        >
          EQ
        </button>
      </div>
    </footer>
  );
}

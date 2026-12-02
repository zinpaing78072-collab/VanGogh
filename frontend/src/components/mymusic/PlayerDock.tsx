import { useState } from "react";
import { formatTime } from "../../lib/format";
import { EMPTY_COVER, coverSrc } from "./covers";
import { myMusicPlayer, useMyMusicPlayer } from "./transport";

/**
 * The player bar, rendered only inside My Music.
 *
 * Playback is still a timer, not audio: the dock says so in its title text and
 * the volume/speed controls are stored UI only until the audio engine lands.
 * The transport itself (play, previous, next, seek, shuffle, repeat) is real,
 * and the queue view reads the same store, so the whole page agrees on what is
 * playing.
 */
export function PlayerDock({ onOpenSettings }: { onOpenSettings: () => void }) {
  const player = useMyMusicPlayer();
  const track = player.track;
  const duration = Math.max(0, Math.round(player.duration));
  const seconds = Math.min(duration, Math.max(0, Math.round(player.seconds)));
  const [volume, setVolume] = useState(80);
  const [rate, setRate] = useState("1");

  const repeatLabel =
    player.repeat === "off" ? "Repeat off" : player.repeat === "all" ? "Repeat all" : "Repeat one";

  return (
    <footer className="player-dock" id="player-dock" aria-label="Demo player">
      <div className="dock-track">
        <img
          id="dock-art"
          src={track ? coverSrc(track.album) : EMPTY_COVER}
          alt=""
          aria-hidden="true"
        />
        <div className="dock-track-text">
          <div className="dock-title" id="dock-title">
            {track ? track.title : "—"}
          </div>
          <div className="dock-artist" id="dock-artist" title="Demo timer — no audio decoder yet">
            {track ? `${track.artist} · Demo` : "Demo library"}
          </div>
        </div>
      </div>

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
            |◀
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
            {player.playing ? "❚❚" : "▶"}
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
            ■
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
            ▶|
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
            ⤨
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
            {player.repeat === "one" ? "↻1" : "↻"}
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
        <label className="vol-control" title="Volume arrives with the audio engine">
          Vol
          <input
            type="range"
            id="volume"
            min={0}
            max={100}
            value={volume}
            aria-label="Volume"
            onChange={(event) => setVolume(Number(event.target.value))}
          />
        </label>
        <label className="rate-control">
          Speed
          <select
            id="rate"
            aria-label="Playback speed"
            value={rate}
            onChange={(event) => setRate(event.target.value)}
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

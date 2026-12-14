import { useEffect, useRef, useState } from "react";
import { exitHiatus, showVanGogh, useRunningGame } from "../../app/hiatus";
import { stopMyGame } from "../../hooks/useMyGames";
import { messageOf } from "../../lib/format";
import { monogram, playtimeLabel, sessionLabel } from "../../lib/myGames";

/**
 * What Van Gogh shows while a game is running (hiatus mode).
 *
 * This is deliberately the whole page: the app shell, its blurred backdrop and
 * the floating player are hidden, so the compositor has one flat panel to paint
 * and the game keeps the machine. Nothing here animates, blurs or shadows —
 * the only recurring work is one text node, rewritten once a second for the
 * session clock.
 *
 * Stop ends the session the app started; Show Van Gogh lifts hiatus for this
 * game only (the app is still there, sessions and scroll intact). The panel
 * takes focus on mount so a keyboard user lands on it, not in the hidden shell.
 *
 * With no game running the sidebar's Zzz button parked the app by hand, so
 * the same panel offers one control: Stop hiatus.
 *
 * It reads the live row itself: the My Games poll refreshes the playtime total
 * every couple of seconds, and only this small tree should re-render for that.
 */

export function HiatusScreen() {
  const game = useRunningGame();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [coverFailed, setCoverFailed] = useState(false);
  const clockRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const key = game?.key ?? "";
  const parked = game === null;

  useEffect(() => {
    panelRef.current?.focus();
  }, [parked]);

  // One interval, one text node: the elapsed time is the only thing that
  // changes on this page, so it must not re-render the panel.
  useEffect(() => {
    if (!key) return;
    const started = Date.now();
    const paint = () => {
      const node = clockRef.current;
      if (node) node.textContent = sessionLabel((Date.now() - started) / 1000);
    };
    paint();
    const id = window.setInterval(paint, 1000);
    return () => window.clearInterval(id);
  }, [key]);

  if (!game) {
    return (
      <section
        className="hiatus"
        id="hiatusView"
        aria-labelledby="hiatusTitle"
        tabIndex={-1}
        ref={panelRef}
      >
        <div className="hiatus-card">
          <div className="hiatus-art hiatus-art-idle" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M2.5 14h8l-8 8h8" />
              <path d="M11.5 7.5h5.5l-5.5 5.5h5.5" />
              <path d="M17.5 2h4l-4 5h4" />
            </svg>
          </div>

          <p className="hiatus-kicker">
            <span className="hiatus-dot" aria-hidden="true" />
            Hiatus
          </p>
          <h1 className="hiatus-title" id="hiatusTitle">
            Van Gogh is resting
          </h1>
          <p className="hiatus-meta">No game is running. The app is parked until you start it again.</p>

          <div className="hiatus-actions">
            <button
              type="button"
              className="hiatus-btn hiatus-btn-primary"
              data-action="stop-hiatus"
              onClick={exitHiatus}
            >
              Stop hiatus
            </button>
          </div>

          <p className="hiatus-note">
            Nothing was closed: your page, sessions and scroll are waiting behind this panel.
          </p>
        </div>
      </section>
    );
  }

  const cover = Boolean(game.coverUrl) && !coverFailed;

  const stop = () => {
    if (busy) return;
    setBusy(true);
    setError("");
    void stopMyGame(game.key)
      .then((ok) => {
        if (!ok) setError("The game did not stop. My Games has the reason.");
      })
      .catch((failure) => setError(messageOf(failure)))
      .finally(() => setBusy(false));
  };

  return (
    <section
      className="hiatus"
      id="hiatusView"
      aria-labelledby="hiatusTitle"
      tabIndex={-1}
      ref={panelRef}
    >
      <div className="hiatus-card">
        <div className="hiatus-art" aria-hidden="true">
          <span className="hiatus-art-fallback">{monogram(game.title)}</span>
          {cover ? (
            <img
              className="hiatus-art-img"
              alt=""
              src={game.coverUrl}
              onError={() => setCoverFailed(true)}
            />
          ) : null}
        </div>

        <p className="hiatus-kicker">
          <span className="hiatus-dot" aria-hidden="true" />
          Now playing
        </p>
        <h1 className="hiatus-title" id="hiatusTitle">
          {game.title}
        </h1>
        <p className="hiatus-meta">
          Session <span className="hiatus-clock" ref={clockRef}>0:00</span>
          <span className="hiatus-sep" aria-hidden="true">
            ·
          </span>
          {playtimeLabel(game.playtimeSeconds)} tracked
        </p>

        <div className="hiatus-actions">
          <button
            type="button"
            className="hiatus-btn"
            data-action="stop-game"
            disabled={busy}
            onClick={stop}
          >
            {busy ? "Stopping…" : "Stop game"}
          </button>
          <button
            type="button"
            className="hiatus-btn hiatus-btn-primary"
            data-action="show-vangogh"
            onClick={() => showVanGogh(game.key)}
          >
            Show Van Gogh
          </button>
        </div>

        {error ? (
          <p className="hiatus-error" role="status">
            {error}
          </p>
        ) : null}

        <p className="hiatus-note">
          Van Gogh is resting so the game has the machine. It comes back when this session
          ends.
        </p>
      </div>
    </section>
  );
}

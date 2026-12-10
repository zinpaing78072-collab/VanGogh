import { useEffect, useState } from "react";
import { clearMyGamesNotice, selectMyGame } from "../../app/actions";
import { useStore } from "../../app/store";
import type { LocalGame } from "../../app/types";
import { chooseGameFolder } from "../../bridge/commands";
import {
  addFolderToMyGames,
  playMyGame,
  refreshMyGames,
  stopMyGame,
  useMyGames,
  useSelectedGame,
} from "../../hooks/useMyGames";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import {
  STATE_HINTS,
  STATE_LABELS,
  monogram,
  playtimeLabel,
  sortGames,
} from "../../lib/myGames";
import { MyGameDetail } from "./MyGameDetail";

/**
 * My Games — the local install library.
 *
 * The My Music pattern for games, without a media server: rows reference the
 * install folder where it lives, and nothing is copied. The grid is the
 * library; a card opens its own Steam-style detail page (not the IGDB
 * catalogue detail), where Play, the install paths and the tracked total
 * playtime live.
 *
 * The install folder is chosen through the native picker; the page sends that
 * path to link and, for Play, only the row key — the executable always comes
 * from the database.
 */

const FOLDER = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h4l2 2.5h7A2.5 2.5 0 0 1 21 10v7.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" />
  </svg>
);

const PLAY = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5.5v13l11-6.5z" />
  </svg>
);

const STOP = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
  </svg>
);

function CardArt({ game }: { game: LocalGame }) {
  const [failed, setFailed] = useState(false);
  const show = Boolean(game.coverUrl) && !failed;
  // The card's one status pill carries both facts: the install state at rest
  // and the live launch once Play fires, so a running row never shows two.
  const label = game.running ? "Now playing" : STATE_LABELS[game.state];
  return (
    <span className="mg-card-art">
      <span className="mg-card-fallback" aria-hidden="true">
        {monogram(game.title)}
      </span>
      {show ? (
        <img
          className="mg-card-img"
          alt=""
          src={game.coverUrl}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : null}
      <span className={cn("mg-state", game.running ? "state-running" : `state-${game.state}`)}>
        {label}
      </span>
    </span>
  );
}

function Card({
  game,
  busy,
  blocked,
  onOpen,
  onPlay,
  onStop,
}: {
  game: LocalGame;
  busy: boolean;
  blocked: boolean;
  onOpen: () => void;
  onPlay: () => void;
  onStop: () => void;
}) {
  const meta = [game.year ? String(game.year) : "", game.genre].filter(Boolean).join(" · ");
  const playtime = game.playtimeSeconds > 0 ? playtimeLabel(game.playtimeSeconds) : "";
  const ready = game.state === "ready";
  const status = game.running ? "Now playing" : STATE_LABELS[game.state];
  return (
    <article
      className={cn("mg-card", game.running && "is-running")}
      data-game={game.key}
      data-state={game.state}
    >
      <button
        type="button"
        className="mg-card-open"
        aria-label={`${game.title}, ${status}${playtime ? `, ${playtime}` : ""}`}
        onClick={onOpen}
      >
        <CardArt game={game} />
        <span className="mg-card-copy">
          <span className="mg-card-title">{game.title}</span>
          <span className="mg-card-meta">{meta || "Local install"}</span>
          {playtime ? <span className="mg-card-playtime">{playtime}</span> : null}
        </span>
      </button>
      <div className="mg-card-actions">
        {game.running ? (
          <button
            type="button"
            className="mg-card-action mg-card-action-stop"
            data-action="stop"
            disabled={busy}
            title={`Stop ${game.title}`}
            aria-label={`Stop ${game.title}`}
            onClick={onStop}
          >
            {STOP}
            {busy ? "Stopping…" : "Stop"}
          </button>
        ) : (
          <button
            type="button"
            className="mg-card-action mg-card-action-play"
            data-action="play"
            disabled={!ready || blocked || busy}
            title={
              blocked
                ? "Stop the running game before starting another"
                : ready
                  ? `Play ${game.title}`
                  : STATE_HINTS[game.state]
            }
            aria-label={`Play ${game.title}`}
            onClick={onPlay}
          >
            {PLAY}
            {busy ? "Starting…" : "Play"}
          </button>
        )}
      </div>
    </article>
  );
}

export function MyGamesView({ hidden }: { hidden: boolean }) {
  useMyGames();
  const status = useStore((state) => state.myGames.status);
  const error = useStore((state) => state.myGames.error);
  const notice = useStore((state) => state.myGames.notice);
  const rows = useStore((state) => state.myGames.rows);
  const selected = useSelectedGame();
  const [adding, setAdding] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const visible = sortGames(rows);
  const unlinked = rows.filter((row) => row.state !== "ready").length;
  const anyRunning = rows.some((row) => row.running);

  // While a launch is alive, re-read the index so the running flag clears when
  // the process exits and the playtime total catches up with the flushes.
  useEffect(() => {
    if (!anyRunning) return;
    const id = window.setInterval(() => {
      void refreshMyGames();
    }, 2000);
    return () => window.clearInterval(id);
  }, [anyRunning]);

  // One launch or stop at a time from the grid: the Java side is the real
  // guard, but the busy key keeps a double-click from looking like two actions.
  const launch = (key: string) => {
    if (busyKey !== null) return;
    setBusyKey(key);
    void playMyGame(key).finally(() => setBusyKey(null));
  };

  const stop = (key: string) => {
    if (busyKey !== null) return;
    setBusyKey(key);
    void stopMyGame(key).finally(() => setBusyKey(null));
  };

  const addFolder = async () => {
    setAdding(true);
    try {
      const path = await chooseGameFolder();
      if (path) await addFolderToMyGames(path);
    } catch (pickerError) {
      console.error(messageOf(pickerError));
    } finally {
      setAdding(false);
    }
  };

  return (
    <main className={cn("container", "mg-container", hidden && "hidden")} id="myGamesView">
      {error ? (
        <div className="mg-message mg-message-error" id="myGamesError">
          <strong>Could not load My Games</strong>
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className="mg-message" id="myGamesNotice" role="status">
          <span>{notice}</span>
          <button type="button" className="mg-message-close" onClick={clearMyGamesNotice}>
            Dismiss
          </button>
        </div>
      ) : null}

      {selected ? (
        <MyGameDetail key={selected.key} game={selected} />
      ) : (
        <>
          <header className="mg-topbar">
            <div className="mg-topbar-copy">
              <p className="mg-kicker">Library</p>
              <h1 className="mg-title">My Games</h1>
              <p className="mg-sub">
                {rows.length
                  ? `${rows.length} game${rows.length === 1 ? "" : "s"}` +
                    (unlinked ? ` · ${unlinked} needing setup` : " · every install ready")
                  : "Games installed on this machine, indexed in place."}
              </p>
            </div>
            <div className="mg-topbar-actions">
              <button
                type="button"
                className="mg-action mg-action-primary"
                id="addGameFolder"
                disabled={adding}
                onClick={() => void addFolder()}
              >
                {FOLDER}
                {adding ? "Adding…" : "Add a folder"}
              </button>
            </div>
          </header>

          <section className="mg-library" aria-labelledby="mgLibraryHeading">
            <h2 className="mg-library-heading" id="mgLibraryHeading">
              Installed games
              <span>{visible.length}</span>
            </h2>

            {status === "loading" && rows.length === 0 ? (
              <div className="mg-grid" aria-busy="true">
                {Array.from({ length: 6 }, (_, index) => (
                  <div key={index} className="mg-card mg-card-skeleton">
                    <span className="mg-card-art" />
                    <span className="mg-card-copy">
                      <span className="skeleton-line" style={{ width: "72%" }} />
                      <span className="skeleton-line" style={{ width: "46%" }} />
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {status !== "loading" && visible.length === 0 ? (
              <div className="mg-empty" id="myGamesEmpty">
                <strong>{error ? "The index is unavailable" : "No games yet"}</strong>
                <p>
                  Add an install folder, or open a game from the Games form and press{" "}
                  <b>Add to My Games</b>.
                </p>
              </div>
            ) : null}

            {visible.length ? (
              <div className="mg-grid" id="myGamesGrid">
                {visible.map((game) => (
                  <Card
                    key={game.key}
                    game={game}
                    busy={busyKey === game.key}
                    blocked={anyRunning}
                    onOpen={() => selectMyGame(game.key)}
                    onPlay={() => launch(game.key)}
                    onStop={() => stop(game.key)}
                  />
                ))}
              </div>
            ) : null}
          </section>
        </>
      )}
    </main>
  );
}

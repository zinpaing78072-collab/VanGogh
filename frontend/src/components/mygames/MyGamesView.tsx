import { useEffect, useState } from "react";
import {
  clearMyGamesNotice,
  openProfile,
  openSettings,
  selectMyGame,
} from "../../app/actions";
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
import { LibraryNavBar } from "../shell/LibraryNavBar";
import { MyGameDetail } from "./MyGameDetail";

/**
 * My Games — the local install library.
 *
 * The My Music pattern for games, without a media server: rows reference the
 * install folder where it lives, and nothing is copied. The nav bar switches
 * the shelf's lane and carries the + install popover and the account menu; it
 * stays above an open game too. A lane is a filter on the shelf, so choosing one
 * leaves the open game and shows that lane. The grid is the library; a card
 * opens its own Steam-style detail page (not the IGDB catalogue detail), where
 * Play, the install paths and the tracked total playtime live.
 *
 * The install folder is chosen through the native picker; the page sends that
 * path to link and, for Play, only the row key — the executable always comes
 * from the database.
 */

type GameLane = "installed" | "playing" | "setup";

const LANES: { id: GameLane; label: string }[] = [
  { id: "installed", label: "Installed" },
  { id: "playing", label: "Playing" },
  { id: "setup", label: "Needs setup" },
];

const LANE_TITLES: Record<GameLane, string> = {
  installed: "Installed games",
  playing: "Now playing",
  setup: "Needs setup",
};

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

export function MyGamesView({ hidden, collapsed }: { hidden: boolean; collapsed: boolean }) {
  useMyGames();
  const status = useStore((state) => state.myGames.status);
  const error = useStore((state) => state.myGames.error);
  const notice = useStore((state) => state.myGames.notice);
  const rows = useStore((state) => state.myGames.rows);
  const selected = useSelectedGame();
  const [adding, setAdding] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lane, setLane] = useState<GameLane>("installed");

  const sorted = sortGames(rows);
  const unlinked = rows.filter((row) => row.state !== "ready").length;
  const anyRunning = rows.some((row) => row.running);
  const visible = sorted.filter((row) =>
    lane === "playing" ? row.running : lane === "setup" ? row.state !== "ready" : true
  );

  const summary = rows.length
    ? lane === "playing"
      ? anyRunning
        ? "One game is running · Stop ends it and saves the playtime"
        : "Nothing running · press Play on a card"
      : lane === "setup"
        ? `${unlinked} game${unlinked === 1 ? "" : "s"} needing setup`
        : `${rows.length} game${rows.length === 1 ? "" : "s"}` +
          (anyRunning ? " · 1 running" : "") +
          (unlinked ? ` · ${unlinked} needing setup` : " · every install ready")
    : "Games installed on this machine, indexed in place.";

  const emptyCopy =
    lane === "playing"
      ? { title: "Nothing running", text: "Press Play on a ready game and it appears here while it is live." }
      : lane === "setup"
        ? { title: "Every install is ready", text: "A row lands here when its folder or launch file needs linking." }
        : {
            title: error ? "The index is unavailable" : "No games yet",
            text: "Add an install folder, or open a game from the Games form and press Add to My Games.",
          };

  // While a launch is alive, re-read the index so the running flag clears when
  // the process exits and the playtime total catches up with the flushes.
  useEffect(() => {
    if (!anyRunning) return;
    const id = window.setInterval(() => {
      void refreshMyGames();
    }, 2000);
    return () => window.clearInterval(id);
  }, [anyRunning]);

  // A lane is the shelf's filter, so picking one also leaves an open game. The
  // detail used to swallow the click: the lane changed behind it, so Playing and
  // Needs setup looked dead.
  const pickLane = (id: string) => {
    setLane(id as GameLane);
    if (selected) selectMyGame(null);
  };

  const backToShelf = () => {
    setLane("installed");
    if (selected) selectMyGame(null);
  };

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
    <section className={cn("mg-view", hidden && "hidden")} id="myGamesView">
      <LibraryNavBar
        tag="GAMES"
        label="My Games"
        collapsed={collapsed}
        items={LANES.map((item) => ({
          ...item,
          count:
            item.id === "installed" ? rows.length : item.id === "playing" ? (anyRunning ? 1 : 0) : unlinked,
        }))}
        active={lane}
        onSelect={pickLane}
        onHome={backToShelf}
        add={{
          label: "Add a game",
          eyebrow: "ADD TO MY GAMES",
          heading: "Add an install folder",
          actions: [
            {
              id: "addGameFolder",
              label: adding ? "Adding…" : "Add a folder",
              hint: "The install is referenced where it lives",
              disabled: adding,
              primary: true,
              onClick: () => void addFolder(),
            },
          ],
          note: adding
            ? "Waiting for the picker…"
            : "Launch files are detected inside the folder; nothing is copied into the app.",
        }}
        notes={[
          {
            title: rows.length ? "Install index ready" : "No games indexed yet",
            text: rows.length
              ? `${rows.length} game${rows.length === 1 ? "" : "s"} · ${anyRunning ? "one running" : "none running"}`
              : "Add an install folder with +. Each row references the folder in place.",
            time: "now",
          },
          {
            title: "One game at a time",
            text: "A ready row starts its recorded launch file; Stop ends it and folds the time into the total.",
            time: "tip",
          },
        ]}
        onProfile={openProfile}
        onSettings={openSettings}
      />

      <main className="container mg-container">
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
          <section className="mg-library" aria-labelledby="mgLibraryHeading">
            <header className="mg-shelf-head">
              <p className="mg-kicker">Library</p>
              <h1 className="mg-title">My Games</h1>
              <p className="mg-sub" id="mgShelfSummary">
                {summary}
              </p>
            </header>

            <h2 className="mg-library-heading" id="mgLibraryHeading">
              {LANE_TITLES[lane]}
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
                <strong>{emptyCopy.title}</strong>
                <p>{emptyCopy.text}</p>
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
        )}
      </main>
    </section>
  );
}

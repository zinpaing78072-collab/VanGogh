import { useEffect, useState } from "react";
import { noticeMyGames, selectMyGame } from "../../app/actions";
import { useStore } from "../../app/store";
import type { LocalGame, LocalGameLaunchFile } from "../../app/types";
import { chooseGameFolder, chooseGameLaunchFile } from "../../bridge/commands";
import {
  addGameLaunchFile,
  linkMyGameFolder,
  loadGameLaunchFiles,
  playMyGame,
  removeMyGame,
  resolveDroppedGame,
  selectGameLaunchFile,
  stopMyGame,
} from "../../hooks/useMyGames";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import {
  STATE_HINTS,
  STATE_LABELS,
  baseName,
  dateLabel,
  launchLabel,
  monogram,
  playedLabel,
  playtimeLabel,
} from "../../lib/myGames";

/**
 * One locally-owned game, opened from My Games.
 *
 * This is deliberately not the IGDB detail page: it is the Steam-style
 * library page for a copy already on this machine. The identity and artwork
 * come from the row, the stat band leads with total playtime, and Play is the
 * page's main action. A running launch turns the button into "Now Playing" and
 * adds Stop, so the page can end the session it started. Only one game runs at
 * a time across the library, so Play also waits while another row is live.
 *
 * The layout is the same bento language as the catalogue's detail pages: a
 * cover, an identity tile, a facts tile and two record tiles over the shared
 * role tokens. A theme decorates it without knowing which page it is.
 */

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

const TRASH = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
  </svg>
);

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="mg-stat">
      <span className="mg-stat-label">{label}</span>
      <strong className="mg-stat-value">{value}</strong>
      <span className="mg-stat-sub">{sub}</span>
    </div>
  );
}

export function MyGameDetail({ game }: { game: LocalGame }) {
  const [busy, setBusy] = useState<"play" | "link" | "stop" | "launch" | "drop" | null>(null);
  const [files, setFiles] = useState<LocalGameLaunchFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [dropHover, setDropHover] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const anotherRunning = useStore((state) =>
    state.myGames.rows.some((row) => row.running && row.key !== game.key)
  );

  const cover = Boolean(game.coverUrl) && !coverFailed;
  const ready = game.state === "ready";
  const meta = [game.year ? String(game.year) : "", game.genre].filter(Boolean).join(" · ");

  // The picker belongs to the install: reload when the folder changes (a
  // re-link replaces every path) and never on a playtime poll.
  useEffect(() => {
    if (!game.folder) return;
    let cancelled = false;
    const load = async () => {
      setFilesLoading(true);
      const next = await loadGameLaunchFiles(game.key);
      if (cancelled) return;
      setFiles(next);
      setFilesLoading(false);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [game.key, game.folder]);

  // The stored file stays visible even if the list has not answered yet, so
  // the select never paints a blank value on a ready row.
  const pickerFiles =
    game.executable && !files.some((file) => file.path === game.executable)
      ? [
          ...files,
          {
            path: game.executable,
            name: baseName(game.executable),
            relative: baseName(game.executable),
            custom: true,
            selected: true,
            recommended: false,
          },
        ]
      : files;
  const selectedFile = game.executable || "";

  const play = () => {
    if (!ready || game.running || anotherRunning || busy !== null) return;
    setBusy("play");
    void playMyGame(game.key).finally(() => setBusy(null));
  };

  const stop = () => {
    if (!game.running || busy !== null) return;
    setBusy("stop");
    void stopMyGame(game.key).finally(() => setBusy(null));
  };

  const link = async () => {
    setBusy("link");
    try {
      const path = await chooseGameFolder();
      if (path) await linkMyGameFolder(game.key, path);
    } catch (error) {
      noticeMyGames(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const addFile = async (path: string): Promise<boolean> => {
    const next = await addGameLaunchFile(game.key, path);
    if (!next) return false;
    setFiles(next);
    return true;
  };

  const selectFile = async (path: string) => {
    if (!path || path === game.executable || busy !== null) return;
    setBusy("launch");
    try {
      const next = await selectGameLaunchFile(game.key, path);
      if (next) setFiles(next);
    } finally {
      setBusy(null);
    }
  };

  const browse = async () => {
    if (!game.folder || busy !== null) return;
    setBusy("launch");
    try {
      const path = await chooseGameLaunchFile(game.folder);
      if (path) await addFile(path);
    } catch (error) {
      noticeMyGames(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  /**
   * A drop first trusts the webview's file path. When the runtime hides it
   * (WebView2 does), the bare name is matched inside the install folder or the
   * Start Menu, and only then does the native picker open, so the shortcut the
   * user dropped is the one that gets recorded.
   */
  const drop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDropHover(false);
    if (!game.folder || busy !== null) return;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    setBusy("drop");
    try {
      const path = (file as File & { path?: string }).path;
      if (path && (await addFile(path))) return;
      const resolved = await resolveDroppedGame(game.key, file.name);
      if (resolved && (await addFile(resolved))) return;
      const picked = await chooseGameLaunchFile(game.folder);
      if (picked) await addFile(picked);
    } catch (error) {
      noticeMyGames(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <article
      className="mg-detail-page"
      id="myGameDetail"
      data-game={game.key}
      data-state={game.state}
      aria-labelledby="mgDetailTitle"
    >
      <div className="mg-detail-backrow">
        <button
          type="button"
          className="mg-back"
          data-action="back-to-library"
          onClick={() => selectMyGame(null)}
        >
          <span aria-hidden="true">←</span> My Games
        </button>
        <span className="mg-detail-source">Local install · nothing is copied</span>
      </div>

      <div className="mg-bento">
        <div className="mg-tile mg-tile-cover mg-hero">
          <div className="mg-hero-cover">
            <span className="mg-hero-fallback" aria-hidden="true">
              {monogram(game.title)}
            </span>
            {cover ? (
              <img
                className="mg-hero-cover-img"
                alt={`${game.title} cover`}
                src={game.coverUrl}
                onError={() => setCoverFailed(true)}
              />
            ) : null}
          </div>
        </div>

        <div className="mg-tile mg-tile-ident mg-hero-copy">
          <p className="mg-kicker">In My Games</p>
          <h1 className="mg-detail-title" id="mgDetailTitle">
            {game.title}
          </h1>
          <p className="mg-detail-meta">{meta || "Local install"}</p>

          <div className="mg-badges">
            <span className={cn("mg-state-pill", `state-${game.state}`)}>
              {STATE_LABELS[game.state]}
            </span>
            {game.running ? (
              <span className="mg-now" role="status">
                <span className="mg-now-dot" aria-hidden="true" />
                Now playing
              </span>
            ) : null}
          </div>

          <div className="mg-detail-actions">
            <button
              type="button"
              className={cn("mg-action mg-action-primary mg-play", game.running && "running")}
              data-action="play"
              disabled={!ready || game.running || anotherRunning || busy !== null}
              title={
                game.running
                  ? "This game is already running"
                  : anotherRunning
                    ? "Stop the other game before starting this one"
                    : ready
                      ? "Start this game"
                      : STATE_HINTS[game.state]
              }
              aria-label={
                game.running ? `${game.title} is now playing` : `Play ${game.title}`
              }
              onClick={play}
            >
              {PLAY}
              {game.running ? "Now Playing" : busy === "play" ? "Starting…" : "Play"}
            </button>
            {game.running ? (
              <button
                type="button"
                className="mg-action mg-action-stop mg-play-stop"
                data-action="stop"
                disabled={busy !== null}
                title="Stop this game and free the launch slot"
                aria-label={`Stop ${game.title}`}
                onClick={stop}
              >
                {STOP}
                {busy === "stop" ? "Stopping…" : "Stop playing"}
              </button>
            ) : null}
            <button
              type="button"
              className="mg-action"
              data-action="link"
              disabled={busy !== null}
              onClick={() => void link()}
            >
              {FOLDER}
              {game.folder ? "Re-link folder" : "Link folder"}
            </button>
            <button
              type="button"
              className="mg-action mg-action-quiet"
              data-action="remove"
              title="Remove from My Games (the folder stays on disk)"
              aria-label={`Remove ${game.title} from My Games`}
              onClick={() => void removeMyGame(game.key)}
            >
              {TRASH}
            </button>
          </div>

          {!ready ? <p className="mg-play-hint">{STATE_HINTS[game.state]}</p> : null}
          {!game.running && anotherRunning && ready ? (
            <p className="mg-play-hint">
              Another game is playing. Stop it before starting this one.
            </p>
          ) : null}
        </div>

        <section className="mg-tile mg-tile-facts" aria-label="Playtime and library">
          <header className="mg-panel-head">
            <h2>Library</h2>
            <span>At a glance</span>
          </header>
          <div className="mg-stats">
            <Stat
              label="Total playtime"
              value={playtimeLabel(game.playtimeSeconds)}
              sub={
                game.playtimeSeconds > 0
                  ? "Tracked on this machine"
                  : "Start the game to begin tracking"
              }
            />
            <Stat
              label="Last played"
              value={game.lastPlayedAt ? dateLabel(game.lastPlayedAt) : "Never"}
              sub={playedLabel(game.lastPlayedAt)}
            />
            <Stat
              label="Added to My Games"
              value={dateLabel(game.addedAt)}
              sub="Referenced in place"
            />
          </div>
        </section>

        <section className="mg-tile mg-tile-install" aria-labelledby="mgInstallHeading">
          <header className="mg-panel-head">
            <h2 id="mgInstallHeading">Install</h2>
            <span>On this machine</span>
          </header>
          <p className={cn("mg-detail-state", `state-${game.state}`)}>
            {STATE_LABELS[game.state]}
            <span>{STATE_HINTS[game.state]}</span>
          </p>
          <dl className="mg-paths">
            <div>
              <dt>Install folder</dt>
              <dd className={cn("mg-path", !game.folder && "empty")}>
                {game.folder || "Not linked yet"}
              </dd>
            </div>
            <div>
              <dt>Game file</dt>
              <dd className={cn("mg-path", !game.executable && "empty")}>
                {game.executable ? baseName(game.executable) : "None found"}
              </dd>
            </div>
          </dl>

          <div className="mg-launch">
            <label className="mg-launch-label" htmlFor="mgLaunchSelect">
              Launch file
            </label>
            <div className="mg-launch-row">
              <select
                className="mg-launch-select"
                id="mgLaunchSelect"
                data-action="launch-file"
                aria-label={`Launch file for ${game.title}`}
                value={selectedFile}
                disabled={
                  filesLoading || pickerFiles.length === 0 || game.running || busy !== null
                }
                onChange={(event) => void selectFile(event.target.value)}
              >
                {pickerFiles.length === 0 ? (
                  <option value="">
                    {filesLoading ? "Looking for game files…" : "No launch file found"}
                  </option>
                ) : null}
                {pickerFiles.map((file) => (
                  <option key={file.path} value={file.path} title={file.path}>
                    {launchLabel(file)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="mg-action mg-launch-browse"
                data-action="browse-launch"
                disabled={!game.folder || game.running || busy !== null}
                title="Add a launch file that is not in the list"
                onClick={() => void browse()}
              >
                Browse…
              </button>
            </div>
            <p className="mg-launch-hint">
              {game.folder
                ? `${pickerFiles.length} launch file${pickerFiles.length === 1 ? "" : "s"} found. Play starts the selected one.`
                : "Link the install folder to list the game's launch files."}
            </p>
          </div>

          <div
            className={cn(
              "mg-dropzone",
              dropHover && "is-hover",
              busy === "drop" && "is-busy",
              !game.folder && "is-disabled"
            )}
            id="myGameDropZone"
            data-action="launch-drop"
            aria-label="Drop a game shortcut or launch file here"
            onDragEnter={(event) => {
              if (!game.folder) return;
              event.preventDefault();
              setDropHover(true);
            }}
            onDragOver={(event) => {
              if (!game.folder) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setDropHover(false);
              }
            }}
            onDrop={(event) => void drop(event)}
          >
            <span className="mg-dropzone-icon" aria-hidden="true">
              {FOLDER}
            </span>
            <span className="mg-dropzone-copy">
              <strong>
                {busy === "drop"
                  ? "Adding the dropped file…"
                  : dropHover
                    ? "Release to add this launch file"
                    : "Drop a game shortcut here"}
              </strong>
              <span>
                {game.folder
                  ? "A .lnk, .exe or other launch file is added to the list above."
                  : "Link a folder first, then drop a shortcut or game file."}
              </span>
            </span>
          </div>
        </section>

        <section className="mg-tile mg-tile-playtime" aria-labelledby="mgPlaytimeHeading">
          <header className="mg-panel-head">
            <h2 id="mgPlaytimeHeading">Playtime</h2>
            <span>Library counter</span>
          </header>
          <dl className="mg-paths">
            <div>
              <dt>Total</dt>
              <dd>{playtimeLabel(game.playtimeSeconds)}</dd>
            </div>
            <div>
              <dt>Last session</dt>
              <dd>{playedLabel(game.lastPlayedAt)}</dd>
            </div>
            <div>
              <dt>Tracking</dt>
              <dd>
                {game.running
                  ? "A session is running now; the total keeps climbing until it exits."
                  : "Time is counted while a game launched from My Games is running."}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <p className="mg-note">
        My Games references the install in place. Removing a row never deletes or moves the
        folder, and playtime stays with the row.
      </p>
    </article>
  );
}

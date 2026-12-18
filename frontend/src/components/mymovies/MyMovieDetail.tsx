import {
  type CSSProperties,
  type DragEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { noticeMyMovies, selectMyMovie } from "../../app/actions";
import { useStore } from "../../app/store";
import type {
  LocalMovie,
  LocalMovieEpisode,
  LocalMovieFile,
  LocalMovieKind,
} from "../../app/types";
import {
  chooseMovieFile,
  chooseMovieFiles,
  chooseMovieFolder,
} from "../../bridge/commands";
import {
  addMyMovieEpisodes,
  linkMyMovie,
  loadMovieEpisodes,
  loadMovieFiles,
  removeMyMovie,
  removeMyMovieEpisode,
  reorderMyMovieEpisodes,
  resolveDroppedMovie,
  saveMovieProgress,
  saveMyMovieEpisodeProgress,
  selectMovieFile,
  selectMyMovieEpisode,
  setMyMovieKind,
} from "../../hooks/useMyMovies";
import { usePlayerPrefs } from "../../hooks/usePlayerPrefs";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import {
  STATE_HINTS,
  STATE_LABELS,
  baseName,
  clockLabel,
  dateLabel,
  fileLabel,
  monogram,
  percentLabel,
  progressLabel,
  resumeSeconds,
  videoUrl,
} from "../../lib/myMovies";
import { FolderKindDialog, KeepEpisodeDialog } from "./MovieDialogs";
import { PlayerControls } from "./PlayerControls";
import { VideoPlayer, type VideoPlayerHandle } from "./VideoPlayer";

/**
 * One movie in My Movies, opened from the shelf.
 *
 * The detail has two layouts, chosen by the row's kind. A film is today's page:
 * the Watch button lays the video in the inline player, and the folder's other
 * videos wait in the dropdown. A series is a watch page: the player is already
 * open on the selected episode, the episode rail sits beside it, and dropping
 * more videos on the rail adds them in natural order. The toggle in the back
 * row switches a row between the two; a series becoming a film asks which
 * episode stays as its video, and every episode keeps its progress.
 *
 * Linking never copies: the picked path is written onto the row and every
 * later read addresses the row by key.
 */

const PLAY = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 5.5v13l11-6.5z" />
  </svg>
);

const FILE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 2h8l4 4v16H6z" />
    <path d="M14 2v4h4M9 13h6M9 17h6" />
  </svg>
);

const FOLDER = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h4l2 2.5h7A2.5 2.5 0 0 1 21 10v7.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" />
  </svg>
);

const PLUS = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

const TRASH = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
  </svg>
);

const REMOVE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

const GRIP = (
  <svg viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
    <circle cx="2.5" cy="3" r="1.4" />
    <circle cx="7.5" cy="3" r="1.4" />
    <circle cx="2.5" cy="8" r="1.4" />
    <circle cx="7.5" cy="8" r="1.4" />
    <circle cx="2.5" cy="13" r="1.4" />
    <circle cx="7.5" cy="13" r="1.4" />
  </svg>
);

const EPISODE_DRAG_TYPE = "application/x-vangogh-episode";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="mm-stat">
      <span className="mm-stat-label">{label}</span>
      <strong className="mm-stat-value">{value}</strong>
    </div>
  );
}

/** The Movie / TV series toggle, in the detail's back row. */
function KindSwitch({
  kind,
  busy,
  onChange,
}: {
  kind: LocalMovieKind;
  busy: boolean;
  onChange: (kind: LocalMovieKind) => void;
}) {
  return (
    <div className="mm-kind" role="group" aria-label="Layout">
      <button
        type="button"
        className={cn("mm-kind-option", kind === "movie" && "is-active")}
        aria-pressed={kind === "movie"}
        data-action="kind-movie"
        disabled={busy}
        onClick={() => kind !== "movie" && onChange("movie")}
      >
        Movie
      </button>
      <button
        type="button"
        className={cn("mm-kind-option", kind === "series" && "is-active")}
        aria-pressed={kind === "series"}
        data-action="kind-series"
        disabled={busy}
        onClick={() => kind !== "series" && onChange("series")}
      >
        TV series
      </button>
    </div>
  );
}

export function MyMovieDetail({ movie }: { movie: LocalMovie }) {
  return movie.kind === "series" ? (
    <SeriesDetail movie={movie} />
  ) : (
    <MovieDetail movie={movie} />
  );
}

/**
 * The hero's poster. The shelf resolves each row's title on TMDB and caches the
 * image, so the detail reads the same `localMoviePoster` art map the card does
 * instead of asking the network again. Until the stream delivers (or when the
 * title never matched), the monogram stays behind the frame.
 */
function HeroCover({ movie }: { movie: LocalMovie }) {
  const art = useStore((state) => state.myMovies.art[movie.key]);
  const [failedArt, setFailedArt] = useState<string | null>(null);
  const show = Boolean(art) && failedArt !== art;
  return (
    <div className="mm-hero-cover">
      <span
        className={cn("mm-hero-fallback", show && "hidden")}
        aria-hidden="true"
      >
        {monogram(movie.title)}
      </span>
      {show ? (
        <img
          className="mm-hero-cover-img"
          alt={`${movie.title} poster`}
          src={art}
          onError={() => setFailedArt(art ?? null)}
        />
      ) : null}
    </div>
  );
}

/**
 * A film: one video with the folder's other videos in the picker. This is the
 * layout every row had before series existed, so the markup stays unchanged.
 */
function MovieDetail({ movie }: { movie: LocalMovie }) {
  const baseUrl = useStore((state) => state.myMovies.baseUrl);
  const [busy, setBusy] = useState<"file" | "folder" | "select" | "kind" | null>(null);
  const [files, setFiles] = useState<LocalMovieFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [folderAsk, setFolderAsk] = useState(false);
  const [prefs, changePrefs] = usePlayerPrefs();
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<VideoPlayerHandle | null>(null);

  // The resume second is frozen while the player runs: a progress reply that
  // reloads the row must not recreate the player mid-film. Opening the pane
  // takes the row's newest position, so closing it and watching again resumes
  // where it stopped rather than where the detail first mounted.
  const [startAt, setStartAt] = useState(() => resumeSeconds(movie));
  const togglePlayer = () => {
    if (!playerOpen) setStartAt(resumeSeconds(movie));
    setPlayerOpen((open) => !open);
  };

  const ready = movie.state === "ready";
  const watchUrl = ready && movie.file ? videoUrl(baseUrl, movie.file) : "";

  // Opening the player scrolls it under the sticky bar. The detail tiles stay
  // below, so the page never feels like it left the film.
  useEffect(() => {
    if (!playerOpen) return;
    frameRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [playerOpen]);

  // The picker belongs to the file: reload when the linked file or folder
  // changes (a re-link replaces every entry), never on a progress reload.
  useEffect(() => {
    if (!movie.folder && !movie.file) return;
    let cancelled = false;
    const load = async () => {
      setFilesLoading(true);
      const next = await loadMovieFiles(movie.key);
      if (cancelled) return;
      setFiles(next);
      setFilesLoading(false);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [movie.key, movie.folder, movie.file]);

  // Keep the stored file visible until the list answers, so the select never
  // paints a blank value on a ready row.
  const pickerFiles =
    movie.file && !files.some((file) => file.path === movie.file)
      ? [
          ...files,
          {
            path: movie.file,
            name: baseName(movie.file),
            relative: baseName(movie.file),
            custom: true,
            selected: true,
            recommended: false,
          },
        ]
      : files;
  const selectedFile = movie.file || "";

  const linkFile = async () => {
    setBusy("file");
    try {
      const path = await chooseMovieFile(movie.folder ?? undefined);
      if (path) await linkMyMovie(movie.key, path, "movie");
    } catch (error) {
      noticeMyMovies(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  // Linking a folder asks what it is before the picker opens: a film folder
  // keeps the dropdown, a series folder indexes its videos as episodes.
  const linkFolder = async (kind: LocalMovieKind) => {
    setFolderAsk(false);
    setBusy("folder");
    try {
      const path = await chooseMovieFolder();
      if (path) await linkMyMovie(movie.key, path, kind);
    } catch (error) {
      noticeMyMovies(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const selectFile = async (path: string) => {
    if (!path || path === movie.file || busy !== null) return;
    setBusy("select");
    try {
      const next = await selectMovieFile(movie.key, path);
      if (next) setFiles(next);
    } finally {
      setBusy(null);
    }
  };

  const switchKind = async (kind: LocalMovieKind) => {
    if (kind === movie.kind) return;
    setBusy("kind");
    try {
      // The reply reloads the row, so the page re-renders as a series and the
      // rail paints from the episodes the same write indexed.
      await setMyMovieKind(movie.key, kind);
    } finally {
      setBusy(null);
    }
  };

  return (
    <article
      className="mm-detail-page"
      id="myMovieDetail"
      data-movie={movie.key}
      data-state={movie.state}
      data-kind={movie.kind}
      aria-labelledby="mmDetailTitle"
    >
      <div className="mm-detail-backrow">
        <button
          type="button"
          className="mm-back"
          data-action="back-to-library"
          onClick={() => selectMyMovie(null)}
        >
          <span aria-hidden="true">←</span> My Movies
        </button>
        <div className="mm-detail-controls">
          <KindSwitch kind={movie.kind} busy={busy !== null} onChange={(kind) => void switchKind(kind)} />
        </div>
      </div>

      <div className="mm-stage" data-player={playerOpen ? "open" : "closed"}>
        {playerOpen && watchUrl ? (
          <div className="mm-player-wrap" ref={frameRef} data-player-open="true">
            <VideoPlayer
              ref={videoRef}
              key={movie.key}
              src={watchUrl}
              title={movie.title}
              startAt={startAt}
              seekStep={prefs.seekStep}
              volume={prefs.volume}
              onProgress={(position, duration) => {
                // A film the player never measured writes nothing: the row keeps
                // the position it had instead of a 0/duration pair. The end is
                // this same write with the measured duration, so no second,
                // stale write can overwrite it.
                if (duration <= 0) return;
                void saveMovieProgress(
                  movie.key,
                  Math.round(position),
                  Math.round(duration)
                );
              }}
            />
            <PlayerControls
              player={videoRef}
              label={movie.title}
              step={prefs.seekStep}
              onStepChange={(step) => changePrefs({ seekStep: step })}
              volume={prefs.volume}
              onVolumeChange={(volume) => changePrefs({ volume })}
            />
          </div>
        ) : null}

        <div className="mm-bento">
          <div className="mm-tile mm-tile-ident mm-hero">
            <HeroCover movie={movie} />

            <div className="mm-hero-copy">
              <h1 className="mm-detail-title" id="mmDetailTitle">
                {movie.title}
              </h1>
              <p className="mm-detail-meta">
                {movie.folder ? baseName(movie.folder) : movie.file ? "Single file" : "Not linked"} ·
                Local video
              </p>

              <div className="mm-badges">
                <span className={cn("mm-state-pill", `state-${movie.state}`)}>
                  {STATE_LABELS[movie.state]}
                </span>
                {movie.progress > 0 ? (
                  <span className="mm-progress-pill">{percentLabel(movie.progress)} watched</span>
                ) : null}
              </div>

              <div className="mm-detail-actions">
                <button
                  type="button"
                  className="mm-action mm-action-primary mm-watch"
                  data-action="watch"
                  disabled={!watchUrl || busy !== null}
                  aria-expanded={playerOpen}
                  title={
                    watchUrl
                      ? playerOpen
                        ? "Close the player"
                        : `Watch ${movie.title}`
                      : movie.file
                        ? "The player server did not start"
                        : STATE_HINTS[movie.state]
                  }
                  aria-label={playerOpen ? "Close player" : `Watch ${movie.title}`}
                  onClick={togglePlayer}
                >
                  {PLAY}
                  {playerOpen
                    ? "Close player"
                    : movie.positionSeconds > 0
                      ? "Continue watching"
                      : "Watch"}
                </button>
                <button
                  type="button"
                  className="mm-action"
                  data-action="link-file"
                  disabled={busy !== null}
                  onClick={() => void linkFile()}
                >
                  {FILE}
                  {movie.file && !movie.folder ? "Re-link video" : "Link video"}
                </button>
                <button
                  type="button"
                  className="mm-action"
                  data-action="link-folder"
                  disabled={busy !== null}
                  onClick={() => setFolderAsk(true)}
                >
                  {FOLDER}
                  {movie.folder ? "Re-link folder" : "Link folder"}
                </button>
                <button
                  type="button"
                  className="mm-action mm-action-quiet"
                  data-action="remove"
                  title="Remove from My Movies (the video stays on disk)"
                  aria-label={`Remove ${movie.title} from My Movies`}
                  onClick={() => void removeMyMovie(movie.key)}
                >
                  {TRASH}
                </button>
              </div>

              {!watchUrl && ready ? (
                <p className="mm-watch-hint">
                  The local player server is unavailable, so this video cannot open right now.
                </p>
              ) : null}
            </div>
          </div>

          <section className="mm-tile mm-tile-facts" aria-label="Watch progress">
            <header className="mm-panel-head">
              <h2>Watching</h2>
            </header>
            <div className="mm-stats">
              <Stat label="Progress" value={progressLabel(movie)} />
              <Stat
                label="Last watched"
                value={movie.lastWatchedAt ? dateLabel(movie.lastWatchedAt) : "Never"}
              />
              <Stat label="Added to My Movies" value={dateLabel(movie.addedAt)} />
            </div>
          </section>

          <section className="mm-tile mm-tile-file" aria-labelledby="mmFileHeading">
            <header className="mm-panel-head">
              <h2 id="mmFileHeading">Video</h2>
            </header>
            <p className={cn("mm-detail-state", `state-${movie.state}`)}>
              {STATE_LABELS[movie.state]}
            </p>
            <dl className="mm-paths">
              <div>
                <dt>Folder</dt>
                <dd className={cn("mm-path", !movie.folder && "empty")}>
                  {movie.folder || (movie.file ? "Single file" : "Not linked")}
                </dd>
              </div>
              <div>
                <dt>Current video</dt>
                <dd className={cn("mm-path", !movie.file && "empty")}>
                  {movie.file ? baseName(movie.file) : "None selected"}
                </dd>
              </div>
            </dl>

            <div className="mm-file">
              <label className="mm-file-label" htmlFor="mmFileSelect">
                Player file
              </label>
              <div className="mm-file-row">
                <select
                  className="mm-file-select"
                  id="mmFileSelect"
                  data-action="player-file"
                  aria-label={`Video file for ${movie.title}`}
                  value={selectedFile}
                  disabled={filesLoading || pickerFiles.length === 0 || busy !== null}
                  onChange={(event) => void selectFile(event.target.value)}
                >
                  {pickerFiles.length === 0 ? (
                    <option value="">
                      {filesLoading ? "Looking for videos…" : "No video found"}
                    </option>
                  ) : null}
                  {pickerFiles.map((file) => (
                    <option key={file.path} value={file.path} title={file.path}>
                      {fileLabel(file)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <section className="mm-tile mm-tile-progress" aria-labelledby="mmProgressHeading">
            <header className="mm-panel-head">
              <h2 id="mmProgressHeading">This video</h2>
            </header>
            <dl className="mm-paths">
              <div>
                <dt>Duration</dt>
                <dd>{movie.durationSeconds > 0 ? clockLabel(movie.durationSeconds) : "Unknown until played"}</dd>
              </div>
              <div>
                <dt>Stopped at</dt>
                <dd>{movie.positionSeconds > 0 ? clockLabel(movie.positionSeconds) : "Not started"}</dd>
              </div>
              <div>
                <dt>Percent</dt>
                <dd>
                  <span className="mm-progress-track mm-progress-large" aria-hidden="true">
                    <span className="mm-progress-fill" style={{ width: percentLabel(movie.progress) }} />
                  </span>
                  <span className="mm-progress-caption">{percentLabel(movie.progress)}</span>
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>

      <FolderKindDialog
        open={folderAsk}
        idPrefix="mmLinkFolder"
        title={`Add a folder to ${movie.title}`}
        onClose={() => setFolderAsk(false)}
        onPick={(kind) => void linkFolder(kind)}
      />
    </article>
  );
}

/** One rail entry's sub-line: what the episode is and how far it got. */
function episodeMeta(episode: LocalMovieEpisode): string {
  if (episode.state === "missing") return "File missing";
  if (episode.positionSeconds > 0) {
    return episode.durationSeconds > 0
      ? `${clockLabel(episode.positionSeconds)} of ${clockLabel(episode.durationSeconds)}`
      : clockLabel(episode.positionSeconds);
  }
  return episode.durationSeconds > 0 ? clockLabel(episode.durationSeconds) : "Not started";
}

/**
 * The series' player, mounted once per selected file.
 *
 * `resumeAt` is frozen at mount, and the parent keys this component by the
 * file, so switching episodes is a remount while a progress reply is just a
 * render. That second is what the player seeks to: recomputing it from the
 * rail on every reply would move `startAt`, and VideoPlayer rebuilds itself
 * when `startAt` changes — skipping ahead would read as the episode opening
 * again.
 */
function SeriesPlayer({
  src,
  title,
  resumeAt,
  episode,
  movieKey,
  seekStep,
  autoPlay,
  volume,
  playerRef,
  onEpisodes,
  onFinish,
}: {
  src: string;
  title: string;
  resumeAt: number;
  episode: LocalMovieEpisode | null;
  movieKey: string;
  seekStep: number;
  autoPlay: boolean;
  volume: number;
  playerRef: RefObject<VideoPlayerHandle | null>;
  onEpisodes: (episodes: LocalMovieEpisode[] | null) => void;
  onFinish: () => void;
}) {
  const [startAt] = useState(resumeAt);

  return (
    <VideoPlayer
      ref={playerRef}
      src={src}
      title={title}
      startAt={startAt}
      seekStep={seekStep}
      autoPlay={autoPlay}
      volume={volume}
      onProgress={(position, duration) => {
        // The end is this same write with the measured duration: a second
        // write from `onEnded` could only repeat it or overwrite it with a
        // stale 0/0 pair while the rail reloads.
        if (!episode || duration <= 0) return;
        void saveMyMovieEpisodeProgress(
          movieKey,
          episode.path,
          Math.round(position),
          Math.round(duration)
        ).then(onEpisodes);
      }}
      onEnded={onFinish}
    />
  );
}

/**
 * A series: the watch page. The player is open from the first paint, the
 * episode rail is the right column (drag videos onto it to add episodes), and
 * the row's records sit below the stage.
 */
function SeriesDetail({ movie }: { movie: LocalMovie }) {
  const baseUrl = useStore((state) => state.myMovies.baseUrl);
  const [episodes, setEpisodes] = useState<LocalMovieEpisode[]>([]);
  const [episodesLoading, setEpisodesLoading] = useState(true);
  const [busy, setBusy] = useState<
    "episode" | "add" | "drop" | "folder" | "kind" | "remove" | "reorder" | null
  >(null);
  const [dropHover, setDropHover] = useState(false);
  const [draggingPath, setDraggingPath] = useState<string | null>(null);
  const draggingRef = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<
    { path: string; position: "before" | "after" } | null
  >(null);
  const [keepAsk, setKeepAsk] = useState(false);
  const [prefs, changePrefs] = usePlayerPrefs();
  const mainRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<VideoPlayerHandle | null>(null);
  const [railHeight, setRailHeight] = useState(0);
  // The episode a roll asked to play; a manual pick clears it so only the
  // viewer's own click ever starts an episode without pressing play.
  const [autoPlayPath, setAutoPlayPath] = useState<string | null>(null);

  // The rail is the series' file list: reload when the row's folder changes
  // (a re-link re-indexes it), never on every progress reply.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setEpisodesLoading(true);
      const next = await loadMovieEpisodes(movie.key);
      if (cancelled) return;
      setEpisodes(next);
      setEpisodesLoading(false);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [movie.key, movie.folder]);

  const current =
    episodes.find((episode) => episode.path === movie.file) ??
    episodes.find((episode) => episode.selected) ??
    null;
  const ready = movie.state === "ready";
  const playerFile = movie.file ?? "";
  const railReady = !episodesLoading;
  /** The episode the player is pointed at, once the rail has answered. */
  const opening = episodes.find((episode) => episode.path === playerFile) ?? null;
  const watchUrl = ready && playerFile ? videoUrl(baseUrl, playerFile) : "";
  const watched = current ? current.progress : movie.progress;
  const currentIndex = current
    ? episodes.findIndex((episode) => episode.path === current.path)
    : -1;
  const previousEpisode = currentIndex > 0 ? episodes[currentIndex - 1] ?? null : null;
  const nextEpisode =
    currentIndex >= 0 && currentIndex < episodes.length - 1
      ? episodes[currentIndex + 1] ?? null
      : null;

  // The rail fills the whole watch column (player, controls and the title
  // box) so nothing is left empty under it; a long episode list scrolls inside
  // that frame instead of stretching the page past the film.
  useEffect(() => {
    const node = mainRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const measure = () => setRailHeight(Math.round(node.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const remember = (next: LocalMovieEpisode[] | null) => {
    if (next) setEpisodes(next);
  };

  const openEpisode = async (path: string, play = false) => {
    if (!path || path === movie.file || busy !== null) return;
    setBusy("episode");
    setAutoPlayPath(play ? path : null);
    try {
      remember(await selectMyMovieEpisode(movie.key, path));
    } catch (error) {
      if (play) setAutoPlayPath(null);
      noticeMyMovies(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  // A finished episode rolls into the next one when auto-next is on; at the
  // last episode it simply stays on the frame the viewer just watched.
  const finishEpisode = () => {
    if (!prefs.autoNext || !nextEpisode || busy !== null) return;
    void openEpisode(nextEpisode.path, true);
  };

  const removeEpisode = async (path: string) => {
    if (!path || busy !== null) return;
    setBusy("remove");
    try {
      remember(await removeMyMovieEpisode(movie.key, path));
    } catch (error) {
      noticeMyMovies(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  /** True while one rail row is being dragged over the others. */
  const isEpisodeDrag = (event: DragEvent<HTMLElement>) =>
    draggingRef.current !== null
    || Array.from(event.dataTransfer?.types ?? []).includes(EPISODE_DRAG_TYPE);

  const clearEpisodeDrag = () => {
    draggingRef.current = null;
    setDraggingPath(null);
    setDropTarget(null);
    setDropHover(false);
  };

  const startEpisodeDrag = (event: DragEvent<HTMLLIElement>, path: string) => {
    if (busy !== null) {
      event.preventDefault();
      return;
    }
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(EPISODE_DRAG_TYPE, path);
      event.dataTransfer.setData("text/plain", path);
    }
    draggingRef.current = path;
    setDraggingPath(path);
    setDropTarget(null);
    setDropHover(false);
  };

  const dragOverEpisode = (event: DragEvent<HTMLLIElement>, path: string) => {
    if (draggingRef.current === null || busy !== null) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    if (path === draggingRef.current) {
      setDropTarget(null);
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const position: "before" | "after" =
      event.clientY < box.top + box.height / 2 ? "before" : "after";
    setDropTarget((previous) =>
      previous?.path === path && previous.position === position
        ? previous
        : { path, position });
  };

  const reorderFromDrop = async (paths: string[]) => {
    if (busy !== null) return;
    const previous = episodes;
    // Paint the new order at once; the reply confirms the persisted ordinals.
    setEpisodes(
      paths.map((path, index) => {
        const found = previous.find((episode) => episode.path === path);
        return found ? { ...found, ordinal: index + 1 } : null;
      }).filter((episode): episode is LocalMovieEpisode => episode !== null)
    );
    setBusy("reorder");
    try {
      const next = await reorderMyMovieEpisodes(movie.key, paths);
      setEpisodes(next ?? previous);
    } catch (error) {
      setEpisodes(previous);
      noticeMyMovies(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const dropOnEpisode = (event: DragEvent<HTMLLIElement>, path: string) => {
    const source = draggingRef.current
      || event.dataTransfer?.getData(EPISODE_DRAG_TYPE)
      || "";
    if (!source || busy !== null) return;
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    const position: "before" | "after" =
      dropTarget?.path === path
        ? dropTarget.position
        : event.clientY < box.top + box.height / 2 ? "before" : "after";
    clearEpisodeDrag();
    if (path === source) return;
    const without = episodes.filter((episode) => episode.path !== source);
    const targetIndex = without.findIndex((episode) => episode.path === path);
    if (targetIndex < 0) return;
    const ordered = without.map((episode) => episode.path);
    ordered.splice(position === "after" ? targetIndex + 1 : targetIndex, 0, source);
    void reorderFromDrop(ordered);
  };

  const addEpisodes = async () => {
    setBusy("add");
    try {
      const picked = await chooseMovieFiles(movie.folder ?? undefined);
      if (picked?.length) remember(await addMyMovieEpisodes(movie.key, picked));
    } catch (error) {
      noticeMyMovies(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  /**
   * A drop trusts the webview's file path first. WebView2 hides it, so a bare
   * name is matched inside the series folder; only when that fails does the
   * native multi-file picker open, so no drop silently disappears.
   */
  const dropEpisodes = async (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropHover(false);
    if (busy !== null) return;
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    if (dropped.length === 0) return;
    setBusy("drop");
    try {
      const paths: string[] = [];
      let unresolved = false;
      for (const file of dropped) {
        const path = (file as File & { path?: string }).path;
        if (path) {
          paths.push(path);
          continue;
        }
        const resolved = await resolveDroppedMovie(movie.key, file.name);
        if (resolved) paths.push(resolved);
        else unresolved = true;
      }
      if (paths.length > 0) remember(await addMyMovieEpisodes(movie.key, paths));
      if (unresolved) {
        const picked = await chooseMovieFiles(movie.folder ?? undefined);
        if (picked?.length) remember(await addMyMovieEpisodes(movie.key, picked));
      }
    } catch (error) {
      noticeMyMovies(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const relinkFolder = async () => {
    setBusy("folder");
    try {
      const path = await chooseMovieFolder();
      if (path) await linkMyMovie(movie.key, path, "series");
    } catch (error) {
      noticeMyMovies(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const switchKind = async (kind: LocalMovieKind, path = "") => {
    if (kind === movie.kind) return;
    if (kind === "series") {
      setBusy("kind");
      try {
        remember(await setMyMovieKind(movie.key, "series", path));
      } finally {
        setBusy(null);
      }
      return;
    }
    setKeepAsk(true);
  };

  const becomeMovie = async (path: string) => {
    setKeepAsk(false);
    setBusy("kind");
    try {
      await setMyMovieKind(movie.key, "movie", path);
    } finally {
      setBusy(null);
    }
  };

  return (
    <article
      className="mm-detail-page mm-series-page"
      id="myMovieDetail"
      data-movie={movie.key}
      data-state={movie.state}
      data-kind={movie.kind}
      aria-labelledby="mmDetailTitle"
    >
      <div className="mm-detail-backrow">
        <button
          type="button"
          className="mm-back"
          data-action="back-to-library"
          onClick={() => selectMyMovie(null)}
        >
          <span aria-hidden="true">←</span> My Movies
        </button>
        <div className="mm-detail-controls">
          <KindSwitch kind={movie.kind} busy={busy !== null} onChange={(kind) => void switchKind(kind)} />
        </div>
      </div>

      <div className="mm-series-stage" data-player="open">
        <div className="mm-series-main" ref={mainRef}>
          {/* A series player is part of the page, not a pane that opens and
              closes, so it does not claim the Escape key the way the film
              player does: Escape leaves the detail in one press. */}
          <div className="mm-player-wrap">
            {watchUrl && railReady ? (
              <SeriesPlayer
                key={playerFile}
                src={watchUrl}
                title={current?.title ?? movie.title}
                resumeAt={opening ? resumeSeconds(opening) : 0}
                episode={current}
                movieKey={movie.key}
                seekStep={prefs.seekStep}
                autoPlay={autoPlayPath === playerFile}
                volume={prefs.volume}
                playerRef={videoRef}
                onEpisodes={remember}
                onFinish={finishEpisode}
              />
            ) : (
              <div className="mm-video mm-video-empty">
                <span className="mm-video-empty-mark" aria-hidden="true">
                  {monogram(current?.title ?? movie.title)}
                </span>
                <p>
                  {!ready
                    ? STATE_LABELS[movie.state]
                    : !railReady
                      ? "Reading the episodes…"
                      : "The local player server is unavailable, so episodes cannot open right now."}
                </p>
              </div>
            )}
          </div>

          {watchUrl && railReady ? (
            <PlayerControls
              player={videoRef}
              label={current?.title ?? movie.title}
              step={prefs.seekStep}
              onStepChange={(step) => changePrefs({ seekStep: step })}
              autoNext={prefs.autoNext}
              onAutoNextChange={(autoNext) => changePrefs({ autoNext })}
              volume={prefs.volume}
              onVolumeChange={(volume) => changePrefs({ volume })}
              onPrevious={
                previousEpisode ? () => void openEpisode(previousEpisode.path) : undefined
              }
              onNext={nextEpisode ? () => void openEpisode(nextEpisode.path) : undefined}
            />
          ) : null}

          <div className="mm-tile mm-series-head mm-hero">
            <HeroCover movie={movie} />

            <div className="mm-hero-copy">
              <h1 className="mm-detail-title" id="mmDetailTitle">
                {movie.title}
              </h1>
              <p className="mm-detail-meta">
                {episodesLoading
                  ? "Reading episodes…"
                  : `${episodes.length} episode${episodes.length === 1 ? "" : "s"}`}
                {current ? ` · Now on ${current.title}` : ""}
              </p>

              <div className="mm-badges">
                <span className={cn("mm-state-pill", `state-${movie.state}`)}>
                  {STATE_LABELS[movie.state]}
                </span>
                {watched > 0 ? (
                  <span className="mm-progress-pill">{percentLabel(watched)} of this episode</span>
                ) : null}
              </div>

              <div className="mm-detail-actions">
                <button
                  type="button"
                  className="mm-action mm-action-primary"
                  data-action="add-episodes"
                  disabled={busy !== null}
                  onClick={() => void addEpisodes()}
                >
                  {PLUS}
                  {busy === "add" ? "Adding…" : "Add episodes"}
                </button>
                <button
                  type="button"
                  className="mm-action"
                  data-action="link-folder"
                  disabled={busy !== null}
                  onClick={() => void relinkFolder()}
                >
                  {FOLDER}
                  {movie.folder ? "Re-link folder" : "Link folder"}
                </button>
                <button
                  type="button"
                  className="mm-action mm-action-quiet"
                  data-action="remove"
                  title="Remove from My Movies (the videos stay on disk)"
                  aria-label={`Remove ${movie.title} from My Movies`}
                  onClick={() => void removeMyMovie(movie.key)}
                >
                  {TRASH}
                </button>
              </div>
            </div>
          </div>
        </div>

        <aside
          className={cn(
            "mm-episode-rail",
            dropHover && "is-hover",
            busy === "drop" && "is-busy"
          )}
          aria-label={`Episodes of ${movie.title}`}
          data-drop-hover={dropHover ? "true" : "false"}
          style={
            railHeight > 0
              ? ({ "--mm-rail-height": `${railHeight}px` } as CSSProperties)
              : undefined
          }
          onDragOver={(event) => {
            if (isEpisodeDrag(event)) return;
            event.preventDefault();
            if (busy === null) setDropHover(true);
          }}
          onDragLeave={(event) => {
            if (isEpisodeDrag(event)) return;
            setDropHover(false);
          }}
          onDrop={(event) => {
            if (isEpisodeDrag(event)) {
              clearEpisodeDrag();
              return;
            }
            void dropEpisodes(event);
          }}
        >
          <header className="mm-episode-head">
            <h2>
              Episodes <span>{episodes.length}</span>
            </h2>
            <button
              type="button"
              className="mm-action mm-action-quiet mm-episode-add"
              data-action="add-episodes"
              disabled={busy !== null}
              onClick={() => void addEpisodes()}
            >
              {PLUS} Add
            </button>
          </header>

          {episodes.length === 0 ? (
            <p className="mm-episode-empty">
              {episodesLoading ? "Reading the folder…" : "No episodes yet"}
            </p>
          ) : (
            <ol className="mm-episode-list" id="mmEpisodeList">
              {episodes.map((episode) => (
                <li
                  key={episode.path}
                  className={cn(
                    "mm-episode-row",
                    draggingPath === episode.path && "is-dragging",
                    dropTarget?.path === episode.path && `drop-${dropTarget.position}`
                  )}
                  data-episode={episode.path}
                  draggable={busy === null}
                  onDragStart={(event) => startEpisodeDrag(event, episode.path)}
                  onDragOver={(event) => dragOverEpisode(event, episode.path)}
                  onDrop={(event) => dropOnEpisode(event, episode.path)}
                  onDragEnd={clearEpisodeDrag}
                >
                  <span className="mm-episode-grip" aria-hidden="true">
                    {GRIP}
                  </span>
                  <button
                    type="button"
                    className={cn(
                      "mm-episode",
                      episode.selected && "is-selected",
                      episode.state === "missing" && "is-missing"
                    )}
                    data-episode={episode.path}
                    data-state={episode.state}
                    aria-current={episode.selected ? "true" : undefined}
                    title={episode.path}
                    disabled={busy !== null && busy !== "drop"}
                    onClick={() => void openEpisode(episode.path)}
                  >
                    <span className="mm-episode-order" aria-hidden="true">
                      {episode.ordinal}
                    </span>
                    <span className="mm-episode-copy">
                      <span className="mm-episode-title">{episode.title}</span>
                      <span className="mm-episode-meta">{episodeMeta(episode)}</span>
                      <span className="mm-progress-track" aria-hidden="true">
                        <span
                          className="mm-progress-fill"
                          style={{ width: percentLabel(episode.progress) }}
                        />
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="mm-episode-remove"
                    data-action="remove-episode"
                    data-episode={episode.path}
                    title={`Remove ${episode.title} from this series (the video stays on disk)`}
                    aria-label={`Remove ${episode.title} from ${movie.title}`}
                    disabled={busy !== null}
                    onClick={() => void removeEpisode(episode.path)}
                  >
                    {REMOVE}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>

      <div className="mm-series-facts">
        <section className="mm-tile" aria-label="Watch progress">
          <header className="mm-panel-head">
            <h2>Watching</h2>
          </header>
          <div className="mm-stats">
            <Stat
              label="This episode"
              value={
                current
                  ? current.positionSeconds > 0
                    ? `${clockLabel(current.positionSeconds)} of ${clockLabel(
                        current.durationSeconds
                      )}`
                    : "Not started"
                  : "No episode"
              }
            />
            <Stat
              label="Last watched"
              value={movie.lastWatchedAt ? dateLabel(movie.lastWatchedAt) : "Never"}
            />
            <Stat label="Added to My Movies" value={dateLabel(movie.addedAt)} />
          </div>
        </section>

        <section className="mm-tile" aria-labelledby="mmSeriesEpisodesHeading">
          <header className="mm-panel-head">
            <h2 id="mmSeriesEpisodesHeading">Episodes</h2>
          </header>
          <dl className="mm-paths">
            <div>
              <dt>Current episode</dt>
              <dd className={cn("mm-path", !current && "empty")}>
                {current ? current.title : "None selected"}
              </dd>
            </div>
            <div>
              <dt>Order</dt>
              <dd>
                {current
                  ? `Episode ${current.ordinal} of ${episodes.length}`
                  : "Natural order of the file names"}
              </dd>
            </div>
            <div>
              <dt>Watched</dt>
              <dd>
                {episodes.filter((episode) => episode.progress > 0).length} of {episodes.length}
                {" "}started
              </dd>
            </div>
          </dl>
        </section>

        <section className="mm-tile" aria-labelledby="mmSeriesFileHeading">
          <header className="mm-panel-head">
            <h2 id="mmSeriesFileHeading">On this machine</h2>
          </header>
          <p className={cn("mm-detail-state", `state-${movie.state}`)}>
            {STATE_LABELS[movie.state]}
          </p>
          <dl className="mm-paths">
            <div>
              <dt>Folder</dt>
              <dd className={cn("mm-path", !movie.folder && "empty")}>
                {movie.folder || "No folder linked"}
              </dd>
            </div>
            <div>
              <dt>Current video</dt>
              <dd className={cn("mm-path", !movie.file && "empty")}>
                {movie.file ? baseName(movie.file) : "None selected"}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <KeepEpisodeDialog
        open={keepAsk}
        episodes={episodes}
        onClose={() => setKeepAsk(false)}
        onConfirm={(path) => void becomeMovie(path)}
      />
    </article>
  );
}

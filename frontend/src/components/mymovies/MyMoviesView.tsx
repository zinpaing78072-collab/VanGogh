import { useState, type CSSProperties } from "react";
import {
  clearMyMoviesNotice,
  openProfile,
  openSettings,
  selectMyMovie,
} from "../../app/actions";
import { useStore } from "../../app/store";
import type { LocalMovie, LocalMovieKind } from "../../app/types";
import { chooseMovieFile, chooseMovieFolder } from "../../bridge/commands";
import {
  addFileToMyMovies,
  addFolderToMyMovies,
  useMyMovies,
  useMyMoviePosters,
  useSelectedMovie,
} from "../../hooks/useMyMovies";
import { cn } from "../../lib/cn";
import { messageOf } from "../../lib/format";
import {
  STATE_LABELS,
  monogram,
  percentLabel,
  progressLabel,
  sortMovies,
} from "../../lib/myMovies";
import { LibraryNavBar } from "../shell/LibraryNavBar";
import { FolderKindDialog } from "./MovieDialogs";
import { MyMovieDetail } from "./MyMovieDetail";

/**
 * My Movies — the local video library.
 *
 * A row is a direct import of one video or a folder of videos, and nothing is
 * copied: the row references the file where it lives, and the player streams it
 * from the loopback server. A folder row may hold several videos (a film plus
 * its extras); the detail page's dropdown picks the one the player opens.
 *
 * Both import routes use the native picker. The page sends the chosen path
 * once; every later read addresses the row by key and the file comes from the
 * database.
 */

type MovieLane = "shelf" | "watching" | "unwatched";

const LANES: { id: MovieLane; label: string }[] = [
  { id: "shelf", label: "Shelf" },
  { id: "watching", label: "Watching" },
  { id: "unwatched", label: "Unwatched" },
];

const LANE_TITLES: Record<MovieLane, string> = {
  shelf: "Your shelf",
  watching: "Watching now",
  unwatched: "Unwatched",
};

/**
 * The card's artwork. A local row has no catalogue poster, so the page asks
 * the Java side to resolve its title on TMDB once; `art` is that cached image
 * for this row. A row that never matched, or a decode failure, keeps the
 * monogram — the same honest placeholder the book and game cards use.
 */
function CardArt({ movie, art }: { movie: LocalMovie; art?: string }) {
  const [failedArt, setFailedArt] = useState<string | null>(null);
  const show = Boolean(art) && failedArt !== art;
  return (
    <span className="mm-card-art card-poster">
      <span className={cn("mm-card-fallback", show && "hidden")} aria-hidden="true">
        {monogram(movie.title)}
      </span>
      {show ? (
        <img
          className="mm-card-img"
          alt={`${movie.title} poster`}
          src={art}
          loading="lazy"
          decoding="async"
          onError={() => setFailedArt(art ?? null)}
        />
      ) : null}
      <span className={cn("mm-state", `state-${movie.state}`)}>
        {STATE_LABELS[movie.state]}
      </span>
    </span>
  );
}

/**
 * The shelf card is the movie grid's poster card: the shared `.movie-card`
 * shell, a 2:3 poster, then the title. The state pill and the progress bar are
 * the two things a catalogue card does not need.
 */
function Card({
  movie,
  art,
  index,
  onOpen,
}: {
  movie: LocalMovie;
  art?: string;
  index: number;
  onOpen: () => void;
}) {
  const progress = progressLabel(movie);
  const percent = percentLabel(movie.progress);
  return (
    <article
      className={cn("movie-card mm-card", movie.state === "ready" && "is-ready")}
      data-movie={movie.key}
      data-state={movie.state}
      style={{ "--i": index } as CSSProperties}
    >
      <button
        type="button"
        className="mm-card-open"
        aria-label={`${movie.title}, ${STATE_LABELS[movie.state]}, ${progress}`}
        onClick={onOpen}
      >
        <CardArt movie={movie} art={art} />
        <span className="card-info mm-card-copy">
          <span className="card-title mm-card-title">{movie.title}</span>
          <span className="card-meta mm-card-meta">
            {movie.kind === "series"
              ? "TV series"
              : movie.folder
                ? "Folder"
                : movie.file
                  ? "Single file"
                  : "Not linked"}{" "}
            · Local video
          </span>
          <span className="mm-card-progress">
            <span className="mm-card-progress-text">{progress}</span>
            <span className="mm-progress-track" aria-hidden="true">
              <span className="mm-progress-fill" style={{ width: percent }} />
            </span>
          </span>
        </span>
      </button>
    </article>
  );
}

export function MyMoviesView({ hidden, collapsed }: { hidden: boolean; collapsed: boolean }) {
  useMyMovies();
  const status = useStore((state) => state.myMovies.status);
  const error = useStore((state) => state.myMovies.error);
  const notice = useStore((state) => state.myMovies.notice);
  const rows = useStore((state) => state.myMovies.rows);
  const art = useStore((state) => state.myMovies.art);
  const selected = useSelectedMovie();
  const [adding, setAdding] = useState<"file" | "folder" | null>(null);
  const [folderAsk, setFolderAsk] = useState(false);
  const [lane, setLane] = useState<MovieLane>("shelf");

  useMyMoviePosters(hidden, rows.length);

  const sorted = sortMovies(rows);
  const unlinked = rows.filter((row) => row.state !== "ready").length;
  const watching = rows.filter((row) => row.positionSeconds > 0 && row.progress < 1).length;
  const unwatched = rows.filter((row) => row.positionSeconds === 0).length;
  const visible = sorted.filter((row) =>
    lane === "watching"
      ? row.positionSeconds > 0 && row.progress < 1
      : lane === "unwatched"
        ? row.positionSeconds === 0
        : true
  );

  const summary = rows.length
    ? lane === "watching"
      ? `${watching} title${watching === 1 ? "" : "s"} in progress`
      : lane === "unwatched"
        ? `${unwatched} title${unwatched === 1 ? "" : "s"} waiting to be played`
        : `${rows.length} title${rows.length === 1 ? "" : "s"}` +
          (watching ? ` · ${watching} in progress` : "") +
          (unlinked ? ` · ${unlinked} needing a video` : " · every title ready")
    : "Videos on this machine, indexed in place.";

  const emptyCopy =
    lane === "watching"
      ? {
          title: "Nothing in progress",
          text: "Play a movie and the player records the second it stops on.",
        }
      : lane === "unwatched"
        ? {
            title: "Every movie is started",
            text: "Play a movie to begin; its position is remembered from then on.",
          }
        : {
            title: error ? "The index is unavailable" : "No movies yet",
            text: "Add a video or a folder of videos with +.",
          };

  // A lane is the shelf's filter, so picking one also leaves an open movie. The
  // detail would otherwise swallow the click, and the bar's Watching and
  // Unwatched items would look dead.
  const pickLane = (id: string) => {
    setLane(id as MovieLane);
    if (selected) selectMyMovie(null);
  };

  const backToShelf = () => {
    setLane("shelf");
    if (selected) selectMyMovie(null);
  };

  const addFile = async () => {
    setAdding("file");
    try {
      const path = await chooseMovieFile();
      if (path) await addFileToMyMovies(path);
    } catch (pickerError) {
      console.error(messageOf(pickerError));
    } finally {
      setAdding(null);
    }
  };

  // A folder import asks what the folder is before the picker opens: a film
  // keeps today's page, a series indexes its videos as episodes.
  const addFolder = async (kind: LocalMovieKind) => {
    setFolderAsk(false);
    setAdding("folder");
    try {
      const path = await chooseMovieFolder();
      if (path) await addFolderToMyMovies(path, kind);
    } catch (pickerError) {
      console.error(messageOf(pickerError));
    } finally {
      setAdding(null);
    }
  };

  return (
    <section className={cn("mm-view", hidden && "hidden")} id="myMoviesView">
      <LibraryNavBar
        tag="MOVIES"
        label="My Movies"
        collapsed={collapsed}
        items={LANES.map((item) => ({
          ...item,
          count:
            item.id === "shelf" ? rows.length : item.id === "watching" ? watching : unwatched,
        }))}
        active={lane}
        onSelect={pickLane}
        onHome={backToShelf}
        add={{
          label: "Add movies",
          eyebrow: "ADD TO MY MOVIES",
          heading: "Add a video or a folder",
          actions: [
            {
              id: "addMovieFile",
              label: adding === "file" ? "Adding…" : "Add a video",
              hint: "One file, referenced where it lives",
              disabled: adding !== null,
              primary: true,
              onClick: () => void addFile(),
            },
            {
              id: "addMovieFolder",
              label: adding === "folder" ? "Adding…" : "Add a folder",
              hint: "A film folder or a whole TV series",
              disabled: adding !== null,
              onClick: () => setFolderAsk(true),
            },
          ],
          note: adding
            ? "Waiting for the picker…"
            : "Folders are scanned recursively; nothing is copied into the app.",
        }}
        notes={[
          {
            title: rows.length ? "Local library indexed" : "No videos indexed yet",
            text: rows.length
              ? `${rows.length} movie${rows.length === 1 ? "" : "s"} · ${watching} in progress`
              : "Add a video with +. Every row references the file where it lives.",
            time: "now",
          },
          {
            title: "Add movies with +",
            text: "A video or a folder of videos is linked in place; watch progress stays with the row.",
            time: "tip",
          },
        ]}
        onProfile={openProfile}
        onSettings={openSettings}
      />

      <main className="container mm-container">
        {error ? (
          <div className="mm-message mm-message-error" id="myMoviesError">
            <strong>Could not load My Movies</strong>
            <span>{error}</span>
          </div>
        ) : null}

        {notice ? (
          <div className="mm-message" id="myMoviesNotice" role="status">
            <span>{notice}</span>
            <button type="button" className="mm-message-close" onClick={clearMyMoviesNotice}>
              Dismiss
            </button>
          </div>
        ) : null}

        {selected ? (
          <MyMovieDetail key={selected.key} movie={selected} />
        ) : (
          <section className="mm-library" aria-labelledby="mmLibraryHeading">
            <header className="mm-shelf-head">
              <p className="mm-kicker">Library</p>
              <h1 className="mm-title">My Movies</h1>
              <p className="mm-sub" id="mmShelfSummary">
                {summary}
              </p>
            </header>

            <h2 className="mm-library-heading" id="mmLibraryHeading">
              {LANE_TITLES[lane]}
              <span>{visible.length}</span>
            </h2>

            {status === "loading" && rows.length === 0 ? (
              <div className="mm-grid" aria-busy="true">
                {Array.from({ length: 6 }, (_, index) => (
                  <div key={index} className="mm-card mm-card-skeleton">
                    <span className="mm-card-art card-poster" />
                    <span className="mm-card-copy">
                      <span className="skeleton-line" style={{ width: "72%" }} />
                      <span className="skeleton-line" style={{ width: "46%" }} />
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {status !== "loading" && visible.length === 0 ? (
              <div className="mm-empty" id="myMoviesEmpty">
                <strong>{emptyCopy.title}</strong>
                <p>{emptyCopy.text}</p>
              </div>
            ) : null}

            {visible.length ? (
              <div className="mm-grid" id="myMoviesGrid">
                {visible.map((movie) => (
                  <Card
                    key={movie.key}
                    movie={movie}
                    art={art[movie.key]}
                    index={sorted.indexOf(movie)}
                    onOpen={() => selectMyMovie(movie.key)}
                  />
                ))}
              </div>
            ) : null}
          </section>
        )}
      </main>

      <FolderKindDialog
        open={folderAsk}
        idPrefix="mmAddFolder"
        title="Is this folder a movie or a TV series?"
        note="A movie folder keeps one video and a dropdown; a series folder becomes a watch page with episodes."
        onClose={() => setFolderAsk(false)}
        onPick={(kind) => void addFolder(kind)}
      />
    </section>
  );
}

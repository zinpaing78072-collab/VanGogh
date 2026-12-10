import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from "react";
import { useStore } from "../../app/store";
import { cn } from "../../lib/cn";
import {
  filterTracks,
  formatDuration,
  sortTracks,
  type SortDirection,
  type Track,
  type TrackSortKey,
} from "../../lib/music";
import { DEMO_TRACKS } from "./demoTracks";
import { EMPTY_COVER, coverSrc } from "./covers";
import {
  clearLocalFiles,
  dropHasFolder,
  folderName,
  folderOf,
  importMusicFiles,
  importMusicFolder,
  removeLocalFile,
  useLocalLibrary,
} from "./localLibrary";
import { PlayerDock } from "./PlayerDock";
import {
  setMiniStopOnClose,
  setMiniVisualizer,
  useMiniPlayer,
} from "./miniPlayer";
import { myMusicPlayer, usePlayerValue } from "./transport";
import { CloseIcon, GripIcon, PauseIcon, PlayIcon } from "./playerIcons";
import { VisualizerStage } from "./visualizer/VisualizerStage";
import {
  EQ_BANDS,
  EQ_PRESETS,
  setEqBand,
  setEqEnabled,
  setEqPreset,
  useEqualizer,
} from "./equalizer";

type MusicView =
  | "home"
  | "tracks"
  | "albums"
  | "artists"
  | "genres"
  | "folders"
  | "queue"
  | "now";

interface TrackFilter {
  kind: "album" | "artist" | "genre";
  value: string;
}

interface TrackGroup {
  key: string;
  tracks: Track[];
}

interface SortOption {
  value: string;
  label: string;
  key: TrackSortKey;
  direction: SortDirection;
}

const NAV: { id: MusicView; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "tracks", label: "All tracks" },
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "genres", label: "Genres" },
  { id: "folders", label: "Folders" },
  { id: "queue", label: "Queue" },
];

const PAGE = 50;

const SORTS: SortOption[] = [
  { value: "title:asc", label: "Title A–Z", key: "title", direction: "asc" },
  { value: "artist:asc", label: "Artist A–Z", key: "artist", direction: "asc" },
  { value: "album:asc", label: "Album A–Z", key: "album", direction: "asc" },
  { value: "duration:desc", label: "Longest first", key: "duration", direction: "desc" },
];

/** Deterministic grouping: most tracks first, then name. */
function groupTracks(tracks: readonly Track[], keyOf: (track: Track) => string): TrackGroup[] {
  const groups = new Map<string, Track[]>();
  for (const track of tracks) {
    const key = keyOf(track) || "Untitled";
    const list = groups.get(key);
    if (list) list.push(track);
    else groups.set(key, [track]);
  }
  return [...groups.entries()]
    .map(([key, list]) => ({ key, tracks: list }))
    .sort((left, right) => right.tracks.length - left.tracks.length || left.key.localeCompare(right.key));
}

function shuffleTracks(tracks: readonly Track[]): Track[] {
  const copy = [...tracks];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap] as Track, copy[index] as Track];
  }
  return copy;
}

function plural(count: number, noun: string): string {
  return count + " " + noun + (count === 1 ? "" : "s");
}

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/** The avatar fallback used everywhere the signed-in user is shown. */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "U";
}

/** A demo row has no path, so it belongs to the bundled fallback folder. */
function trackFolder(track: Track): string {
  return track.demo ? "Bundled demo library" : folderOf(track.path);
}

/** Embedded art when the tags carry it, otherwise the generated album cover. */
function artOf(track: Track | undefined): string {
  if (!track) return EMPTY_COVER;
  return track.cover || coverSrc(track.album);
}

/** The extension label shown under the Now playing title. */
function formatOf(track: Track): string {
  if (track.demo) return "Demo";
  const name = track.path.split(/[\\/]/).pop() ?? track.path;
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "File" : name.slice(dot + 1).toUpperCase();
}

/**
 * My Music — the local library, its dashboard and its dock.
 *
 * Java owns the index (`local_song`) and the loopback media server; this view
 * imports folders and dropped files, reads tags with music-metadata, and plays
 * the files through the Howler transport. The bundled demo rows are a fallback
 * only: they appear when the index is empty so the page never looks broken.
 * Every screen renders inside this one section, so the page never spills into
 * the shell: no custom sidebar, no app-wide stylesheet, and hiding the section
 * leaves the rest of VanGogh exactly as it was.
 */
export function MyMusicView({ hidden, collapsed }: { hidden: boolean; collapsed: boolean }) {
  const profile = useStore((state) => state.profile);
  const [tab, setTab] = useState<MusicView>("home");
  const [query, setQuery] = useState("");
  const [sortValue, setSortValue] = useState(SORTS[0]?.value ?? "title:asc");
  const [limit, setLimit] = useState(PAGE);
  const [filter, setFilter] = useState<TrackFilter | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [notiOpen, setNotiOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [dropActive, setDropActive] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  // WebKit can fire the first `dragover` before React commits the drag-start
  // state, so the row that started the drag is tracked in a ref as well.
  const dragFrom = useRef<number | null>(null);
  const local = useLocalLibrary();
  const eq = useEqualizer();
  const mini = useMiniPlayer();

  // A hidden page must not keep the app's Escape handler hostage or resurrect a
  // drawer from a previous visit. Adjust during render (the React-documented
  // pattern) instead of cascading an effect.
  const [wasHidden, setWasHidden] = useState(hidden);
  if (hidden !== wasHidden) {
    setWasHidden(hidden);
    if (hidden) {
      setDrawer(false);
      setAddOpen(false);
      setNotiOpen(false);
      setUserOpen(false);
    }
  }

  const currentId = usePlayerValue((player) => player.track?.id ?? "");
  const playing = usePlayerValue((player) => player.playing);
  const queue = usePlayerValue((player) => player.queue);
  const queueIndex = usePlayerValue((player) => player.queueIndex);
  const playerError = usePlayerValue((player) => player.error);

  // The index is the source of truth; demo rows are the empty-library fallback.
  const tracks = local.tracks.length > 0 ? local.tracks : DEMO_TRACKS;
  const groups = useMemo(
    () => ({
      album: groupTracks(tracks, (track) => track.album),
      artist: groupTracks(tracks, (track) => track.artist),
      genre: groupTracks(tracks, (track) => track.genre),
      folder: groupTracks(tracks, trackFolder),
    }),
    [tracks]
  );
  const trackById = useMemo(() => new Map(tracks.map((track) => [track.id, track])), [tracks]);
  const topCollections = groups.album.slice(0, 3);
  const recent = useMemo(() => [...tracks].slice(-8).reverse(), [tracks]);

  const libraryStats = useMemo(() => {
    const folders = new Set(tracks.map(trackFolder)).size;
    return (
      plural(tracks.length, "track") +
      " · " +
      plural(groups.album.length, "album") +
      " · " +
      plural(groups.artist.length, "artist") +
      " · " +
      plural(folders, "folder")
    );
  }, [tracks, groups]);

  const current = currentId ? trackById.get(currentId) ?? null : null;

  const sort = SORTS.find((option) => option.value === sortValue) ?? (SORTS[0] as SortOption);
  const sorted = useMemo(() => {
    let matched = filterTracks(tracks, query);
    if (filter) {
      matched = matched.filter((track) => {
        if (filter.kind === "album") return track.album === filter.value;
        if (filter.kind === "artist") return track.artist === filter.value;
        return track.genre === filter.value;
      });
    }
    return sortTracks(matched, sort.key, sort.direction);
  }, [tracks, query, filter, sort.key, sort.direction]);
  const visible = sorted.slice(0, limit);

  // Playback deliberately survives leaving this page: the floating player in
  // App owns the transport outside My Music, and its Settings switch decides
  // whether closing that window pauses the music.

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // A decode/open failure is the only thing the transport cannot show in the
  // dock itself, so surface it once. Adjusting during render is the React-
  // documented alternative to an effect that immediately calls setState.
  const [lastError, setLastError] = useState<string | null>(null);
  if (playerError && playerError !== lastError) {
    setLastError(playerError);
    setToast(playerError);
  }

  // A drop outside the + panel must not make the webview navigate to the file.
  useEffect(() => {
    if (hidden) return;
    const prevent = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, [hidden]);

  // Overlays close before the page does. The app's Escape hook listens on the
  // document, so a capture-phase listener here can stop it while one is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (!drawer && !addOpen && !notiOpen && !userOpen) return;
      event.stopPropagation();
      setDrawer(false);
      setAddOpen(false);
      setNotiOpen(false);
      setUserOpen(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [drawer, addOpen, notiOpen, userOpen]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab]);

  const go = (next: MusicView) => {
    setTab(next);
  };

  const showTracks = (next: TrackFilter | null) => {
    setFilter(next);
    setQuery("");
    setLimit(PAGE);
    setTab("tracks");
  };

  const play = (list: readonly Track[], index: number) => {
    myMusicPlayer.playQueue(list, index);
  };

  const shufflePlay = () => {
    play(shuffleTracks(tracks), 0);
    setToast("Shuffled " + plural(tracks.length, "track"));
  };

  const notify = (message: string) => {
    setToast(message);
  };

  const openFolder = async () => {
    notify("Choose a music folder…");
    await importMusicFolder();
  };

  const openFiles = async () => {
    notify("Choose audio files…");
    await importMusicFiles();
  };

  // A webview drop never exposes the dropped file's path, so the drop hands
  // the choice back to the OS: a folder opens the folder picker, files open
  // the multi-file picker. Either way the originals are indexed in place.
  const dropFiles = async (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDropActive(false);
    if (event.dataTransfer.types.length === 0) {
      notify("Drop audio files or a folder in this panel.");
      return;
    }
    if (dropHasFolder(event.dataTransfer)) {
      notify("Pick the dropped folder to scan it in place…");
      await importMusicFolder();
      return;
    }
    notify("Pick the dropped files to link them in place…");
    await importMusicFiles();
  };

  const removeTrack = async (track: Track) => {
    if (track.demo || !track.path) return;
    await removeLocalFile(track.path);
    notify(`Removed ${track.title}`);
  };

  const clearLibrary = async () => {
    if (!window.confirm("Remove every track from the local index? Files on disk are untouched.")) {
      return;
    }
    await clearLocalFiles();
    myMusicPlayer.clearQueue();
    notify("Local library cleared. Demo rows are back.");
  };

  const changeQuery = (value: string) => {
    setQuery(value);
    setLimit(PAGE);
  };

  const changeSort = (value: string) => {
    setSortValue(value);
    setLimit(PAGE);
  };

  const closePopovers = () => {
    setAddOpen(false);
    setNotiOpen(false);
    setUserOpen(false);
  };

  const toggleAdd = () => {
    setAddOpen((open) => !open);
    setNotiOpen(false);
    setUserOpen(false);
  };

  const toggleNoti = () => {
    setNotiOpen((open) => !open);
    setAddOpen(false);
    setUserOpen(false);
  };

  const toggleUser = () => {
    setUserOpen((open) => !open);
    setAddOpen(false);
    setNotiOpen(false);
  };

  return (
    <section
      className={cn("mymusic-view mymusic-proto", hidden && "hidden")}
      id="myMusicView"
      aria-label="My Music"
    >
      <div className="app-shell">
        <header className="topbar">
          {/* The expanded sidebar already carries the wordmark, so the music
              top bar only repeats it once the rail has collapsed to icons. */}
          {collapsed && (
            <button
              type="button"
              className="topbar-brand"
              title="Music home"
              onClick={() => go("home")}
            >
              <span className="brand-mark" aria-hidden="true">
                ◈
              </span>
              <span className="brand-word">VAN GOGH</span>
              <span className="brand-tag">MUSIC</span>
            </button>
          )}

          <nav className="topnav" id="topnav" aria-label="Music library">
            {NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                className={cn("topnav-item", tab === item.id && "is-active")}
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => go(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="topbar-actions">
            <div className="menu-anchor">
              <button
                type="button"
                className="icon-btn add-btn"
                id="add-toggle"
                aria-label="Add music"
                aria-haspopup="dialog"
                aria-expanded={addOpen}
                title="Add music"
                onClick={toggleAdd}
              >
                ＋
              </button>
              {addOpen && (
                <div
                  className="popover add-popover"
                  id="add-popover"
                  role="dialog"
                  aria-label="Add music"
                >
                  <header className="popover-head">
                    <div>
                      <div className="eyebrow">ADD MUSIC</div>
                      <h2>Open a folder or drop files</h2>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Close add panel"
                      onClick={() => setAddOpen(false)}
                    >
                      ×
                    </button>
                  </header>
                  <div
                    className={cn("add-dropzone", dropActive && "is-over")}
                    tabIndex={0}
                    role="button"
                    aria-label="Import music"
                    onClick={() => void openFolder()}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        void openFolder();
                      }
                    }}
                    onDragEnter={(event) => {
                      event.preventDefault();
                      setDropActive(true);
                    }}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDropActive(true);
                    }}
                    onDragLeave={() => setDropActive(false)}
                    onDrop={(event) => void dropFiles(event)}
                  >
                    <span className="dropzone-icon" aria-hidden="true">
                      ⇣
                    </span>
                    <strong>Drop audio files or folders here</strong>
                    <span>
                      Files are indexed where they live and streamed from there — nothing is
                      copied.
                    </span>
                  </div>
                  <div className="shortcuts">
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => void openFolder()}
                    >
                      Open folder…
                    </button>
                    <button type="button" className="btn" onClick={() => void openFiles()}>
                      Add files…
                    </button>
                  </div>
                  <p className="popover-note" role="status" aria-live="polite">
                    {local.error
                      ? local.error
                      : local.progress ||
                        (local.tracks.length > 0
                          ? `Indexed ${plural(local.tracks.length, "track")} in local_song.`
                          : "No files indexed yet. Demo rows stand in until you add music.")}
                  </p>
                </div>
              )}
            </div>

            <div className="menu-anchor">
              <button
                type="button"
                className="icon-btn noti-btn"
                id="noti-btn"
                aria-label="Notifications"
                aria-haspopup="dialog"
                aria-expanded={notiOpen}
                title="Notifications"
                onClick={toggleNoti}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6.5 9a5.5 5.5 0 0 1 11 0v3.2l1.6 2.6a.8.8 0 0 1-.7 1.2H5.6a.8.8 0 0 1-.7-1.2L6.5 12.2V9Z" />
                  <path d="M10 19a2.2 2.2 0 0 0 4 0" />
                </svg>
              </button>
              {notiOpen && (
                <div
                  className="popover noti-popover"
                  id="noti-popover"
                  role="dialog"
                  aria-label="Notifications"
                >
                  <header className="popover-head">
                    <div>
                      <div className="eyebrow">ACTIVITY</div>
                      <h2>Notifications</h2>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Close notifications"
                      onClick={() => setNotiOpen(false)}
                    >
                      ×
                    </button>
                  </header>
                  <div className="noti-list">
                    <div className="noti-item is-unread">
                      <span className="noti-dot" aria-hidden="true" />
                      <div className="noti-main">
                        <strong>
                          {local.tracks.length > 0 ? "Local library indexed" : "Demo library ready"}
                        </strong>
                        <span>{libraryStats}</span>
                      </div>
                      <span className="noti-time">now</span>
                    </div>
                    <div className="noti-item">
                      <span className="noti-dot" aria-hidden="true" />
                      <div className="noti-main">
                        <strong>Add music with +</strong>
                        <span>
                          Folders are scanned recursively; files are linked where they live and
                          saved to local_song.
                        </span>
                      </div>
                      <span className="noti-time">tip</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="menu-anchor">
              <button
                type="button"
                className="avatar-btn"
                id="user-btn"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={userOpen}
                onClick={toggleUser}
              >
                <span className="avatar">
                  {profile.photo ? (
                    <img src={profile.photo} alt="" />
                  ) : (
                    initialsOf(profile.name)
                  )}
                </span>
                <span className="avatar-name">{profile.name}</span>
                <span className="avatar-caret" aria-hidden="true">
                  ▾
                </span>
              </button>
              {userOpen && (
                <div
                  className="popover user-popover"
                  id="user-popover"
                  role="menu"
                  aria-label="Account menu"
                >
                  <div className="user-card">
                    <span className="avatar avatar-lg">
                      {profile.photo ? (
                        <img src={profile.photo} alt="" />
                      ) : (
                        initialsOf(profile.name)
                      )}
                    </span>
                    <div>
                      <strong>{profile.name}</strong>
                      <span>@{profile.username}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="menu-row"
                    role="menuitem"
                    onClick={() => {
                      closePopovers();
                      setDrawer(true);
                    }}
                  >
                    <span aria-hidden="true">⚙</span> Settings
                  </button>
                  <button
                    type="button"
                    className="menu-row"
                    role="menuitem"
                    onClick={() => {
                      closePopovers();
                      void clearLibrary();
                    }}
                  >
                    <span aria-hidden="true">⌫</span> Clear local library
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="main-column">
          {tab === "home" && (
            <section className="view view-home" id="view-home">
              <header className="dash-head">
                <div>
                  <div className="eyebrow">YOUR LIBRARY</div>
                  <h1 className="dash-greeting" id="dash-greeting">
                    {greeting()}
                  </h1>
                  <p className="dash-sub" id="dash-stats">
                    {libraryStats}
                  </p>
                </div>
                <div className="dash-head-actions">
                  <button type="button" className="btn" onClick={() => showTracks(null)}>
                    View all tracks
                  </button>
                  <button type="button" className="btn primary" id="dash-shuffle" onClick={shufflePlay}>
                    Shuffle play
                  </button>
                </div>
              </header>

              <div className="section-line dash-section-head">
                <h2>Top collections</h2>
                <span>Albums and folders with the most tracks</span>
              </div>
              <div className="dash-collections" id="dash-collections">
                {topCollections.map((group) => (
                  <article className="collection-card panel" key={group.key}>
                    <button
                      type="button"
                      className="collection-open"
                      aria-label={`Open ${group.key}`}
                      onClick={() => showTracks({ kind: "album", value: group.key })}
                    >
                      <img className="collection-cover" src={artOf(group.tracks[0])} alt="" />
                      <span className="collection-meta">
                        <span className="collection-kicker">
                          ALBUM · {plural(group.tracks.length, "track").toUpperCase()}
                        </span>
                        <span className="collection-name">{group.key}</span>
                        <span className="collection-sub">{group.tracks[0]?.artist ?? "Unknown artist"}</span>
                      </span>
                    </button>
                    <ul className="collection-tracks">
                      {group.tracks.slice(0, 4).map((track, index) => (
                        <li key={track.id}>
                          <button
                            type="button"
                            className="collection-track"
                            title={`Play ${track.title}`}
                            onClick={() => play(group.tracks, index)}
                          >
                            <span className="ct-index">{index + 1}</span>
                            <span className="ct-name">{track.title}</span>
                            <span className="ct-play" aria-hidden="true">
                              <PlayIcon />
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>

              <div className="dash-body">
                <section className="panel dash-panel">
                  <header className="panel-head">
                    <div>
                      <div className="eyebrow">RECENT</div>
                      <h2>Recently added</h2>
                    </div>
                    <button type="button" className="text-btn" onClick={() => showTracks(null)}>
                      See all
                    </button>
                  </header>
                  <div className="recent-list" id="dash-recent">
                    {recent.map((track, index) => (
                      <div
                        key={track.id}
                        className="recent-row"
                        role="button"
                        tabIndex={0}
                        onClick={() => play(recent, index)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            play(recent, index);
                          }
                        }}
                      >
                        <span className="recent-index">{String(index + 1).padStart(2, "0")}</span>
                        <img className="recent-cover" src={artOf(track)} alt="" />
                        <div className="recent-main">
                          <div className="recent-name">{track.title}</div>
                          <div className="recent-artist">
                            {track.artist} · {track.album}
                          </div>
                        </div>
                        <span className="recent-play" aria-hidden="true">
                          {track.id === currentId && playing ? <PauseIcon /> : <PlayIcon />}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="panel dash-now">
                  <header className="panel-head">
                    <div>
                      <div className="eyebrow">NOW PLAYING</div>
                      <h2>On the deck</h2>
                    </div>
                    <button type="button" className="text-btn" onClick={() => go("now")}>
                      Open player
                    </button>
                  </header>
                  <div className="dash-now-body">
                    <img
                      id="dash-now-art"
                      src={current ? artOf(current) : EMPTY_COVER}
                      alt=""
                    />
                    <div className="dash-now-meta">
                      <strong id="dash-now-title">{current ? current.title : "Nothing loaded"}</strong>
                      <span id="dash-now-artist">
                        {current ? `${current.artist} · ${current.album}` : "Add music to begin"}
                      </span>
                      <button
                        type="button"
                        className="btn primary"
                        id="dash-play"
                        onClick={() => (current ? myMusicPlayer.toggle() : play(tracks, 0))}
                      >
                        {current && playing ? "Pause" : "Play"}
                      </button>
                    </div>
                  </div>
                </section>
              </div>

              <div className="browse-row" id="browse-row">
                <span className="browse-label">BROWSE</span>
                <button type="button" className="browse-chip" onClick={() => showTracks(null)}>
                  <span aria-hidden="true">☰</span> All tracks
                </button>
                <button type="button" className="browse-chip" onClick={() => go("albums")}>
                  <span aria-hidden="true">▤</span> Albums
                </button>
                <button type="button" className="browse-chip" onClick={() => go("artists")}>
                  <span aria-hidden="true">◉</span> Artists
                </button>
                <button type="button" className="browse-chip" onClick={() => go("genres")}>
                  <span aria-hidden="true">◈</span> Genres
                </button>
                <button type="button" className="browse-chip" onClick={() => go("folders")}>
                  <span aria-hidden="true">⌁</span> Folders
                </button>
                <button type="button" className="browse-chip" onClick={() => go("queue")}>
                  <span aria-hidden="true">≡</span> Queue
                </button>
              </div>
            </section>
          )}

          {tab === "tracks" && (
            <section className="view view-tracks" id="view-tracks">
              <header className="view-head">
                <div>
                  <div className="eyebrow">LIBRARY</div>
                  <h1>All tracks</h1>
                  <p id="track-count-label">
                    {sorted.length === tracks.length
                      ? plural(sorted.length, "track") + " in your library"
                      : sorted.length.toLocaleString() +
                        " of " +
                        tracks.length.toLocaleString() +
                        " tracks match"}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn danger"
                  id="clear-tracks"
                  title="Remove every indexed path; files stay on disk"
                  disabled={local.tracks.length === 0}
                  onClick={() => void clearLibrary()}
                >
                  Clear all
                </button>
              </header>

              <div className="library-head">
                <label className="search">
                  <span aria-hidden="true">⌕</span>
                  <input
                    id="library-search"
                    type="search"
                    placeholder="Search title, artist, album, genre…"
                    value={query}
                    onChange={(event) => changeQuery(event.target.value)}
                  />
                </label>
                <div className="library-tools">
                  <label className="mini-select">
                    Sort
                    <select
                      id="sort-by"
                      aria-label="Sort tracks by"
                      value={sortValue}
                      onChange={(event) => changeSort(event.target.value)}
                    >
                      {SORTS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {filter && (
                <div className="filter-row" id="filter-row">
                  <span className="filter-label">Showing</span>
                  <button
                    type="button"
                    className="filter-chip"
                    title="Clear filter"
                    onClick={() => setFilter(null)}
                  >
                    {filter.kind === "album" ? "Album" : filter.kind === "artist" ? "Artist" : "Genre"}:{" "}
                    {filter.value} <span aria-hidden="true">×</span>
                  </button>
                </div>
              )}

              <div className="track-table" id="track-table">
                <div className="track-header" aria-hidden="true">
                  <span />
                  <span>Track</span>
                  <span>Album</span>
                  <span>Genre</span>
                  <span>Year</span>
                  <span>Length</span>
                  <span />
                  <span />
                </div>
                <div id="track-rows">
                  {visible.map((track) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      current={track.id === currentId}
                      onPlay={() => play(sorted, sorted.indexOf(track))}
                      onRemove={track.demo ? undefined : () => void removeTrack(track)}
                    />
                  ))}
                  {visible.length === 0 && (
                    <div className="empty-row">No tracks match this search.</div>
                  )}
                </div>
                {sorted.length > visible.length && (
                  <div className="track-more" id="track-more">
                    <span id="track-more-label">
                      Showing {visible.length.toLocaleString()} of {sorted.length.toLocaleString()} tracks
                    </span>
                    <button type="button" className="btn" id="load-more" onClick={() => setLimit((n) => n + PAGE)}>
                      Load more
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}

          {(tab === "albums" || tab === "artists" || tab === "genres") && (
            <CollectionView
              kind={tab}
              groups={
                tab === "albums" ? groups.album : tab === "artists" ? groups.artist : groups.genre
              }
              onOpen={(value) => showTracks({ kind: tab === "albums" ? "album" : tab === "artists" ? "artist" : "genre", value })}
              onPlay={(group) => play(group.tracks, 0)}
            />
          )}

          {tab === "folders" && (
            <section className="view view-collection" id="view-folders">
              <header className="view-head">
                <div>
                  <div className="eyebrow">COLLECTION</div>
                  <h1>Folders</h1>
                  <p id="folders-count">
                    {plural(groups.folder.length, "folder")} · {plural(tracks.length, "track")}
                  </p>
                </div>
              </header>
              <div className="folder-list" id="folders-list">
                {groups.folder.map((group) => {
                  const first = group.tracks[0];
                  const label = first?.demo ? "Bundled demo library" : folderName(group.key);
                  const path = first?.demo ? "No files on disk · demo rows" : group.key;
                  return (
                    <article className="folder-card panel" key={group.key}>
                      <span className="folder-icon" aria-hidden="true">
                        ⌁
                      </span>
                      <div className="folder-main">
                        <div className="folder-name">{label || "Music folder"}</div>
                        <div className="folder-path">{path}</div>
                      </div>
                      <span className="folder-count">{plural(group.tracks.length, "track")}</span>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Play ${label || "folder"}`}
                        title={`Play ${label || "folder"}`}
                        onClick={() => play(group.tracks, 0)}
                      >
                        <PlayIcon />
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {tab === "queue" && (
            <section className="view view-queue" id="view-queue">
              <header className="view-head">
                <div>
                  <div className="eyebrow">UP NEXT</div>
                  <h1>Queue</h1>
                  <p id="queue-count">
                    {queue.length > 0
                      ? plural(queue.length, "track") + " in the play queue · drag to reorder"
                      : "The queue is empty. Play a track to start."}
                  </p>
                </div>
              </header>
              {queue.length > 0 ? (
                <div className="queue-list panel" id="queue-list">
                  {queue.map((track, index) => (
                    <div
                      key={`${track.id}-${index}`}
                      className={cn(
                        "queue-row",
                        index === queueIndex && "is-current",
                        dragIndex === index && "is-dragging",
                        dropIndex === index && dragIndex !== null && dragIndex !== index && "is-drop-target"
                      )}
                      role="button"
                      tabIndex={0}
                      draggable
                      onDragStart={(event) => {
                        dragFrom.current = index;
                        setDragIndex(index);
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", String(index));
                      }}
                      onDragOver={(event) => {
                        if (dragFrom.current === null) return;
                        // WebKit only marks the row as a drop target when the
                        // dragover is cancelled before the first paint.
                        event.preventDefault();
                        event.stopPropagation();
                        event.dataTransfer.dropEffect = "move";
                        if (dropIndex !== index) setDropIndex(index);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const from = dragFrom.current;
                        dragFrom.current = null;
                        if (from !== null) myMusicPlayer.moveInQueue(from, index);
                        setDragIndex(null);
                        setDropIndex(null);
                      }}
                      onDragEnd={() => {
                        dragFrom.current = null;
                        setDragIndex(null);
                        setDropIndex(null);
                      }}
                      onClick={() => play(queue, index)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          play(queue, index);
                        }
                      }}
                    >
                      <span className="queue-grip" aria-hidden="true">
                        <GripIcon />
                      </span>
                      <span className="queue-index">{String(index + 1).padStart(2, "0")}</span>
                      <img
                        className="queue-cover"
                        src={artOf(track)}
                        alt=""
                        loading="lazy"
                        draggable={false}
                      />
                      <div className="queue-main">
                        <div className="queue-name">{track.title}</div>
                        <div className="queue-artist">
                          {track.artist} · {track.album}
                        </div>
                      </div>
                      <span className="queue-play" aria-hidden="true">
                        {index === queueIndex && playing ? <PauseIcon /> : <PlayIcon />}
                      </span>
                      <button
                        type="button"
                        className="queue-remove"
                        aria-label={`Remove ${track.title} from the queue`}
                        title="Remove from queue"
                        onClick={(event) => {
                          event.stopPropagation();
                          myMusicPlayer.removeFromQueue(index);
                        }}
                        onKeyDown={(event) => event.stopPropagation()}
                      >
                        <CloseIcon />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-row">Queue is empty. Play a track from the library.</div>
              )}
            </section>
          )}

          {tab === "now" && (
            <section className="view view-now" id="view-now">
              <header className="view-head">
                <div>
                  <div className="eyebrow">PLAYER</div>
                  <h1>Now playing</h1>
                  <p>Artwork, tags and the local transport.</p>
                </div>
              </header>
              <div className="now-grid">
                <article className="now-card panel">
                  <div className="cover-frame">
                    <img id="now-art" src={current ? artOf(current) : EMPTY_COVER} alt="" />
                    <span className="cover-corner" aria-hidden="true" />
                  </div>
                  <div className="now-meta">
                    <div className="eyebrow" id="now-source">
                      {current ? (current.demo ? "DEMO SIGNAL" : "LOCAL FILE") : "NO TRACK"}
                    </div>
                    <h2 id="now-title">{current ? current.title : "Nothing loaded"}</h2>
                    <div className="now-artist" id="now-artist">
                      {current ? `${current.artist} · ${current.album}` : "Choose a track from the library"}
                    </div>
                    <dl className="meta-grid">
                      <div>
                        <dt>Album</dt>
                        <dd id="now-album">{current?.album ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>Genre</dt>
                        <dd id="now-genre">{current?.genre ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>Year</dt>
                        <dd id="now-year">{current?.year ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>Format</dt>
                        <dd id="now-format">{current ? formatOf(current) : "—"}</dd>
                      </div>
                    </dl>
                  </div>
                </article>
                <VisualizerStage track={current} active={!hidden} />
              </div>
            </section>
          )}

          <PlayerDock
            onOpenSettings={() => setDrawer(true)}
            onOpenNow={() => go("now")}
          />
        </main>
      </div>

      <div
        className="drawer"
        id="settings-drawer"
        role="dialog"
        aria-label="Player settings"
        hidden={!drawer}
      >
        <header className="drawer-head">
          <div>
            <div className="eyebrow">PLAYER SETTINGS</div>
            <h2>Player controls</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close settings"
            onClick={() => setDrawer(false)}
          >
            ×
          </button>
        </header>

        <section className="drawer-section">
          <div className="section-line">
            <h3>Equalizer</h3>
            <label className="switch">
              <input
                type="checkbox"
                id="eq-enabled"
                checked={eq.enabled}
                onChange={(event) => setEqEnabled(event.target.checked)}
              />{" "}
              Enabled
            </label>
          </div>
          <label className="field">
            Preset
            <select
              id="eq-preset"
              value={eq.preset}
              onChange={(event) => setEqPreset(event.target.value)}
            >
              {Object.keys(EQ_PRESETS).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              {eq.preset === "Custom" && <option value="Custom">Custom</option>}
            </select>
          </label>
          <div className="eq-sliders">
            {EQ_BANDS.map((frequency, index) => (
              <label className="eq-band" key={frequency}>
                <span>{frequency >= 1000 ? `${frequency / 1000}k` : frequency}</span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={eq.gains[index] ?? 0}
                  aria-label={`${frequency} Hz gain`}
                  onChange={(event) => setEqBand(index, Number(event.target.value))}
                />
                <output>{(eq.gains[index] ?? 0) > 0 ? "+" : ""}{eq.gains[index] ?? 0} dB</output>
              </label>
            ))}
          </div>
          <p className="drawer-note">
            Streaming formats (FLAC, WMA) play outside the Web Audio graph, so band changes may not
            be audible there.
          </p>
        </section>

        <section className="drawer-section">
          <h3>Library</h3>
          <p className="drawer-note">
            {local.tracks.length > 0
              ? `${plural(local.tracks.length, "track")} indexed in local_song.`
              : "No files indexed yet: the bundled demo rows stand in."}{" "}
            Scanned folders are indexed once; picked files stay where they are, so the app never
            keeps a second copy. Clearing the library removes index rows, not files on disk.
          </p>
          <div className="shortcuts">
            <button type="button" className="btn" onClick={() => void openFolder()}>
              Import folder…
            </button>
            <button type="button" className="btn" onClick={() => void openFiles()}>
              Add files…
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => void clearLibrary()}
              disabled={local.tracks.length === 0}
            >
              Clear library
            </button>
          </div>
        </section>

        <section className="drawer-section">
          <h3>Transport</h3>
          <div className="shortcuts">
            <span>Play / pause: dock button</span>
            <span>Previous / next: dock buttons</span>
            <span>Shuffle and repeat: dock buttons</span>
            <span>Seek: the scrubber in the dock</span>
          </div>
        </section>

        <section className="drawer-section">
          <h3>Floating player</h3>
          <p className="drawer-note">
            Leaving My Music keeps a small player on screen. Drag its grip to move it, press the
            square to return to My Music, or close it with the ×.
          </p>
          <div className="drawer-toggles">
            <label className="switch">
              <input
                type="checkbox"
                id="mini-stop-on-close"
                checked={mini.stopOnClose}
                onChange={(event) => setMiniStopOnClose(event.target.checked)}
              />{" "}
              Closing it stops playback
            </label>
            <label className="switch">
              <input
                type="checkbox"
                id="mini-visualizer"
                checked={mini.visualizer}
                onChange={(event) => setMiniVisualizer(event.target.checked)}
              />{" "}
              Show the visualizer
            </label>
          </div>
        </section>
      </div>

      {toast && (
        <div className="toast is-visible" id="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </section>
  );
}

function TrackRow({
  track,
  current,
  onPlay,
  onRemove,
}: {
  track: Track;
  current: boolean;
  onPlay: () => void;
  onRemove?: () => void;
}) {
  return (
    <div
      className={cn("track-row", current && "is-current")}
      data-track-id={track.id}
      role="button"
      tabIndex={0}
      onClick={onPlay}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onPlay();
        }
      }}
    >
      <img src={artOf(track)} alt="" loading="lazy" />
      <div>
        <div className="track-name">{track.title}</div>
        <div className="track-artist">
          {track.artist} ·{" "}
          <span
            className={cn("track-tag", track.demo ? "demo" : "file")}
            title={track.demo ? "No audio file behind this row yet" : track.path}
          >
            {track.demo ? "demo" : "file"}
          </span>
        </div>
      </div>
      <div className="track-album">{track.album}</div>
      <div className="track-meta track-genre">{track.genre}</div>
      <div className="track-meta track-year">{track.year}</div>
      <div className="track-meta track-added">{formatDuration(track.duration)}</div>
      <span className="icon-btn row-play" aria-hidden="true">
        <PlayIcon />
      </span>
      {onRemove ? (
        <button
          type="button"
          className="icon-btn"
          aria-label={`Remove ${track.title} from the library`}
          title="Remove from library (file stays on disk)"
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
        >
          ×
        </button>
      ) : (
        <span className="row-menu" aria-hidden="true" />
      )}
    </div>
  );
}

function CollectionView({
  kind,
  groups,
  onOpen,
  onPlay,
}: {
  kind: "albums" | "artists" | "genres";
  groups: TrackGroup[];
  onOpen: (value: string) => void;
  onPlay: (group: TrackGroup) => void;
}) {
  const title = kind === "albums" ? "Albums" : kind === "artists" ? "Artists" : "Genres";
  const noun = kind === "albums" ? "album" : kind === "artists" ? "artist" : "genre";
  const id = kind === "albums" ? "view-albums" : kind === "artists" ? "view-artists" : "view-genres";

  return (
    <section className="view view-collection" id={id}>
      <header className="view-head">
        <div>
          <div className="eyebrow">COLLECTION</div>
          <h1>{title}</h1>
          <p>
            {plural(groups.length, noun)} ·{" "}
            {plural(
              groups.reduce((total, group) => total + group.tracks.length, 0),
              "track"
            )}
          </p>
        </div>
      </header>
      <div className="collection-grid">
        {groups.map((group) => {
          const albums = new Set(group.tracks.map((track) => track.album)).size;
          const meta =
            kind === "albums"
              ? `${group.tracks[0]?.artist ?? "Unknown artist"} · ${plural(group.tracks.length, "track")}`
              : kind === "artists"
                ? `${plural(group.tracks.length, "track")} · ${plural(albums, "album")}`
                : plural(group.tracks.length, "track");
          return (
            <article
              className="group-card panel"
              key={group.key}
              role="button"
              tabIndex={0}
              title={`Open ${group.key}`}
              onClick={() => onOpen(group.key)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpen(group.key);
                }
              }}
            >
              <div className="group-cover">
                <img src={artOf(group.tracks[0])} alt="" loading="lazy" />
                <button
                  type="button"
                  className="group-play"
                  aria-label={`Play ${group.key}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onPlay(group);
                  }}
                >
                  <PlayIcon />
                </button>
              </div>
              <div className="group-name">{group.key}</div>
              <div className="group-meta">{meta}</div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

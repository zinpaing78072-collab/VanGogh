import { useEffect, useState } from "react";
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
import { PlayerDock } from "./PlayerDock";
import { myMusicPlayer, usePlayerValue } from "./transport";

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
  { id: "now", label: "Now playing" },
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

const ALBUM_GROUPS = groupTracks(DEMO_TRACKS, (track) => track.album);
const ARTIST_GROUPS = groupTracks(DEMO_TRACKS, (track) => track.artist);
const GENRE_GROUPS = groupTracks(DEMO_TRACKS, (track) => track.genre);
const TOP_COLLECTIONS = ALBUM_GROUPS.slice(0, 3);
const RECENT = [...DEMO_TRACKS].slice(-8).reverse();
const TRACK_BY_ID = new Map(DEMO_TRACKS.map((track) => [track.id, track]));
const LIBRARY_STATS =
  plural(DEMO_TRACKS.length, "track") +
  " · " +
  plural(ALBUM_GROUPS.length, "album") +
  " · " +
  plural(ARTIST_GROUPS.length, "artist") +
  " · 1 folder";
const FOLDER_PATH = "Bundled demo library · no files on disk";

/**
 * My Music — the demo library, its dashboard and its dock.
 *
 * v1 is deliberately IPC-free: the rows are `demoTracks.ts`, playback is the
 * timer in `transport.ts`, and nothing here claims a file can be imported.
 * Every screen renders inside this one section, so the page never spills into
 * the shell: no custom sidebar, no app-wide stylesheet, and hiding the section
 * leaves the rest of VanGogh exactly as it was.
 */
export function MyMusicView({ hidden }: { hidden: boolean }) {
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
  const current = currentId ? TRACK_BY_ID.get(currentId) ?? null : null;

  const sort = SORTS.find((option) => option.value === sortValue) ?? (SORTS[0] as SortOption);

  let matched = filterTracks(DEMO_TRACKS, query);
  if (filter) {
    matched = matched.filter((track) => {
      if (filter.kind === "album") return track.album === filter.value;
      if (filter.kind === "artist") return track.artist === filter.value;
      return track.genre === filter.value;
    });
  }
  const sorted = sortTracks(matched, sort.key, sort.direction);
  const visible = sorted.slice(0, limit);

  // The dock lives only in this view, so hiding it must not leave a hidden
  // timer running. The transport itself is global so a later audio slice can
  // keep playing across views.
  useEffect(() => {
    if (hidden) myMusicPlayer.pause();
  }, [hidden]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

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
    play(shuffleTracks(DEMO_TRACKS), 0);
    setToast("Shuffled " + plural(DEMO_TRACKS.length, "track"));
  };

  const notify = (message: string) => {
    setToast(message);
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
                    className="add-dropzone"
                    tabIndex={0}
                    role="button"
                    aria-label="Import music"
                    onClick={() => notify("File import arrives with the music index.")}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        notify("File import arrives with the music index.");
                      }
                    }}
                  >
                    <span className="dropzone-icon" aria-hidden="true">
                      ⇣
                    </span>
                    <strong>Drop audio files or folders here</strong>
                    <span>Import arrives with the music index. The demo library is local.</span>
                  </div>
                  <button
                    type="button"
                    className="btn primary popover-wide"
                    onClick={() => notify("File import arrives with the music index.")}
                  >
                    Open folder…
                  </button>
                  <p className="popover-note">
                    The demo library ships with the app. Real scanning, tags and cover art arrive
                    with the music index slice.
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
                        <strong>Demo library ready</strong>
                        <span>{LIBRARY_STATS}</span>
                      </div>
                      <span className="noti-time">now</span>
                    </div>
                    <div className="noti-item">
                      <span className="noti-dot" aria-hidden="true" />
                      <div className="noti-main">
                        <strong>Import arrives next</strong>
                        <span>Folder scanning and tags are the next music slice.</span>
                      </div>
                      <span className="noti-time">soon</span>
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
                <span className="avatar">AS</span>
                <span className="avatar-name">Guest listener</span>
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
                    <span className="avatar avatar-lg">AS</span>
                    <div>
                      <strong>Guest listener</strong>
                      <span>Local demo library · no account</span>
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
                      notify("Import and export arrive with the music index.");
                    }}
                  >
                    <span aria-hidden="true">⇩</span> Export library JSON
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
                    {LIBRARY_STATS}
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
                {TOP_COLLECTIONS.map((group) => (
                  <article className="collection-card panel" key={group.key}>
                    <button
                      type="button"
                      className="collection-open"
                      aria-label={`Open ${group.key}`}
                      onClick={() => showTracks({ kind: "album", value: group.key })}
                    >
                      <img className="collection-cover" src={coverSrc(group.key)} alt="" />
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
                              ▶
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
                    {RECENT.map((track, index) => (
                      <div
                        key={track.id}
                        className="recent-row"
                        role="button"
                        tabIndex={0}
                        onClick={() => play(RECENT, index)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            play(RECENT, index);
                          }
                        }}
                      >
                        <span className="recent-index">{String(index + 1).padStart(2, "0")}</span>
                        <img className="recent-cover" src={coverSrc(track.album)} alt="" />
                        <div className="recent-main">
                          <div className="recent-name">{track.title}</div>
                          <div className="recent-artist">
                            {track.artist} · {track.album}
                          </div>
                        </div>
                        <span className="recent-play" aria-hidden="true">
                          ▶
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
                      src={current ? coverSrc(current.album) : EMPTY_COVER}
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
                        onClick={() => (current ? myMusicPlayer.toggle() : play(DEMO_TRACKS, 0))}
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
                    {sorted.length === DEMO_TRACKS.length
                      ? plural(sorted.length, "track") + " in your library"
                      : sorted.length.toLocaleString() +
                        " of " +
                        DEMO_TRACKS.length.toLocaleString() +
                        " tracks match"}
                  </p>
                </div>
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
                tab === "albums" ? ALBUM_GROUPS : tab === "artists" ? ARTIST_GROUPS : GENRE_GROUPS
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
                  <p id="folders-count">1 folder · {plural(DEMO_TRACKS.length, "track")}</p>
                </div>
              </header>
              <div className="folder-list" id="folders-list">
                <article className="folder-card panel">
                  <span className="folder-icon" aria-hidden="true">
                    ⌁
                  </span>
                  <div className="folder-main">
                    <div className="folder-name">Demo library</div>
                    <div className="folder-path">{FOLDER_PATH}</div>
                  </div>
                  <span className="folder-count">{plural(DEMO_TRACKS.length, "track")}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Play the demo library"
                    title="Play the demo library"
                    onClick={() => play(DEMO_TRACKS, 0)}
                  >
                    ▶
                  </button>
                </article>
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
                      ? plural(queue.length, "track") + " in the play queue"
                      : "The queue is empty. Play a track to start."}
                  </p>
                </div>
              </header>
              {queue.length > 0 ? (
                <div className="queue-list panel" id="queue-list">
                  {queue.map((track, index) => (
                    <div
                      key={`${track.id}-${index}`}
                      className={cn("queue-row", index === queueIndex && "is-current")}
                      role="button"
                      tabIndex={0}
                      onClick={() => play(queue, index)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          play(queue, index);
                        }
                      }}
                    >
                      <span className="queue-index">{String(index + 1).padStart(2, "0")}</span>
                      <img className="queue-cover" src={coverSrc(track.album)} alt="" loading="lazy" />
                      <div className="queue-main">
                        <div className="queue-name">{track.title}</div>
                        <div className="queue-artist">
                          {track.artist} · {track.album}
                        </div>
                      </div>
                      <span className="queue-play" aria-hidden="true">
                        {index === queueIndex && playing ? "❚❚" : "▶"}
                      </span>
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
                  <p>Artwork, metadata and the demo transport.</p>
                </div>
              </header>
              <div className="now-grid">
                <article className="now-card panel">
                  <div className="cover-frame">
                    <img id="now-art" src={current ? coverSrc(current.album) : EMPTY_COVER} alt="" />
                    <span className="cover-corner" aria-hidden="true" />
                  </div>
                  <div className="now-meta">
                    <div className="eyebrow" id="now-source">
                      {current ? "DEMO SIGNAL" : "NO TRACK"}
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
                        <dd id="now-format">{current ? "Demo timer" : "—"}</dd>
                      </div>
                    </dl>
                  </div>
                </article>
                <section className="stage panel" id="stage">
                  <div className="stage-head">
                    <div className="eyebrow">VISUALIZER</div>
                    <span className="viz-status">Needs decoded audio</span>
                  </div>
                  <div className="viz-wrap">
                    <p className="empty-row">
                      The visualizer needs decoded audio.
                      <br />
                      The demo player is a timer, not a decoder.
                    </p>
                  </div>
                </section>
              </div>
            </section>
          )}

          <PlayerDock onOpenSettings={() => setDrawer(true)} />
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
            <h2>Demo controls</h2>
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
              <input type="checkbox" id="eq-enabled" disabled /> Enabled
            </label>
          </div>
          <p className="drawer-note">The equalizer arrives with the audio engine; it is not wired.</p>
          <label className="field">
            Preset
            <select id="eq-preset" disabled>
              <option>Flat</option>
              <option>Bass</option>
              <option>Vocal</option>
              <option>Treble</option>
              <option>LateNight</option>
            </select>
          </label>
        </section>

        <section className="drawer-section">
          <h3>Library</h3>
          <p className="drawer-note">
            The demo library ships with the app: {LIBRARY_STATS}. Import, export and clearing arrive
            with the music index.
          </p>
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
}: {
  track: Track;
  current: boolean;
  onPlay: () => void;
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
      <img src={coverSrc(track.album)} alt="" loading="lazy" />
      <div>
        <div className="track-name">{track.title}</div>
        <div className="track-artist">
          {track.artist} ·{" "}
          <span className="track-tag demo" title="No audio file behind this row yet">
            demo
          </span>
        </div>
      </div>
      <div className="track-album">{track.album}</div>
      <div className="track-meta track-genre">{track.genre}</div>
      <div className="track-meta track-year">{track.year}</div>
      <div className="track-meta track-added">{formatDuration(track.duration)}</div>
      <span className="icon-btn" aria-hidden="true">
        ▶
      </span>
      <span className="row-menu" aria-hidden="true" />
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
            {plural(groups.length, noun)} · {plural(DEMO_TRACKS.length, "track")}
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
                <img src={coverSrc(group.key)} alt="" loading="lazy" />
                <button
                  type="button"
                  className="group-play"
                  aria-label={`Play ${group.key}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onPlay(group);
                  }}
                >
                  ▶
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

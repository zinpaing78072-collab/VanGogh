import { useEffect, useMemo, useState } from "react";
import { cn } from "../../lib/cn";
import {
  albumGroups,
  filterTracks,
  formatRuntime,
  sortTracks,
  totalDuration,
  type SortDirection,
  type Track,
  type TrackSortKey,
} from "../../lib/music";
import { DEMO_TRACKS } from "./demoTracks";
import { myMusicPlayer, usePlayerValue } from "./transport";
import { TrackList } from "./TrackList";
import { MusicDock } from "./MusicDock";

const PAGE = 50;

interface SortOption {
  value: string;
  label: string;
  key: TrackSortKey;
  direction: SortDirection;
}

const DEFAULT_SORT: SortOption = {
  value: "title:asc",
  label: "Title A–Z",
  key: "title",
  direction: "asc",
};

const SORTS: SortOption[] = [
  DEFAULT_SORT,
  { value: "artist:asc", label: "Artist A–Z", key: "artist", direction: "asc" },
  { value: "album:asc", label: "Album A–Z", key: "album", direction: "asc" },
  { value: "duration:desc", label: "Longest first", key: "duration", direction: "desc" },
];

/**
 * My Music — the demo library and its dock.
 *
 * v1 is deliberately IPC-free: the rows are `demoTracks.ts`, the dock is a
 * timer, and nothing here claims a file can be imported. The list paints 50
 * rows at a time like the prototype, so a 3,000-file library will not paint
 * 3,000 rows once the Java index lands.
 */
export function MyMusicView({ hidden }: { hidden: boolean }) {
  const [query, setQuery] = useState("");
  const [album, setAlbum] = useState("");
  const [sortValue, setSortValue] = useState(DEFAULT_SORT.value);
  const [limit, setLimit] = useState(PAGE);

  const activeId = usePlayerValue((player) => player.track?.id ?? "");
  const playing = usePlayerValue((player) => player.playing);

  const sort = SORTS.find((option) => option.value === sortValue) ?? DEFAULT_SORT;
  const albums = useMemo(() => albumGroups(DEMO_TRACKS), []);

  const matched = useMemo(
    () => sortTracks(filterTracks(DEMO_TRACKS, query, album), sort.key, sort.direction),
    [query, album, sort.key, sort.direction]
  );
  const visible = matched.slice(0, limit);

  // The dock lives only in this view, so hiding it must not leave a hidden
  // timer running. A real transport will keep playing across views later.
  useEffect(() => {
    if (hidden) myMusicPlayer.pause();
  }, [hidden]);

  const changeQuery = (value: string) => {
    setQuery(value);
    setLimit(PAGE);
  };

  const changeAlbum = (value: string) => {
    setAlbum(value);
    setLimit(PAGE);
  };

  const changeSort = (value: string) => {
    setSortValue(value);
    setLimit(PAGE);
  };

  const play = (track: Track) => {
    if (track.id === activeId) {
      myMusicPlayer.toggle();
      return;
    }
    const index = matched.findIndex((row) => row.id === track.id);
    if (index >= 0) myMusicPlayer.playQueue(matched, index);
  };

  return (
    <section
      className={cn("mymusic-view", hidden && "hidden")}
      id="myMusicView"
      aria-label="My Music"
    >
      <div className="mymusic-head">
        <div className="mymusic-heading">
          <p className="mymusic-eyebrow">Library</p>
          <h1 className="mymusic-title">My Music</h1>
          <p className="mymusic-note">
            Preview — demo tracks. Importing real files arrives with the music index.
          </p>
        </div>
        <div className="mymusic-stats" aria-label="Demo library size">
          <span>{DEMO_TRACKS.length} tracks</span>
          <span>{albums.length} albums</span>
          <span>{formatRuntime(totalDuration(DEMO_TRACKS))}</span>
        </div>
      </div>

      <div className="mymusic-toolbar">
        <input
          type="search"
          className="mymusic-input"
          id="musicSearch"
          value={query}
          placeholder="Search demo tracks, artists, albums…"
          aria-label="Search demo tracks"
          onChange={(event) => changeQuery(event.target.value)}
        />
        <label className="mymusic-field">
          <span>Album</span>
          <select
            className="mymusic-select"
            id="musicAlbum"
            value={album}
            onChange={(event) => changeAlbum(event.target.value)}
          >
            <option value="">All albums</option>
            {albums.map((group) => (
              <option key={group.album} value={group.album}>
                {group.album} ({group.count})
              </option>
            ))}
          </select>
        </label>
        <label className="mymusic-field">
          <span>Sort</span>
          <select
            className="mymusic-select"
            id="musicSort"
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
        <span className="mymusic-result" aria-live="polite">
          {matched.length} {matched.length === 1 ? "track" : "tracks"}
        </span>
      </div>

      {matched.length === 0 ? (
        <p className="mymusic-empty">No demo tracks match that search.</p>
      ) : (
        <TrackList tracks={visible} activeId={activeId} playing={playing} onPlay={play} />
      )}

      {matched.length > visible.length && (
        <div className="mymusic-more">
          <button
            type="button"
            className="mymusic-more-btn"
            id="musicMore"
            onClick={() => setLimit((current) => current + PAGE)}
          >
            Load more ({matched.length - visible.length} left)
          </button>
        </div>
      )}

      <MusicDock />
    </section>
  );
}

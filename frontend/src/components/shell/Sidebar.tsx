import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import type { DomainKey, ViewKind } from "../../app/types";
import { DOMAINS } from "../../bridge/domains";

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  activeDomain: DomainKey;
  view: ViewKind;
  /** Home is the visible page; a detail page highlights its own form instead. */
  homeActive: boolean;
  onHome: () => void;
  onSelect: (domain: DomainKey) => void;
  onSettings: () => void;
  /** My Lists: the queue, with its own star filter. */
  onLibrary: (favoritesOnly: boolean) => void;
  /** Favorites: the collections screen. */
  onFavorites: () => void;
  /** My Music: the demo library and its dock. */
  onMyMusic: () => void;
  /** My Games: the local install library. */
  onMyGames: () => void;
  /** My Books: the local PDF library. */
  onMyBooks: () => void;
  /** My Movies: the local video library. */
  onMyMovies: () => void;
  /** My Searches: the saved result sets. */
  onSearches: () => void;
  /** Create: the run sheet. */
  onCreate: () => void;
  /** Projects: concepts grouped by project folder. */
  onProjects: () => void;
  /** The Zzz button: park the whole app until Stop hiatus. */
  onHiatus: () => void;
  searchesCount: number;
}

const ICONS: Record<string, ReactNode> = {
  home: (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
    </>
  ),
  music: (
    <>
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </>
  ),
  movie: (
    <>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5" />
    </>
  ),
  book: (
    <>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </>
  ),
  game: (
    <>
      <rect x="2" y="6" width="20" height="12" rx="4" />
      <path d="M6.5 12h4M8.5 10v4" />
      <path d="M16 10.5h.01M18.5 13.5h.01" />
    </>
  ),
  mybooks: (
    <>
      <path d="M12 6.5C10.5 5.2 8.3 4.5 5.5 4.5H3v13h2.5c2.8 0 5 .7 6.5 2 1.5-1.3 3.7-2 6.5-2H21v-13h-2.5c-2.8 0-5 .7-6.5 2z" />
      <path d="M12 6.5v13" />
    </>
  ),
  mymovies: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M10 9.2v5.6l4.6-2.8z" />
    </>
  ),
  lists: (
    <>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
    </>
  ),
  favorites: (
    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l8.8 8.6 8.8-8.6a5.5 5.5 0 0 0 0-7.8z" />
  ),
  headphones: (
    <>
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <rect x="2.5" y="14" width="5" height="7" rx="2" />
      <rect x="16.5" y="14" width="5" height="7" rx="2" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
      <path d="M8 11h6M11 8v6" />
    </>
  ),
  spark: (
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
  ),
  folder: (
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </>
  ),
  // Two z's, not three: a third stroke mushes into a smudge at 18px.
  sleep: (
    <>
      <path d="M4 12h6l-6 8h6" />
      <path d="M14 4h6l-6 8h6" />
    </>
  ),
};

function NavIcon({ name }: { name: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

interface NavItemProps {
  icon: string;
  label: string;
  collapsed: boolean;
  active?: boolean;
  inert?: boolean;
  id?: string;
  dataDomain?: DomainKey;
  dataNav?: string;
  /** A trailing badge, e.g. the saved-search count. */
  count?: number;
  onClick?: () => void;
}

function NavItem({
  icon,
  label,
  collapsed,
  active = false,
  inert = false,
  id,
  dataDomain,
  dataNav,
  count = 0,
  onClick,
}: NavItemProps) {
  return (
    <button
      type="button"
      className={cn("nav-item", active && "active")}
      id={id}
      data-domain={dataDomain}
      data-nav={dataNav}
      aria-disabled={inert ? "true" : undefined}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? `${label}${count > 0 ? ` (${count})` : ""}` : undefined}
      title={collapsed ? label : ""}
      onClick={inert ? undefined : onClick}
    >
      <NavIcon name={icon} />
      <span className="nav-text">{label}</span>
      {count > 0 ? (
        <span className="nav-count" aria-hidden="true">
          {count}
        </span>
      ) : null}
    </button>
  );
}

export function Sidebar({
  collapsed,
  onToggle,
  activeDomain,
  view,
  homeActive,
  onHome,
  onSelect,
  onSettings,
  onLibrary,
  onFavorites,
  onMyMusic,
  onMyGames,
  onMyBooks,
  onMyMovies,
  onSearches,
  onCreate,
  onProjects,
  onHiatus,
  searchesCount,
}: SidebarProps) {
  const onSettingsView = view === "settings";
  const onProfileView = view === "profile";
  const onListsView = view === "lists";
  const onFavoritesView = view === "favorites" || view === "collection";
  const onMyMusicView = view === "mymusic";
  const onMyGamesView = view === "mygames";
  const onMyBooksView = view === "mybooks";
  const onMyMoviesView = view === "mymovies";
  const onSearchesView = view === "searches" || view === "searchset";
  const onCreateView = view === "create";
  const onProjectsView =
    view === "projects" || view === "project" || view === "artifact";
  const action = collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <aside
      className={cn("sidebar", collapsed && "collapsed")}
      id="sidebar"
      aria-label="Sidebar"
    >
      <div className="sidebar-head">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            ✶
          </span>
          <span className="brand-text">Van Gogh</span>
        </div>
        <button
          type="button"
          id="sidebarToggle"
          className="icon-btn sidebar-toggle"
          aria-controls="sidebar"
          aria-expanded={!collapsed}
          aria-label={action}
          title={action}
          onClick={onToggle}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
            {collapsed ? <path d="m13 9 3 3-3 3" /> : null}
          </svg>
        </button>
      </div>

      <nav className="sidebar-nav" id="sidebarNav" aria-label="Main navigation">
        <p className="nav-label">Menu</p>

        <NavItem
          icon="home"
          label="Home"
          collapsed={collapsed}
          active={homeActive}
          dataNav="home"
          onClick={onHome}
        />

        {(["movie", "music", "book", "game"] as DomainKey[]).map((key) => (
          <NavItem
            key={key}
            icon={key}
            label={DOMAINS[key].label}
            collapsed={collapsed}
            active={
              !homeActive &&
              !onSettingsView &&
              !onProfileView &&
              !onListsView &&
              !onFavoritesView &&
              !onMyMusicView &&
              !onMyGamesView &&
              !onMyBooksView &&
              !onMyMoviesView &&
              !onSearchesView &&
              !onCreateView &&
              !onProjectsView &&
              key === activeDomain
            }
            dataDomain={key}
            onClick={() => onSelect(key)}
          />
        ))}

        <NavItem
          icon="spark"
          label="Create"
          collapsed={collapsed}
          active={onCreateView}
          dataNav="create"
          onClick={onCreate}
        />

        <p className="nav-label nav-label-spaced">Library</p>

        <NavItem
          icon="folder"
          label="Projects"
          collapsed={collapsed}
          active={onProjectsView}
          dataNav="projects"
          onClick={onProjects}
        />

        <NavItem
          icon="lists"
          label="My Saved"
          collapsed={collapsed}
          active={onListsView}
          dataNav="lists"
          onClick={() => onLibrary(false)}
        />
        <NavItem
          icon="headphones"
          label="My Music"
          collapsed={collapsed}
          active={onMyMusicView}
          dataNav="mymusic"
          onClick={onMyMusic}
        />
        <NavItem
          icon="game"
          label="My Games"
          collapsed={collapsed}
          active={onMyGamesView}
          dataNav="mygames"
          onClick={onMyGames}
        />
        <NavItem
          icon="mybooks"
          label="My Books"
          collapsed={collapsed}
          active={onMyBooksView}
          dataNav="mybooks"
          onClick={onMyBooks}
        />
        <NavItem
          icon="mymovies"
          label="My Movies"
          collapsed={collapsed}
          active={onMyMoviesView}
          dataNav="mymovies"
          onClick={onMyMovies}
        />
        <NavItem
          icon="favorites"
          label="My Collections"
          collapsed={collapsed}
          active={onFavoritesView}
          dataNav="favorites"
          onClick={onFavorites}
        />
        <NavItem
          icon="search"
          label="My Searches"
          collapsed={collapsed}
          active={onSearchesView}
          dataNav="searches"
          count={searchesCount}
          onClick={onSearches}
        />
      </nav>

      <div className="sidebar-foot">
        <NavItem
          icon="settings"
          label="Settings"
          collapsed={collapsed}
          active={onSettingsView}
          id="settingsNav"
          dataNav="settings"
          onClick={onSettings}
        />
        <button
          type="button"
          className="icon-btn sidebar-sleep"
          id="hiatusNav"
          data-nav="hiatus"
          aria-label="Enter hiatus"
          title="Enter hiatus"
          onClick={onHiatus}
        >
          <NavIcon name="sleep" />
        </button>
      </div>
    </aside>
  );
}

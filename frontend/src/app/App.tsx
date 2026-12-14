import { useEffect } from "react";
import {
  backToBrowse,
  closeCollection,
  closeFavorites,
  closeLibrary,
  closeMyMusic,
  closeSearches,
  closeSettings,
  escapeMyGames,
  escapeProfile,
  openCreate,
  openFavorites,
  openLibrary,
  openMyGames,
  openMyMusic,
  openProjects,
  openSearches,
  openSettings,
  guardCreateExit,
} from "./actions";
import { navDomain, navHome } from "./navigation";
import { useStore } from "./store";
import { useArtwork } from "../hooks/useArtwork";
import { useContent } from "../hooks/useContent";
import { useDetail } from "../hooks/useDetail";
import { useHome } from "../hooks/useHome";
import { useLibrary } from "../hooks/useLibrary";
import { useSavedSearches } from "../hooks/useSavedSearches";
import { useCreate } from "../hooks/useCreate";
import { useEscape } from "../hooks/useEscape";
import { useNarrowSidebar } from "../hooks/useNarrowSidebar";
import { Sidebar } from "../components/shell/Sidebar";
import { Header } from "../components/shell/Header";
import { BrowseView } from "../components/browse/BrowseView";
import { HomeView } from "../components/home/HomeView";
import { SettingsView } from "../components/settings/SettingsView";
import { ProfileView } from "../components/profile/ProfileView";
import { MyListsView } from "../components/library/MyListsView";
import { FavoritesView } from "../components/library/FavoritesView";
import { CollectionView } from "../components/library/CollectionView";
import { MySearchesView } from "../components/searches/MySearchesView";
import { SavedSearchView } from "../components/searches/SavedSearchView";
import { FloatingPlayer } from "../components/mymusic/FloatingPlayer";
import { MyMusicView } from "../components/mymusic/MyMusicView";
import { MyGamesView } from "../components/mygames/MyGamesView";
import { CreateView } from "../components/create/CreateView";
import { ProjectsView } from "../components/create/ProjectsView";
import { ProjectView } from "../components/create/ProjectView";
import { ArtifactView } from "../components/create/ArtifactView";
import { ConceptFolderDialog } from "../components/create/ConceptFolderDialog";
import { CreateDiscardDialog } from "../components/create/CreateDiscardDialog";
import { MovieDetailView } from "../components/detail/movie/MovieDetailView";
import { SongDetailView } from "../components/detail/song/SongDetailView";
import { BookDetailView } from "../components/detail/book/BookDetailView";
import { GameDetailView } from "../components/detail/game/GameDetailView";
import { cn } from "../lib/cn";

export function App() {
  const view = useStore((state) => state.view);
  const domain = useStore((state) => state.activeDomain);
  const detailReturn = useStore((state) => state.detailReturn);
  const searchesCount = useStore((state) => state.searches.entries.length);
  const { collapsed, toggle } = useNarrowSidebar();

  useArtwork();
  useContent(domain);
  useDetail(domain);
  useHome();
  // One library read per page load: a detail page's save buttons need to know
  // whether their record is already saved.
  useLibrary();
  // One saved-search read per page load: the list and the sidebar count.
  useSavedSearches();
  // Create's project list and its generation drains.
  useCreate();

  useEscape(closeSettings, view === "settings");
  // Profile's Escape is two-stage: close the editor, then the page.
  useEscape(escapeProfile, view === "profile");
  useEscape(closeLibrary, view === "lists");
  useEscape(closeFavorites, view === "favorites");
  useEscape(closeCollection, view === "collection");
  useEscape(closeMyMusic, view === "mymusic");
  useEscape(escapeMyGames, view === "mygames");
  // My Searches' list is one level; the set page stages its own Escape so the
  // confirm dialog gets the key first.
  useEscape(closeSearches, view === "searches");

  // Escape leaves a detail. The game lightbox is an overlay on top of it, so it
  // gets the key first (it marks itself open with data-lightbox-open).
  useEffect(() => {
    if (view !== "detail") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector('[data-lightbox-open="true"]')) return;
      backToBrowse(domain);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [view, domain]);

  return (
    <>
      <div className="backdrop" aria-hidden="true">
        <div className="sky" />
      </div>
      <div className="veil" aria-hidden="true" />

      <div className="app-shell">
        <Sidebar
          collapsed={collapsed}
          onToggle={toggle}
          activeDomain={domain}
          view={view}
          homeActive={view === "home" || (view === "detail" && detailReturn === "home")}
          onHome={() => guardCreateExit(navHome)}
          onSelect={(key) => guardCreateExit(() => navDomain(key))}
          onSettings={() => guardCreateExit(openSettings)}
          onLibrary={(favoritesOnly) => guardCreateExit(() => openLibrary(favoritesOnly))}
          onFavorites={() => guardCreateExit(openFavorites)}
          onMyMusic={() => guardCreateExit(openMyMusic)}
          onMyGames={() => guardCreateExit(openMyGames)}
          onSearches={() => guardCreateExit(openSearches)}
          onCreate={openCreate}
          onProjects={openProjects}
          searchesCount={searchesCount}
        />

        <div className="main-column">
          {/* My Music and My Games own the full column; My Searches is a
              library destination too: the search box steps aside there.
              Every other view keeps the app header. */}
          {view !== "mymusic" &&
            view !== "mygames" &&
            view !== "searches" &&
            view !== "searchset" &&
            view !== "create" &&
            view !== "projects" &&
            view !== "project" &&
            view !== "artifact" && <Header domain={domain} />}

          <HomeView hidden={view !== "home"} />

          <BrowseView hidden={view !== "browse"} />

          <MyListsView hidden={view !== "lists"} />

          <FavoritesView hidden={view !== "favorites"} />

          <CollectionView hidden={view !== "collection"} />

          <MyMusicView hidden={view !== "mymusic"} collapsed={collapsed} />

          <MyGamesView hidden={view !== "mygames"} />

          <MySearchesView hidden={view !== "searches"} />

          <SavedSearchView hidden={view !== "searchset"} />

          <CreateView hidden={view !== "create"} />

          <ProjectsView hidden={view !== "projects"} />

          <ProjectView hidden={view !== "project"} />

          <ArtifactView hidden={view !== "artifact"} />

          <SettingsView hidden={view !== "settings"} />

          <ProfileView hidden={view !== "profile"} />

          <section
            className={cn(
              "movie-view",
              !(view === "detail" && domain === "movie") && "hidden"
            )}
            id="movieView"
            aria-live="polite"
          >
            <MovieDetailView />
          </section>

          <section
            className={cn("book-view", !(view === "detail" && domain === "book") && "hidden")}
            id="bookView"
            aria-live="polite"
          >
            <BookDetailView />
          </section>

          <section
            className={cn("song-view", !(view === "detail" && domain === "music") && "hidden")}
            id="songView"
            aria-live="polite"
          >
            <SongDetailView />
          </section>

          <section
            className={cn("game-view", !(view === "detail" && domain === "game") && "hidden")}
            id="gameView"
            aria-live="polite"
          >
            <GameDetailView />
          </section>
        </div>
      </div>

      <FloatingPlayer />
      <CreateDiscardDialog />
      <ConceptFolderDialog />
    </>
  );
}

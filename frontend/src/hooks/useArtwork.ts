import { useEffect } from "react";
import { on } from "../bridge/bridge";
import { DOMAINS, DOMAIN_KEYS } from "../bridge/domains";
import { setBrowseArtwork, setHomeArt } from "../app/actions";
import { recordDetailArt } from "./useDetail";
import { recordLibraryArt } from "./useLibrary";
import { recordMyMoviePoster } from "./useMyMovies";
import { captureSavedSearchArt } from "./useSavedSearches";

/**
 * Four page-lifetime artwork subscriptions (Krema has no unsubscribe). A late
 * event for a form the user already left is dropped by setBrowseArtwork, the
 * same guard the vanilla page applied with `state.domain`.
 *
 * The subscription is passive: the drains are polled by useContent, and these
 * handlers only record the data URIs they deliver.
 */
export function useArtwork(): void {
  useEffect(() => {
    DOMAIN_KEYS.forEach((key) => {
      on(DOMAINS[key].event, (payload) => {
        setBrowseArtwork(key, String(payload.id), payload.dataUri);
        // The same poster event feeds a Home row when that item is on Home:
        // setHomeArt drops keys the current rows do not contain.
        setHomeArt(`${key}:${payload.id}`, payload.dataUri);
        // An Update re-run captures the posters its own generations stream.
        captureSavedSearchArt(key, String(payload.id), payload.dataUri);
      });

      const detailEvent = DOMAINS[key].detailArtEvent;
      if (detailEvent) {
        on(detailEvent, (payload) => {
          recordDetailArt(key, payload.slot, payload.dataUri);
        });
      }
    });

    // My Lists streams its own artwork, keyed by `form:sourceId`.
    on("libraryArt", (payload) => {
      recordLibraryArt(String(payload.id), payload.dataUri);
    });

    // Home's cached set streams through its own queue.
    on("homeArt", (payload) => {
      setHomeArt(String(payload.id), payload.dataUri);
    });

    // My Movies resolves each row's title on TMDB and caches the poster.
    on("localMoviePoster", (payload) => {
      recordMyMoviePoster(String(payload.id), payload.dataUri);
    });
  }, []);
}

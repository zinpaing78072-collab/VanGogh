import { useCallback, useEffect, useState, type RefObject } from "react";
import {
  sampleImageBanner,
  sampleVideoBanner,
  VIDEO_SAMPLE_INTERVAL_MS,
  type BannerTint,
} from "./bannerAmbient";

export interface BannerAmbient {
  tint: BannerTint;
  /** The sample being replaced, kept under the new one for the cross-fade. */
  previous: BannerTint | null;
}

/** A sample is tied to the banner it was taken from. */
interface AmbientState extends BannerAmbient {
  banner: string;
}

interface BannerAmbientOptions {
  banner: string | null;
  isVideo: boolean;
  /** The profile view is on screen; sampling pauses while it is hidden. */
  active: boolean;
  reducedMotion: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
}

const VIDEO_FRAME_EVENTS = ["loadeddata", "seeked", "playing"] as const;

function sameTint(a: BannerTint, b: BannerTint): boolean {
  return a.wash === b.wash && a.tint === b.tint && a.deep === b.deep;
}

/**
 * The banner's ambient tone. A still image is sampled once per source; a clip
 * is sampled on its first ready frame and then about once a second while it
 * plays, so the page follows the clip from scene to scene. Samples are only
 * published from async callbacks (loader, media event, timer), never in an
 * effect body; a sample from an older banner is ignored at render time.
 */
export function useBannerAmbient({
  banner,
  isVideo,
  active,
  reducedMotion,
  videoRef,
}: BannerAmbientOptions): BannerAmbient | null {
  const [state, setState] = useState<AmbientState | null>(null);

  const publish = useCallback((source: string, next: BannerTint) => {
    setState((previous) => {
      if (previous && previous.banner === source) {
        if (sameTint(previous.tint, next)) return previous;
        return { banner: source, tint: next, previous: previous.tint };
      }
      return { banner: source, tint: next, previous: null };
    });
  }, []);

  // Still image: sample once per source.
  useEffect(() => {
    if (!banner || isVideo) return;
    let cancelled = false;
    void sampleImageBanner(banner).then((next) => {
      if (!cancelled && next) publish(banner, next);
    });
    return () => {
      cancelled = true;
    };
  }, [banner, isVideo, publish]);

  // Clip: follow the playing frames about once a second. Under reduced motion
  // the clip is held still, so one frame on load/seek is enough.
  useEffect(() => {
    if (!banner || !isVideo || !active) return;
    let cancelled = false;
    const video = videoRef.current;

    const sample = () => {
      if (cancelled) return;
      const next = sampleVideoBanner(videoRef.current);
      if (next) publish(banner, next);
    };

    // Not called inline: a synchronous sample would set state inside the effect.
    const first = window.setTimeout(sample, 0);
    for (const event of VIDEO_FRAME_EVENTS) video?.addEventListener(event, sample);
    const timer = reducedMotion
      ? null
      : window.setInterval(sample, VIDEO_SAMPLE_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(first);
      if (timer !== null) window.clearInterval(timer);
      for (const event of VIDEO_FRAME_EVENTS) video?.removeEventListener(event, sample);
    };
  }, [banner, isVideo, active, reducedMotion, videoRef, publish]);

  // A new banner (or Remove) already reads as no ambient; the old sample is
  // never shown for the new banner while its replacement loads.
  if (!state || !banner || state.banner !== banner) return null;
  return { tint: state.tint, previous: state.previous };
}

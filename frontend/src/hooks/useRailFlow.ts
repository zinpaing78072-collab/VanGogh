import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * Home's rails flow on their own. The track holds one set of cards plus
 * decorative copies, and `scrollLeft` is advanced every frame: wrapping by one
 * period lands on identical pixels, so there is no jump to hide.
 *
 * Adjacent rails always run opposite ways. A shared timer swaps the phase, so
 * all four reverse together and neighbours stay opposed.
 */

const RAIL_SPEED = 34; // px per second
const RAIL_FLIP_MS = 12000; // how long a direction lasts
const RAIL_GAP_FALLBACK = 14;

let railPhase = 0;
const phaseListeners = new Set<() => void>();
let phaseTimer: ReturnType<typeof setInterval> | null = null;

function railDirection(index: number): 1 | -1 {
  return (index + railPhase) % 2 === 0 ? -1 : 1;
}

function subscribePhase(listener: () => void): () => void {
  phaseListeners.add(listener);
  if (phaseTimer === null) {
    phaseTimer = setInterval(() => {
      railPhase ^= 1;
      phaseListeners.forEach((notify) => notify());
    }, RAIL_FLIP_MS);
  }
  return () => {
    phaseListeners.delete(listener);
    if (phaseListeners.size === 0 && phaseTimer !== null) {
      clearInterval(phaseTimer);
      phaseTimer = null;
    }
  };
}

function prefersMotion(): boolean {
  return !(
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export interface RailFlow {
  railRef: RefObject<HTMLDivElement | null>;
  /** How many `.home-rail-set` blocks to paint: one, plus decorative copies. */
  copies: number;
  /** A looping rail fades its right edge; a still shelf does not. */
  flowing: boolean;
}

/**
 * Drive one Home rail.
 *
 * `enabled` is false while the row paints skeletons, a state line or nothing:
 * a shelf that is not real cards never loops. `paused` holds the flow while
 * Home is off screen (a detail page, another form). Reduced motion means a
 * still shelf: one set, no copies, no rAF.
 */
export function useRailFlow(index: number, enabled: boolean, paused: boolean): RailFlow {
  const railRef = useRef<HTMLDivElement | null>(null);
  const offset = useRef(0);
  const direction = useRef<1 | -1>(railDirection(index));
  const [motion, setMotion] = useState(prefersMotion);
  const [copies, setCopies] = useState(1);
  const [period, setPeriod] = useState(0);

  // The OS setting can change while the app is open.
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setMotion(!query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  /* Add or drop whole copies so one period of overflow is always covered.
   * A set that already fits needs no copies — and no loop: repeating two picks
   * across the viewport reads as a glitch, not as a shelf. */
  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const track = rail.querySelector<HTMLElement>(".home-rail-track");
    const set = track?.firstElementChild;
    if (!track || !(set instanceof HTMLElement)) {
      setCopies(1);
      setPeriod(0);
      return;
    }

    const measure = () => {
      if (!enabled || !set.querySelector(".home-rail-card")) {
        setCopies(1);
        setPeriod(0);
        return;
      }
      const setWidth = set.getBoundingClientRect().width;
      if (!setWidth) return;
      const gap = parseFloat(getComputedStyle(track).columnGap);
      const step = setWidth + (Number.isFinite(gap) ? gap : RAIL_GAP_FALLBACK);
      const fits = step <= rail.clientWidth + 1;
      // One spare period beyond the viewport, so scrollLeft is never clamped
      // short of the wrap point.
      const want = !motion || fits ? 1 : 2 + Math.ceil(rail.clientWidth / step);
      setCopies(want);
      setPeriod(fits ? 0 : step);
      if (!fits) {
        offset.current %= step;
        if (offset.current < 0) offset.current += step;
        rail.scrollLeft = offset.current;
      }
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(rail);
    observer.observe(set);
    return () => observer.disconnect();
  }, [enabled, motion]);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail || !motion || !enabled || paused || period <= 0) return;

    direction.current = railDirection(index);
    const unsubscribe = subscribePhase(() => {
      direction.current = railDirection(index);
    });

    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const delta = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (!delta || document.hidden) return;
      // A pointer or the keyboard means the reader is on this rail: hold still.
      if (rail.matches(":hover") || rail.contains(document.activeElement)) return;
      // A drag or wheel moves scrollLeft out from under us; adopt it.
      if (Math.abs(rail.scrollLeft - offset.current) > 2) {
        offset.current = rail.scrollLeft;
      }
      offset.current += direction.current * RAIL_SPEED * delta;
      // Normalise into one period; the copies repeat, so this is the same
      // pixels but scrollLeft is never left to clamp at the end of the track.
      offset.current %= period;
      if (offset.current < 0) offset.current += period;
      rail.scrollLeft = offset.current;
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [enabled, index, motion, paused, period]);

  return {
    railRef,
    copies,
    flowing: motion && enabled && period > 0,
  };
}

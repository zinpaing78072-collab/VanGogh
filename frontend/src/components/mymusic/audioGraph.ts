import { Howler } from "howler";

/**
 * One master chain for Howler playback:
 *
 *     masterGain -> [five peaking filters] -> analyser -> destination
 *
 * The equalizer and the visualizer both used to touch Howler's master gain
 * independently, which meant whichever ran last disconnected the other. Owning
 * the whole chain in one place keeps a single path: the EQ inserts its filters
 * only while enabled, and the analyser is always the last node before the
 * speakers so a visualizer tap never changes what is heard.
 *
 * The analyser is also the node Butterchurn connects to. `connectAudio` only
 * taps its input, so the render graph and the audible graph stay separate.
 */

const EQ_FREQUENCIES = [60, 240, 1000, 4000, 12000] as const;

let analyser: AnalyserNode | null = null;
/** The context `analyser` and `filters` were built on; Howler can replace it. */
let analyserContext: AudioContext | null = null;
let filters: BiquadFilterNode[] = [];
let eqEnabled = false;
let eqGains: readonly number[] = EQ_FREQUENCIES.map(() => 0);
let wiredToDestination = false;

/** A media element may only be bound to one source node per context. Howler
 * recycles `<audio>` elements, so keep the first source and reuse it. */
const mediaSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();

function context(): AudioContext | null {
  // Reading Howler's volume builds the AudioContext and master gain lazily,
  // which lets the graph exist before the first file is played.
  if (!Howler.ctx) {
    try {
      Howler.volume();
    } catch {
      return null;
    }
  }
  return Howler.ctx ?? null;
}

function masterGain(): GainNode | null {
  return Howler.masterGain ?? null;
}

function buildFilters(ctx: AudioContext): BiquadFilterNode[] {
  return EQ_FREQUENCIES.map((frequency) => {
    const filter = ctx.createBiquadFilter();
    filter.type = "peaking";
    filter.frequency.value = frequency;
    filter.Q.value = 1.1;
    filter.gain.value = 0;
    return filter;
  });
}

/** Rebuild master -> (filters) -> analyser -> destination without touching the
 * analyser's outgoing edges: a Butterchurn tap on the analyser must survive an
 * EQ toggle. */
function wire(): void {
  const ctx = analyserContext;
  const master = masterGain();
  if (!ctx || !analyser || !master) return;
  if (analyser.context !== ctx || master.context !== ctx) return;

  try {
    master.disconnect();
  } catch {
    // Nothing was connected yet.
  }
  filters.forEach((filter) => {
    try {
      filter.disconnect();
    } catch {
      // Already detached.
    }
  });

  try {
    let node: AudioNode = master;
    if (eqEnabled) {
      for (const filter of filters) {
        node.connect(filter);
        node = filter;
      }
    }
    node.connect(analyser);

    if (!wiredToDestination) {
      analyser.connect(ctx.destination);
      wiredToDestination = true;
    }
  } catch {
    // A closed or swapped context must never take playback down with it.
  }
}

/** The shared analyser, created and wired on first use. Howler can replace its
 * AudioContext (its mobile unlock calls `Howler.unload()`), so rebuild the
 * chain whenever the context changes instead of keeping stale nodes. */
export function ensureAnalyser(): AnalyserNode | null {
  const ctx = context();
  if (!ctx) return null;
  if (!analyser || analyserContext !== ctx || analyser.context !== ctx) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.8;
    analyser.minDecibels = -92;
    analyser.maxDecibels = -12;
    filters = buildFilters(ctx);
    filters.forEach((filter, index) => {
      filter.gain.value = Number(eqGains[index]) || 0;
    });
    analyserContext = ctx;
    wiredToDestination = false;
    wire();
  }
  return analyser;
}

/** Apply the EQ state to the shared chain. Returns false when Web Audio is
 * unavailable, so the drawer can keep its switch honest. */
export function applyEq(enabled: boolean, gains: readonly number[]): boolean {
  if (!ensureAnalyser()) return false;
  eqEnabled = Boolean(enabled);
  eqGains = gains;
  const ctx = context();
  if (ctx) {
    filters.forEach((filter, index) => {
      filter.gain.setTargetAtTime(Number(eqGains[index]) || 0, ctx.currentTime, 0.03);
    });
  }
  wire();
  return true;
}

/**
 * Route a Howler HTML5 `<audio>` element into the shared analyser. Web Audio
 * playback already reaches it through `masterGain`; a streaming element does
 * not, so it becomes a second source on the same analyser. The element must be
 * CORS-enabled (see `transport.ts`) or the analyser sees silence.
 *
 * A media element can only be bound once per AudioContext, so callers keep the
 * returned source for the element's lifetime.
 */
export function tapMediaElement(
  node: HTMLMediaElement
): MediaElementAudioSourceNode | null {
  const target = ensureAnalyser();
  const ctx = context();
  if (!target || !ctx || typeof ctx.createMediaElementSource !== "function") return null;

  const existing = mediaSources.get(node);
  if (existing) {
    try {
      if (existing.context === ctx) {
        // Already bound (Howler may reuse a pooled element); reconnect is a no-op.
        existing.connect(target);
        return existing;
      }
    } catch {
      // The cached source belongs to a replaced context.
    }
    mediaSources.delete(node);
  }

  try {
    const source = ctx.createMediaElementSource(node);
    source.connect(target);
    mediaSources.set(node, source);
    return source;
  } catch {
    // Already bound to a source node, or blocked by CORS.
    return null;
  }
}

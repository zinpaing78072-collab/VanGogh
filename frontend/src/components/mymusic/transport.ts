import { useSyncExternalStore } from "react";
import { Howl, Howler } from "howler";
import { tapMediaElement } from "./audioGraph";
import { applyStoredEq } from "./equalizer";
import { readMusicPrefs, writeMusicPrefs } from "./musicPrefs";
import type { Track } from "../../lib/music";

/**
 * The transport seam.
 *
 * Two implementations share one interface:
 *
 * - `createAudioTransport` is the real one: a Howler `Howl` per track, with
 *   Web Audio decoding when the codec allows it and Howler's `<audio>`
 *   streaming path for containers the decoder rejects. Demo rows (the fallback
 *   library) keep the old silent clock, so the page still has something to play
 *   before any file is imported.
 * - `createTimerTransport` is the silent clock the unit tests drive. Keeping it
 *   exported lets the store tests run without an AudioContext.
 *
 * The interface deliberately mirrors an `<audio>` element (load / play / pause
 * / seek / a change stream) so the view does not know which one is behind it.
 */
export interface TransportSnapshot {
  track: Track | null;
  playing: boolean;
  /** Fractional seconds; the UI rounds when it formats. */
  seconds: number;
  duration: number;
  /** Set once the clock reaches the end; the store uses it to advance. */
  ended: boolean;
  /** 0–1, independent of `muted`. */
  volume: number;
  /** 0.5–2 playback rate. */
  rate: number;
  muted: boolean;
  /** The last decode/open failure, or null once a new track loads. */
  error: string | null;
}

export interface Transport {
  load(track: Track): void;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setRate(rate: number): void;
  setMuted(muted: boolean): void;
  /** Stop and unload whatever is loaded, keeping volume/rate preferences. */
  clear(): void;
  subscribe(listener: () => void): () => void;
  snapshot(): TransportSnapshot;
}

const TICK_MS = 250;

/**
 * Howler's mobile unlock runs `Howler.unload()` when the WebView's output is
 * not 44.1 kHz, closing the AudioContext and building a new one. The shared
 * analyser/EQ chain and every media-element tap in `audioGraph.ts` belong to
 * the old context, so the next track load failed while connecting nodes across
 * two contexts and playback stopped. The desktop app starts playback from a
 * real click and resumes the context itself (see `play` and `onload` below),
 * so turn the unlock dance off before the first sound is created.
 */
Howler.autoUnlock = false;

/**
 * Howler creates its streaming `<audio>` elements from a pool. A media element
 * must carry `crossOrigin` before its `src` is assigned, or the Web Audio tap
 * that feeds the visualizer sees silence. Patch the one factory method rather
 * than every call site.
 */
interface HowlerInternals {
  _obtainHtml5Audio?: () => HTMLAudioElement;
  __vangoghCorsPatched?: boolean;
}

const howlerInternals = Howler as unknown as HowlerInternals;
if (
  !howlerInternals.__vangoghCorsPatched &&
  typeof howlerInternals._obtainHtml5Audio === "function"
) {
  const obtainHtml5Audio = howlerInternals._obtainHtml5Audio.bind(Howler);
  howlerInternals._obtainHtml5Audio = () => {
    const node = obtainHtml5Audio();
    node.crossOrigin = "anonymous";
    return node;
  };
  howlerInternals.__vangoghCorsPatched = true;
}

/** Howler keeps the streamed element on an undocumented `_sounds` entry. */
interface HowlInternals {
  _sounds?: { _node?: unknown }[];
}

function html5Node(sound: Howl): HTMLMediaElement | null {
  const sounds = (sound as unknown as HowlInternals)._sounds ?? [];
  for (const entry of sounds) {
    const node = entry?._node;
    if (typeof HTMLMediaElement !== "undefined" && node instanceof HTMLMediaElement) {
      return node;
    }
  }
  return null;
}

/** Route a Howler streaming element through the analyser so HTML5 formats get
 * a live visualizer too. Web Audio playback already reaches it via masterGain. */
function wireStreamingSound(sound: Howl): void {
  const node = html5Node(sound);
  if (!node) return;
  node.crossOrigin = "anonymous";
  tapMediaElement(node);
}

/** Extensions the Web Audio decoder often rejects; play them through <audio>. */
const STREAM_EXTENSIONS = new Set([
  "flac",
  "wma",
  "aiff",
  "aif",
  "mid",
  "midi",
  "m4a",
  "m4b",
  "aac",
  "opus",
  "webm",
]);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

const INITIAL: TransportSnapshot = {
  track: null,
  playing: false,
  seconds: 0,
  duration: 0,
  ended: false,
  volume: 0.8,
  rate: 1,
  muted: false,
  error: null,
};

/** A fresh transport opens at the volume and speed stored by the last session. */
function initialSnapshot(): TransportSnapshot {
  const prefs = readMusicPrefs();
  return { ...INITIAL, volume: prefs.volume, rate: prefs.rate };
}

export function createTimerTransport(): Transport {
  let snapshot: TransportSnapshot = initialSnapshot();
  const listeners = new Set<() => void>();
  let timer: number | null = null;

  const emit = (patch: Partial<TransportSnapshot>): void => {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((listener) => listener());
  };

  const stopTimer = (): void => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };

  const tick = (): void => {
    if (!snapshot.playing || !snapshot.track) return;
    const next = Math.min(snapshot.duration, snapshot.seconds + TICK_MS / 1000);
    if (next >= snapshot.duration) {
      stopTimer();
      emit({ seconds: snapshot.duration, playing: false, ended: true });
      return;
    }
    emit({ seconds: next });
  };

  return {
    load(track) {
      stopTimer();
      emit({
        track,
        playing: false,
        seconds: 0,
        duration: Math.max(0, Number(track.duration) || 0),
        ended: false,
        error: null,
      });
    },
    play() {
      if (!snapshot.track || snapshot.playing || snapshot.duration <= 0) return;
      // A second press after the end starts the same track over.
      if (snapshot.ended || snapshot.seconds >= snapshot.duration) {
        emit({ seconds: 0, ended: false });
      }
      emit({ playing: true });
      stopTimer();
      timer = window.setInterval(tick, TICK_MS);
    },
    pause() {
      if (!snapshot.playing) return;
      stopTimer();
      emit({ playing: false });
    },
    seek(seconds) {
      const target = Math.min(snapshot.duration, Math.max(0, Number(seconds) || 0));
      const ended = target >= snapshot.duration;
      if (ended) stopTimer();
      emit({ seconds: target, ended, ...(ended ? { playing: false } : {}) });
    },
    setVolume(volume) {
      const next = clamp(Number(volume) || 0, 0, 1);
      writeMusicPrefs({ volume: next });
      emit({ volume: next });
    },
    setRate(rate) {
      const next = clamp(Number(rate) || 1, 0.5, 2);
      writeMusicPrefs({ rate: next });
      emit({ rate: next });
    },
    setMuted(muted) {
      emit({ muted: Boolean(muted) });
    },
    clear() {
      stopTimer();
      emit({
        track: null,
        playing: false,
        seconds: 0,
        duration: 0,
        ended: false,
        error: null,
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot() {
      return snapshot;
    },
  };
}

/**
 * Real playback. A Howl is created per track; the previous one is unloaded
 * before the next loads so a seek never mixes two sources.
 */
export function createAudioTransport(): Transport {
  let snapshot: TransportSnapshot = initialSnapshot();
  const listeners = new Set<() => void>();
  let sound: Howl | null = null;
  let ticker: number | null = null;
  /** Demo rows have no file: a clock advances while `seconds < duration`. */
  let demoTimer: number | null = null;
  /** The user pressed play before `onload`, so start as soon as it arrives. */
  let wantsPlay = false;
  let generation = 0;

  const emit = (patch: Partial<TransportSnapshot>): void => {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((listener) => listener());
  };

  const stopTicker = (): void => {
    if (ticker !== null) {
      window.clearInterval(ticker);
      ticker = null;
    }
  };

  const stopDemoTimer = (): void => {
    if (demoTimer !== null) {
      window.clearInterval(demoTimer);
      demoTimer = null;
    }
  };

  const effectiveVolume = (): number => (snapshot.muted ? 0 : snapshot.volume);

  const startTicker = (): void => {
    stopTicker();
    ticker = window.setInterval(() => {
      if (!sound || !snapshot.playing) return;
      const seconds = Number(sound.seek()) || 0;
      const duration = Number(sound.duration()) || snapshot.duration;
      emit({ seconds, duration });
    }, 200);
  };

  const unloadSound = (): void => {
    stopTicker();
    if (!sound) return;
    try {
      sound.stop();
      sound.unload();
    } catch {
      // A sound that failed to load may already be unloaded.
    }
    sound = null;
  };

  const stopDemo = (): void => {
    stopDemoTimer();
  };

  const startDemoClock = (): void => {
    stopDemoTimer();
    if (snapshot.duration <= 0) return;
    demoTimer = window.setInterval(() => {
      if (!snapshot.playing) return;
      const next = snapshot.seconds + TICK_MS / 1000;
      if (next >= snapshot.duration) {
        stopDemoTimer();
        emit({ seconds: snapshot.duration, playing: false, ended: true });
        return;
      }
      emit({ seconds: next });
    }, TICK_MS);
  };

  const loadSound = (track: Track, html5: boolean): void => {
    const myGeneration = generation;
    const ext = extensionOf(track.path || track.src || "");
    applyStoredEq();
    const next = new Howl({
      src: [track.src as string],
      // The loopback URL ends in &path=..., so Howler cannot infer a format
      // from it. The extension of the indexed path is the reliable source.
      ...(ext ? { format: [ext] } : {}),
      html5,
      preload: true,
      volume: effectiveVolume(),
      rate: snapshot.rate,
      onload: () => {
        if (myGeneration !== generation) return;
        if (html5) wireStreamingSound(next);
        const duration = Number(next.duration()) || snapshot.duration;
        emit({ duration, error: null });
        if (wantsPlay) {
          if (Howler.ctx?.state === "suspended") void Howler.ctx.resume();
          if (!next.playing()) next.play();
        }
      },
      onplay: () => {
        if (myGeneration !== generation) return;
        if (html5) wireStreamingSound(next);
        emit({ playing: true, ended: false });
        startTicker();
      },
      onpause: () => {
        if (myGeneration !== generation) return;
        stopTicker();
        emit({ playing: false, seconds: Number(next.seek()) || snapshot.seconds });
      },
      onstop: () => {
        if (myGeneration !== generation) return;
        stopTicker();
        emit({ playing: false });
      },
      onend: () => {
        if (myGeneration !== generation) return;
        stopTicker();
        emit({ playing: false, seconds: snapshot.duration, ended: true });
      },
      onloaderror: (_id, error) => {
        if (myGeneration !== generation) return;
        // Some formats (FLAC, WMA) only decode through the streaming path.
        if (!html5) {
          unloadSound();
          loadSound(track, true);
          return;
        }
        emit({
          playing: false,
          error: `Could not open ${track.title}. ${String(error ?? "")}`.trim(),
        });
      },
      onplayerror: (_id, error) => {
        if (myGeneration !== generation) return;
        Howler.ctx?.resume?.();
        emit({
          playing: false,
          error: `Playback blocked for ${track.title}. ${String(error ?? "")}`.trim(),
        });
      },
    });
    sound = next;
  };

  return {
    load(track) {
      generation += 1;
      wantsPlay = false;
      stopDemo();
      unloadSound();
      emit({
        track,
        playing: false,
        seconds: 0,
        duration: Math.max(0, Number(track.duration) || 0),
        ended: false,
        error: null,
      });
      if (track.demo) return;
      if (!track.src) {
        emit({ error: "This track has no playable file. Remove it and import it again." });
        return;
      }
      const ext = extensionOf(track.path || track.src);
      const html5 = STREAM_EXTENSIONS.has(ext) || !Howler.codecs(ext);
      loadSound(track, html5);
    },
    play() {
      if (!snapshot.track) return;
      if (snapshot.duration > 0 && (snapshot.ended || snapshot.seconds >= snapshot.duration)) {
        emit({ seconds: 0, ended: false });
      }
      wantsPlay = true;
      if (snapshot.track.demo) {
        emit({ playing: true, ended: false });
        startDemoClock();
        return;
      }
      if (Howler.ctx?.state === "suspended") {
        Howler.ctx.resume().catch(() => undefined);
      }
      if (!sound) return;
      if (sound.state() === "unloaded") sound.load();
      emit({ playing: true });
      if (!sound.playing()) sound.play();
    },
    pause() {
      wantsPlay = false;
      stopDemoTimer();
      if (sound) sound.pause();
      emit({ playing: false });
    },
    seek(seconds) {
      const target = clamp(Number(seconds) || 0, 0, snapshot.duration || 0);
      const ended = snapshot.duration > 0 && target >= snapshot.duration;
      if (ended) {
        stopDemoTimer();
        stopTicker();
      }
      if (sound) sound.seek(target);
      emit({ seconds: target, ended, ...(ended ? { playing: false } : {}) });
    },
    setVolume(volume) {
      const next = clamp(Number(volume) || 0, 0, 1);
      writeMusicPrefs({ volume: next });
      emit({ volume: next });
      sound?.volume(snapshot.muted ? 0 : next);
    },
    setRate(rate) {
      const next = clamp(Number(rate) || 1, 0.5, 2);
      writeMusicPrefs({ rate: next });
      emit({ rate: next });
      sound?.rate(next);
    },
    setMuted(muted) {
      const next = Boolean(muted);
      emit({ muted: next });
      sound?.volume(next ? 0 : snapshot.volume);
    },
    clear() {
      generation += 1;
      wantsPlay = false;
      stopDemo();
      unloadSound();
      emit({
        ...INITIAL,
        volume: snapshot.volume,
        rate: snapshot.rate,
        muted: snapshot.muted,
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot() {
      return snapshot;
    },
  };
}

export type RepeatMode = "off" | "all" | "one";

/** What the dock needs: the transport plus the queue the track came from. */
export interface PlayerSnapshot extends TransportSnapshot {
  queueLength: number;
  queueIndex: number;
  /** The queue itself, so the Queue view and the dock can agree. */
  queue: readonly Track[];
  canPrevious: boolean;
  canNext: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
}

export interface PlayerStore {
  snapshot(): PlayerSnapshot;
  subscribe(listener: () => void): () => void;
  /** Play one row of `tracks`; the whole list becomes the queue. */
  playQueue(tracks: readonly Track[], index: number): void;
  toggle(): void;
  pause(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setRate(rate: number): void;
  toggleMute(): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
  /** Remove one queue row; the current track advances if it was removed. */
  removeFromQueue(index: number): void;
  /** Reorder the queue, keeping the current row selected. */
  moveInQueue(from: number, to: number): void;
  /** Stop playback and empty the queue (used by "clear all tracks"). */
  clearQueue(): void;
}

export function createPlayerStore(transport: Transport): PlayerStore {
  let queue: Track[] = [];
  let index = -1;
  let shuffle = false;
  let repeat: RepeatMode = "off";
  let snapshot: PlayerSnapshot = read();
  const listeners = new Set<() => void>();

  function read(): PlayerSnapshot {
    const current = transport.snapshot();
    return {
      ...current,
      queue,
      queueLength: queue.length,
      queueIndex: index,
      canPrevious: queue.length > 0,
      canNext: queue.length > 0,
      shuffle,
      repeat,
    };
  }

  function notify(): void {
    snapshot = read();
    listeners.forEach((listener) => listener());
  }

  /** A different index than the current one, so shuffle never repeats a row. */
  function randomIndex(): number {
    if (queue.length <= 1) return 0;
    let next = index;
    while (next === index) next = Math.floor(Math.random() * queue.length);
    return next;
  }

  function advance(): boolean {
    if (queue.length === 0) return false;
    if (repeat === "one") {
      transport.load(queue[index] as Track);
      transport.play();
      return true;
    }
    if (index + 1 < queue.length) {
      index += 1;
    } else if (repeat === "all") {
      index = shuffle ? randomIndex() : 0;
    } else {
      return false;
    }
    transport.load(queue[index] as Track);
    transport.play();
    return true;
  }

  // The transport marks `ended` once. Auto-advance lives here rather than inside
  // the transport, so the queue and the element always agree on the next row.
  transport.subscribe(() => {
    const current = transport.snapshot();
    if (current.ended && !snapshot.ended && advance()) return;
    notify();
  });

  const start = (nextIndex: number): void => {
    if (queue.length === 0) return;
    index = ((nextIndex % queue.length) + queue.length) % queue.length;
    transport.load(queue[index] as Track);
    transport.play();
  };

  return {
    snapshot() {
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    playQueue(tracks, startIndex) {
      if (tracks.length === 0) return;
      queue = [...tracks];
      index = Math.min(Math.max(0, startIndex), queue.length - 1);
      transport.load(queue[index] as Track);
      transport.play();
    },
    toggle() {
      if (!transport.snapshot().track) return;
      if (transport.snapshot().playing) transport.pause();
      else transport.play();
    },
    pause() {
      transport.pause();
    },
    next() {
      start(shuffle ? randomIndex() : index + 1);
    },
    previous() {
      // The familiar rule: a few seconds in, "previous" restarts the track.
      if (transport.snapshot().seconds > 3) {
        transport.seek(0);
        return;
      }
      start(index - 1);
    },
    seek(seconds) {
      transport.seek(seconds);
    },
    setVolume(volume) {
      transport.setVolume(volume);
    },
    setRate(rate) {
      transport.setRate(rate);
    },
    toggleMute() {
      transport.setMuted(!transport.snapshot().muted);
    },
    toggleShuffle() {
      shuffle = !shuffle;
      notify();
    },
    cycleRepeat() {
      repeat = repeat === "off" ? "all" : repeat === "all" ? "one" : "off";
      notify();
    },
    removeFromQueue(target) {
      if (target < 0 || target >= queue.length) return;
      const wasPlaying = transport.snapshot().playing;
      const removingCurrent = target === index;
      queue = queue.filter((_, current) => current !== target);
      if (queue.length === 0) {
        index = -1;
        transport.clear();
        notify();
        return;
      }
      if (target < index) {
        index -= 1;
      } else if (removingCurrent) {
        if (index >= queue.length) index = queue.length - 1;
        const next = queue[index];
        if (next) {
          transport.load(next);
          if (wasPlaying) transport.play();
        }
      }
      notify();
    },
    moveInQueue(from, to) {
      if (from < 0 || from >= queue.length) return;
      const target = Math.min(queue.length - 1, Math.max(0, Math.trunc(to)));
      if (from === target) return;
      const moved = queue[from];
      if (!moved) return;
      queue.splice(from, 1);
      queue.splice(target, 0, moved);
      if (from === index) {
        index = target;
      } else if (from < index && target >= index) {
        index -= 1;
      } else if (from > index && target <= index) {
        index += 1;
      }
      notify();
    },
    clearQueue() {
      queue = [];
      index = -1;
      transport.clear();
      notify();
    },
  };
}

export const myMusicPlayer = createPlayerStore(createAudioTransport());

function subscribePlayer(listener: () => void): () => void {
  return myMusicPlayer.subscribe(listener);
}

/** The dock's full snapshot; re-renders on every clock tick. */
export function useMyMusicPlayer(): PlayerSnapshot {
  return useSyncExternalStore(
    subscribePlayer,
    () => myMusicPlayer.snapshot(),
    () => myMusicPlayer.snapshot()
  );
}

/**
 * A primitive slice of the player. Use this above the row list so a clock tick
 * does not re-render fifty rows; returning an object here would loop.
 */
export function usePlayerValue<T>(selector: (current: PlayerSnapshot) => T): T {
  return useSyncExternalStore(
    subscribePlayer,
    () => selector(myMusicPlayer.snapshot()),
    () => selector(myMusicPlayer.snapshot())
  );
}

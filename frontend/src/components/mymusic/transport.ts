import { useSyncExternalStore } from "react";
import type { Track } from "../../lib/music";

/**
 * The transport seam.
 *
 * The v1 implementation is a timer: nothing can decode an audio file yet, so
 * the dock must not pretend otherwise. The interface is deliberately shaped
 * like an `<audio>` element (load / play / pause / seek / a change stream), so
 * the playback slice can swap in a real element without the view changing.
 */
export interface TransportSnapshot {
  track: Track | null;
  playing: boolean;
  /** Fractional seconds; the UI rounds when it formats. */
  seconds: number;
  duration: number;
  /** Set once the clock reaches the end; the store uses it to advance. */
  ended: boolean;
}

export interface Transport {
  load(track: Track): void;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  subscribe(listener: () => void): () => void;
  snapshot(): TransportSnapshot;
}

const TICK_MS = 250;

export function createTimerTransport(): Transport {
  let snapshot: TransportSnapshot = {
    track: null,
    playing: false,
    seconds: 0,
    duration: 0,
    ended: false,
  };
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
  toggleShuffle(): void;
  cycleRepeat(): void;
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

  // The timer transport marks `ended` once. A real element does the same, so
  // auto-advance lives here rather than inside the transport.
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
    toggleShuffle() {
      shuffle = !shuffle;
      notify();
    },
    cycleRepeat() {
      repeat = repeat === "off" ? "all" : repeat === "all" ? "one" : "off";
      notify();
    },
  };
}

export const myMusicPlayer = createPlayerStore(createTimerTransport());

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

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "../../lib/music";
import { createPlayerStore, createTimerTransport } from "./transport";

function track(id: string, duration: number): Track {
  return {
    id,
    title: id,
    artist: "Artist",
    album: "Album",
    genre: "Genre",
    year: 2024,
    duration,
    path: "",
    demo: true,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("timer transport", () => {
  it("loads a track paused at zero", () => {
    const transport = createTimerTransport();
    transport.load(track("a", 10));

    expect(transport.snapshot()).toMatchObject({
      track: { id: "a" },
      playing: false,
      seconds: 0,
      duration: 10,
      ended: false,
    });
  });

  it("advances on the clock and stops at the end", () => {
    const transport = createTimerTransport();
    transport.load(track("a", 4));
    transport.play();

    vi.advanceTimersByTime(1000);
    expect(transport.snapshot().seconds).toBe(1);

    transport.pause();
    vi.advanceTimersByTime(1000);
    expect(transport.snapshot().seconds).toBe(1);

    transport.play();
    vi.advanceTimersByTime(4000);
    expect(transport.snapshot()).toMatchObject({
      playing: false,
      seconds: 4,
      ended: true,
    });
  });

  it("clamps a seek and treats the end as ended", () => {
    const transport = createTimerTransport();
    transport.load(track("a", 10));
    transport.play();

    transport.seek(4);
    expect(transport.snapshot()).toMatchObject({ seconds: 4, ended: false, playing: true });

    transport.seek(-5);
    expect(transport.snapshot().seconds).toBe(0);

    transport.seek(99);
    expect(transport.snapshot()).toMatchObject({ seconds: 10, ended: true, playing: false });
  });

  it("does not play a track with no length", () => {
    const transport = createTimerTransport();
    transport.load(track("a", 0));
    transport.play();
    expect(transport.snapshot().playing).toBe(false);
  });
});

describe("player store", () => {
  it("plays a row and auto-advances when the track ends", () => {
    const store = createPlayerStore(createTimerTransport());
    store.playQueue([track("a", 4), track("b", 4)], 0);

    expect(store.snapshot()).toMatchObject({ track: { id: "a" }, playing: true, queueLength: 2 });

    vi.advanceTimersByTime(5000);
    expect(store.snapshot().track?.id).toBe("b");
    expect(store.snapshot().playing).toBe(true);
  });

  it("stops at the end of the queue instead of looping", () => {
    const store = createPlayerStore(createTimerTransport());
    store.playQueue([track("a", 4)], 0);

    vi.advanceTimersByTime(5000);
    expect(store.snapshot()).toMatchObject({
      track: { id: "a" },
      playing: false,
      ended: true,
    });
  });

  it("wraps on a manual next and restarts a track after three seconds", () => {
    const store = createPlayerStore(createTimerTransport());
    store.playQueue([track("a", 10), track("b", 10)], 1);

    store.next();
    expect(store.snapshot().track?.id).toBe("a");

    store.seek(5);
    store.previous();
    expect(store.snapshot().track?.id).toBe("a");
    expect(store.snapshot().seconds).toBe(0);

    store.previous();
    expect(store.snapshot().track?.id).toBe("b");
  });

  it("toggles only once a track is loaded", () => {
    const store = createPlayerStore(createTimerTransport());
    store.toggle();
    expect(store.snapshot().playing).toBe(false);

    store.playQueue([track("a", 10)], 0);
    store.toggle();
    expect(store.snapshot().playing).toBe(false);
    store.toggle();
    expect(store.snapshot().playing).toBe(true);
  });
});

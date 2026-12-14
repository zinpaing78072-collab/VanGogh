import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { VideoPlayer, videoType, type VideoPlayerHandle } from "./VideoPlayer";

/**
 * Video.js cannot run in jsdom (it needs layout and a real media element), so
 * the component is tested against a stub player that records the calls the
 * page depends on: the resume seek, the sparse progress write and the dispose
 * that closes the pane.
 */
const videojs = vi.hoisted(() => {
  const handler = {
    handlers: new Map<string, Array<() => void>>(),
    position: 0,
    length: 0,
    disposed: false,
    seekedTo: -1,
    volumeValue: 0.5,
    isMuted: false,
    fullscreen: false,
    ready(cb: () => void) {
      cb();
    },
    on(name: string, cb: () => void) {
      const list = handler.handlers.get(name) ?? [];
      list.push(cb);
      handler.handlers.set(name, list);
    },
    off(name: string, cb: () => void) {
      handler.handlers.set(
        name,
        (handler.handlers.get(name) ?? []).filter((entry) => entry !== cb),
      );
    },
    emit(name: string) {
      (handler.handlers.get(name) ?? []).forEach((cb) => cb());
    },
    currentTime(next?: number) {
      if (typeof next === "number") {
        handler.seekedTo = next;
        return next;
      }
      return handler.position;
    },
    duration() {
      return handler.length;
    },
    volume(next?: number) {
      if (typeof next === "number") {
        handler.volumeValue = next;
        return next;
      }
      return handler.volumeValue;
    },
    muted(next?: boolean) {
      if (typeof next === "boolean") {
        handler.isMuted = next;
        return next;
      }
      return handler.isMuted;
    },
    isFullscreen() {
      return handler.fullscreen;
    },
    requestFullscreen() {
      handler.fullscreen = true;
    },
    exitFullscreen() {
      handler.fullscreen = false;
    },
    dispose() {
      handler.disposed = true;
    },
  };
  return { handler, create: vi.fn((_element: Element, _options: unknown) => handler) };
});

vi.mock("video.js", () => ({
  default: videojs.create,
}));

const baseProps = {
  src: "http://127.0.0.1:9/movie?token=x&path=C:/Films/a.mp4",
  title: "A Film",
};

beforeEach(() => {
  videojs.handler.handlers.clear();
  videojs.handler.position = 0;
  videojs.handler.length = 6000;
  videojs.handler.disposed = false;
  videojs.handler.seekedTo = -1;
  videojs.handler.volumeValue = 0.5;
  videojs.handler.isMuted = false;
  videojs.handler.fullscreen = false;
  videojs.create.mockClear();
});

afterEach(() => cleanup());

describe("VideoPlayer", () => {
  it("mounts one player for the source and seeks to the saved position", () => {
    const { container } = render(<VideoPlayer {...baseProps} startAt={420} />);

    expect(videojs.create).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".mm-video")).not.toBeNull();
    const options = videojs.create.mock.calls[0]?.[1] as {
      sources: Array<{ src: string; type: string }>;
      controls: boolean;
      autoplay: boolean;
    };
    expect(options.sources[0]?.src).toBe(baseProps.src);
    expect(options.sources[0]?.type).toBe("video/mp4");
    expect(options.controls).toBe(true);
    expect(options.autoplay).toBe(false);
    expect(videojs.handler.seekedTo).toBe(420);
  });

  it("auto-plays an advanced episode at the chosen starting volume", () => {
    render(<VideoPlayer {...baseProps} autoPlay volume={0.35} />);

    const options = videojs.create.mock.calls[0]?.[1] as { autoplay: boolean };
    expect(options.autoplay).toBe(true);
    expect(videojs.handler.volumeValue).toBeCloseTo(0.35, 5);
  });

  it("follows a volume change on the running player", () => {
    const { rerender } = render(<VideoPlayer {...baseProps} volume={0.5} />);

    rerender(<VideoPlayer {...baseProps} volume={0.15} />);
    expect(videojs.handler.volumeValue).toBeCloseTo(0.15, 5);
    expect(videojs.create).toHaveBeenCalledTimes(1);
  });

  it("starts at the beginning when the row was never opened", () => {
    render(<VideoPlayer {...baseProps} />);
    expect(videojs.handler.seekedTo).toBe(-1);
  });

  it("writes the position when the pane closes", () => {
    const onProgress = vi.fn();
    const view = render(<VideoPlayer {...baseProps} onProgress={onProgress} />);

    videojs.handler.position = 1800;
    view.unmount();

    expect(videojs.handler.disposed).toBe(true);
    expect(onProgress).toHaveBeenCalledWith(1800, 6000, false);
  });

  it("reports the end once and saves it", () => {
    const onProgress = vi.fn();
    const onEnded = vi.fn();
    render(<VideoPlayer {...baseProps} onProgress={onProgress} onEnded={onEnded} />);

    videojs.handler.position = 5999.5;
    videojs.handler.emit("ended");

    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith(5999.5, 6000, true);
  });

  it("reads the container type from the path extension", () => {
    expect(videoType("C:/Films/a.mkv")).toBe("video/x-matroska");
    expect(videoType("C:/Films/a.WebM")).toBe("video/webm");
    expect(videoType("C:/Films/a.ts?token=1")).toBe("video/mp2t");
    expect(videoType("C:/Films/mystery")).toBe("video/mp4");
  });

  it("seeks from the page's skip buttons, clamped to the file", () => {
    const handle = createRef<VideoPlayerHandle>();
    render(<VideoPlayer {...baseProps} ref={handle} />);

    videojs.handler.position = 1200;
    handle.current?.seekBy(30);
    expect(videojs.handler.seekedTo).toBe(1230);

    handle.current?.seekBy(-5000);
    expect(videojs.handler.seekedTo).toBe(0);

    // A forward skip never asks for a second past the file: that would read
    // as the end and stop playback instead of moving the viewer.
    handle.current?.seekTo(9999);
    expect(videojs.handler.seekedTo).toBe(5999.75);
  });

  it("seeks with the arrow keys by the page's step", () => {
    render(<VideoPlayer {...baseProps} seekStep={30} />);

    videojs.handler.position = 600;
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(videojs.handler.seekedTo).toBe(630);

    videojs.handler.position = 600;
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(videojs.handler.seekedTo).toBe(570);
  });

  it("nudges the volume with up and down, unmuting on the way up", () => {
    render(<VideoPlayer {...baseProps} />);
    videojs.handler.volumeValue = 0.2;
    videojs.handler.isMuted = true;

    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(videojs.handler.volumeValue).toBeCloseTo(0.3, 5);
    expect(videojs.handler.isMuted).toBe(false);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(videojs.handler.volumeValue).toBeCloseTo(0.2, 5);
  });

  it("toggles full screen with F", () => {
    render(<VideoPlayer {...baseProps} />);

    fireEvent.keyDown(window, { key: "f" });
    expect(videojs.handler.fullscreen).toBe(true);

    fireEvent.keyDown(window, { key: "F" });
    expect(videojs.handler.fullscreen).toBe(false);
  });

  it("leaves the keys alone while a field has focus", () => {
    render(
      <>
        <input aria-label="Episode title" />
        <VideoPlayer {...baseProps} />
      </>
    );

    videojs.handler.position = 600;
    fireEvent.keyDown(screen.getByLabelText("Episode title"), { key: "ArrowRight" });
    expect(videojs.handler.seekedTo).toBe(-1);
  });

  it("stops listening for shortcuts once the player is gone", () => {
    const view = render(<VideoPlayer {...baseProps} />);
    view.unmount();

    videojs.handler.position = 600;
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(videojs.handler.seekedTo).toBe(-1);
  });
});

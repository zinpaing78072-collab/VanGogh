import { beforeEach, describe, expect, it } from "vitest";
import {
  dismissMiniPlayer,
  miniPlayerSnapshot,
  moveMiniPlayer,
  noteMiniTrack,
  resetMiniPlayerForTest,
  setMiniStopOnClose,
  setMiniVisualizer,
  showMiniPlayer,
} from "./miniPlayer";

beforeEach(() => {
  resetMiniPlayerForTest();
});

describe("floating player preferences", () => {
  it("starts in the corner with both switches on", () => {
    expect(miniPlayerSnapshot()).toMatchObject({
      x: null,
      y: null,
      visualizer: true,
      stopOnClose: true,
      dismissed: false,
    });
  });

  it("closes and reopens without forgetting the switches", () => {
    setMiniStopOnClose(false);
    dismissMiniPlayer();
    expect(miniPlayerSnapshot().dismissed).toBe(true);

    showMiniPlayer();
    expect(miniPlayerSnapshot()).toMatchObject({ dismissed: false, stopOnClose: false });
  });

  it("writes the switches and position to storage", () => {
    setMiniVisualizer(false);
    setMiniStopOnClose(false);
    moveMiniPlayer(120, 240);

    const stored = JSON.parse(window.localStorage.getItem("vangogh.mini-player") ?? "{}") as {
      visualizer?: boolean;
      stopOnClose?: boolean;
    };
    expect(stored.visualizer).toBe(false);
    expect(stored.stopOnClose).toBe(false);
    expect(miniPlayerSnapshot()).toMatchObject({ x: 120, y: 240 });
  });

  it("brings the window back for a different track only", () => {
    noteMiniTrack("a");
    dismissMiniPlayer();
    noteMiniTrack("a");
    expect(miniPlayerSnapshot().dismissed).toBe(true);

    noteMiniTrack("b");
    expect(miniPlayerSnapshot().dismissed).toBe(false);
  });
});

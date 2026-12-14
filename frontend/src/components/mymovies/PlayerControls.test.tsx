import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PlayerControls } from "./PlayerControls";
import type { SeekStep } from "../../lib/playerPrefs";
import type { VideoPlayerHandle } from "./VideoPlayer";

/**
 * The player strip is page chrome around Video.js, so the test drives it with a
 * stub handle the way the running player would answer. The step, auto-next and
 * volume are the page's state (`hooks/usePlayerPrefs`), so the strip reports a
 * choice and always paints the values it is given.
 */
function setup(step: SeekStep = 10, extras: {
  onAutoNextChange?: (on: boolean) => void;
  onVolumeChange?: (volume: number) => void;
  onPrevious?: () => void;
  onNext?: () => void;
} = {}) {
  const handle: VideoPlayerHandle = {
    seekBy: vi.fn(),
    seekTo: vi.fn(),
  };
  const onStepChange = vi.fn();
  const view = render(
    <PlayerControls
      player={{ current: handle }}
      label="Andor"
      step={step}
      onStepChange={onStepChange}
      autoNext
      volume={0.8}
      {...extras}
    />
  );
  return { ...view, handle, onStepChange, extras };
}

describe("PlayerControls", () => {
  afterEach(() => cleanup());

  it("seeks back and forward by the page's step", () => {
    const { handle } = setup();

    fireEvent.click(screen.getByLabelText("Back 10 seconds"));
    expect(handle.seekBy).toHaveBeenLastCalledWith(-10);

    fireEvent.click(screen.getByLabelText("Forward 10 seconds"));
    expect(handle.seekBy).toHaveBeenLastCalledWith(10);
  });

  it("paints another step and reports the choice to the page", () => {
    const { onStepChange } = setup(10);

    fireEvent.change(screen.getByLabelText("Seek step"), { target: { value: "30" } });
    expect(onStepChange).toHaveBeenCalledWith(30);

    cleanup();
    const wider = setup(30);
    fireEvent.click(screen.getByLabelText("Back 30 seconds"));
    expect(wider.handle.seekBy).toHaveBeenLastCalledWith(-30);
  });

  it("survives a player that is not mounted yet", () => {
    render(
      <PlayerControls
        player={{ current: null }}
        label="Andor"
        step={10}
        onStepChange={vi.fn()}
      />
    );
    expect(() => fireEvent.click(screen.getByLabelText("Forward 10 seconds"))).not.toThrow();
  });

  it("reports the auto-next and volume choices", () => {
    const onAutoNextChange = vi.fn();
    const onVolumeChange = vi.fn();
    const { container } = setup(10, { onAutoNextChange, onVolumeChange });

    fireEvent.click(screen.getByRole("checkbox", { name: "Auto-play next" }));
    expect(onAutoNextChange).toHaveBeenLastCalledWith(false);

    const slider = container.querySelector<HTMLInputElement>('[data-action="player-volume"]');
    expect(slider?.value).toBe("80");
    fireEvent.change(slider as HTMLInputElement, { target: { value: "35" } });
    expect(onVolumeChange).toHaveBeenLastCalledWith(0.35);
  });

  it("moves between episodes and disables the end of the rail", () => {
    const onPrevious = vi.fn();
    const onNext = vi.fn();
    setup(10, { onPrevious });

    fireEvent.click(screen.getByLabelText("Previous episode"));
    expect(onPrevious).toHaveBeenCalledTimes(1);
    // No handler is passed for the next episode, so its button is disabled.
    expect(screen.getByLabelText("Next episode").hasAttribute("disabled")).toBe(true);

    cleanup();
    setup(10, { onNext });
    fireEvent.click(screen.getByLabelText("Next episode"));
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});

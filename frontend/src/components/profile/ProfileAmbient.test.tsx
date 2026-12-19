import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { BannerTint } from "./bannerAmbient";
import { ProfileAmbient } from "./ProfileAmbient";

afterEach(cleanup);

const blue: BannerTint = {
  wash: "data:image/jpeg;base64,AAA",
  tint: "#6c9dff",
  deep: "#0d1630",
  border: "rgba(108, 157, 255, 0.42)",
  glow: "rgba(108, 157, 255, 0.2)",
};

const warm: BannerTint = {
  wash: "data:image/jpeg;base64,BBB",
  tint: "#ffb86c",
  deep: "#2a1a10",
  border: "rgba(255, 184, 108, 0.42)",
  glow: "rgba(255, 184, 108, 0.2)",
};

describe("ProfileAmbient", () => {
  it("renders nothing without a sampled tint", () => {
    const { container } = render(<ProfileAmbient tint={null} previous={blue} />);
    expect(container.querySelector(".profile-ambient")).toBeNull();
  });

  it("paints the wash, glow and scrim from the sampled tint", () => {
    const { container } = render(<ProfileAmbient tint={blue} />);
    const layer = container.querySelector<HTMLElement>(".profile-ambient-layer");
    expect(layer).not.toBeNull();
    expect(layer!.style.getPropertyValue("--profile-ambient-deep")).toBe(blue.deep);
    expect(layer!.style.getPropertyValue("--profile-ambient-tint")).toBe(blue.tint);
    expect(layer!.classList.contains("profile-ambient-layer-current")).toBe(true);
    const wash = container.querySelector<HTMLElement>(".profile-ambient-wash");
    expect(wash?.style.backgroundImage).toContain(blue.wash);
    expect(container.querySelector(".profile-ambient-scrim")).not.toBeNull();
  });

  it("keeps the previous layer under a new one so samples cross-fade", () => {
    const { container, rerender } = render(<ProfileAmbient tint={blue} />);
    rerender(<ProfileAmbient tint={warm} previous={blue} />);
    const layers = container.querySelectorAll<HTMLElement>(".profile-ambient-layer");
    expect(layers).toHaveLength(2);
    expect(layers[0]!.style.getPropertyValue("--profile-ambient-deep")).toBe(blue.deep);
    expect(layers[0]!.classList.contains("profile-ambient-layer-current")).toBe(false);
    expect(layers[1]!.style.getPropertyValue("--profile-ambient-deep")).toBe(warm.deep);
    expect(layers[1]!.classList.contains("profile-ambient-layer-current")).toBe(true);
  });

  it("does not double up identical samples", () => {
    const { container } = render(<ProfileAmbient tint={blue} previous={{ ...blue }} />);
    expect(container.querySelectorAll(".profile-ambient-layer")).toHaveLength(1);
  });

  it("clears the wash when the banner is removed", () => {
    const { container, rerender } = render(<ProfileAmbient tint={blue} />);
    rerender(<ProfileAmbient tint={null} previous={blue} />);
    expect(container.querySelector(".profile-ambient")).toBeNull();
  });
});

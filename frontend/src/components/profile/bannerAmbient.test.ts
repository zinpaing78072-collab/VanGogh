import { describe, expect, it } from "vitest";
import { sampleVideoBanner, toneFromPixels } from "./bannerAmbient";

function pixels(colors: [number, number, number, number?][]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(colors.length * 4);
  colors.forEach(([r, g, b, a = 255], index) => {
    data[index * 4] = r;
    data[index * 4 + 1] = g;
    data[index * 4 + 2] = b;
    data[index * 4 + 3] = a;
  });
  return data;
}

function channels(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

describe("banner ambient tone", () => {
  it("returns null when there are no opaque visible pixels", () => {
    expect(toneFromPixels(new Uint8ClampedArray(0))).toBeNull();
    expect(toneFromPixels(pixels([[10, 10, 10, 255], [200, 100, 50, 0]]))).toBeNull();
  });

  it("favours the saturated colour over grey haze", () => {
    const grey: [number, number, number] = [128, 128, 128];
    const sky: [number, number, number] = [24, 96, 224];
    const data = pixels([
      ...Array.from({ length: 120 }, () => grey),
      ...Array.from({ length: 40 }, () => sky),
    ]);
    const tone = toneFromPixels(data);
    expect(tone).not.toBeNull();
    const [tr, tg, tb] = channels(tone!.tint);
    expect(tb).toBeGreaterThan(tr + 40);
    expect(tb).toBeGreaterThanOrEqual(tg);
    expect(tone!.border).toContain("rgba(");
    expect(tone!.glow).toContain("rgba(");
  });

  it("clamps a white banner to a dark base and a legible accent", () => {
    const data = pixels(Array.from({ length: 64 }, () => [255, 255, 255] as [number, number, number]));
    const tone = toneFromPixels(data);
    expect(tone).not.toBeNull();
    const [dr, dg, db] = channels(tone!.deep);
    expect(Math.max(dr, dg, db)).toBeLessThan(70);
    const [tr, tg, tb] = channels(tone!.tint);
    const brightest = Math.max(tr, tg, tb);
    expect(brightest).toBeGreaterThan(160);
    expect(brightest).toBeLessThan(220);
  });

  it("does not sample a clip before its first frame is ready", () => {
    expect(sampleVideoBanner(null)).toBeNull();
    const fake = { readyState: 0, videoWidth: 0, videoHeight: 0 } as unknown as HTMLVideoElement;
    expect(sampleVideoBanner(fake)).toBeNull();
  });
});

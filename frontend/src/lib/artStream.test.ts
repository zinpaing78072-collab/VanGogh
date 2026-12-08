import { describe, expect, it, vi } from "vitest";
import { ART_RETRY_DELAY_MS, artRetryDelay, streamArt } from "./artStream";
import type { ArtStreamOptions } from "./artStream";

function setup(overrides: Partial<ArtStreamOptions> = {}) {
  const waits: number[] = [];
  const options = {
    arm: vi.fn(async () => 2),
    poll: vi.fn(async () => -1),
    stale: () => false,
    pollMs: 0,
    wait: async (attempt: number) => {
      waits.push(attempt);
    },
    ...overrides,
  } satisfies ArtStreamOptions;
  return { options, waits };
}

describe("streamArt", () => {
  it("stops when the arm finds nothing to fetch", async () => {
    const { options } = setup({ arm: vi.fn(async () => -1) });

    await streamArt(options);

    expect(options.arm).toHaveBeenCalledTimes(1);
    expect(options.poll).not.toHaveBeenCalled();
  });

  it("drains until the poll reports the stream finished", async () => {
    const polls = [2, 1, -1];
    const { options } = setup({
      poll: vi.fn(async () => polls.shift() ?? -1),
      missing: () => false,
    });

    await streamArt(options);

    expect(options.poll).toHaveBeenCalledTimes(3);
    expect(options.arm).toHaveBeenCalledTimes(1);
  });

  it("re-arms while a card is still blank, up to the retry budget", async () => {
    const { options, waits } = setup({ missing: () => true });

    await streamArt(options);

    expect(options.arm).toHaveBeenCalledTimes(3);
    expect(options.poll).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([0, 1]);
  });

  it("stops early once every card has artwork", async () => {
    const { options, waits } = setup({ missing: () => false });

    await streamArt(options);

    expect(options.arm).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });

  it("makes no extra attempt when the retry budget is spent", async () => {
    const { options } = setup({ missing: () => true, retries: 0 });

    await streamArt(options);

    expect(options.arm).toHaveBeenCalledTimes(1);
  });

  it("does not poll once the surface is stale, and does not retry", async () => {
    const { options, waits } = setup({ stale: () => true, missing: () => true });

    await streamArt(options);

    expect(options.arm).toHaveBeenCalledTimes(1);
    expect(options.poll).not.toHaveBeenCalled();
    expect(waits).toEqual([]);
  });

  it("stops retrying when a newer stream takes over during the backoff", async () => {
    let stale = false;
    const { options } = setup({
      stale: () => stale,
      missing: () => true,
      wait: async () => {
        stale = true;
      },
    });

    await streamArt(options);

    expect(options.arm).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when the bridge is gone", async () => {
    const { options } = setup({
      arm: vi.fn(async () => {
        throw new Error("no bridge");
      }),
    });

    await expect(streamArt(options)).resolves.toBeUndefined();
    expect(options.poll).not.toHaveBeenCalled();
  });

  it("stays quiet when the stream dies mid-drain", async () => {
    const { options } = setup({
      poll: vi.fn(async () => {
        throw new Error("gone");
      }),
    });

    await expect(streamArt(options)).resolves.toBeUndefined();
    expect(options.arm).toHaveBeenCalledTimes(1);
  });
});

describe("artRetryDelay", () => {
  it("doubles the wait for every attempt", () => {
    expect(artRetryDelay(0)).toBe(ART_RETRY_DELAY_MS);
    expect(artRetryDelay(1)).toBe(ART_RETRY_DELAY_MS * 2);
    expect(artRetryDelay(2)).toBe(ART_RETRY_DELAY_MS * 4);
  });
});

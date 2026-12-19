import { beforeEach, describe, expect, it, vi } from "vitest";

const { state, FakeContext } = vi.hoisted(() => {
  class FakeNode {
    readonly context: FakeContext;
    readonly targets = new Set<FakeNode>();

    constructor(context: FakeContext) {
      this.context = context;
    }

    connect(target: FakeNode): void {
      if (target.context !== this.context) {
        throw new DOMException("Cross-context connect", "InvalidAccessError");
      }
      this.targets.add(target);
    }

    disconnect(): void {
      this.targets.clear();
    }
  }

  class FakeGain extends FakeNode {
    readonly gain = {
      value: 1,
      setValueAtTime: () => undefined,
      setTargetAtTime: () => undefined,
    };
  }

  class FakeFilter extends FakeNode {
    type = "peaking";
    readonly frequency = { value: 0 };
    readonly Q = { value: 0 };
    readonly gain = {
      value: 0,
      setTargetAtTime: () => undefined,
    };
  }

  class FakeAnalyser extends FakeNode {
    fftSize = 2048;
    smoothingTimeConstant = 0.8;
    minDecibels = -92;
    maxDecibels = -12;
    get frequencyBinCount(): number {
      return this.fftSize / 2;
    }
  }

  class FakeSource extends FakeNode {}

  class FakeContext {
    readonly destination = new FakeNode(this);

    createGain(): FakeGain {
      return new FakeGain(this);
    }

    createAnalyser(): FakeAnalyser {
      return new FakeAnalyser(this);
    }

    createBiquadFilter(): FakeFilter {
      return new FakeFilter(this);
    }

    createMediaElementSource(): FakeSource {
      return new FakeSource(this);
    }
  }

  const state = {
    ctx: null as FakeContext | null,
    masterGain: null as FakeGain | null,
    volume: vi.fn(() => {
      if (!state.ctx) {
        state.ctx = new FakeContext();
        state.masterGain = state.ctx.createGain();
        state.masterGain.connect(state.ctx.destination);
      }
      return 1;
    }),
  };

  return { state, FakeContext, FakeNode };
});

vi.mock("howler", () => ({ Howler: state }));

interface NodeLike {
  context: unknown;
  targets: Set<NodeLike>;
}

const nodeOf = (value: unknown): NodeLike => value as unknown as NodeLike;

beforeEach(() => {
  vi.resetModules();
  state.ctx = null;
  state.masterGain = null;
  state.volume.mockClear();
});

describe("shared audio graph", () => {
  it("wires master through the analyser to the destination", async () => {
    const { ensureAnalyser } = await import("./audioGraph");

    const analyser = ensureAnalyser();

    expect(analyser).not.toBeNull();
    expect((state.masterGain?.targets as Set<NodeLike>).has(nodeOf(analyser))).toBe(true);
    expect(nodeOf(analyser).targets.has(nodeOf(state.ctx?.destination))).toBe(true);
  });

  it("rebuilds the chain when Howler replaces its AudioContext", async () => {
    const { applyEq, ensureAnalyser } = await import("./audioGraph");
    const first = ensureAnalyser();
    expect(first).not.toBeNull();

    // Howler.unload() + setupAudioContext(): a fresh context and master gain.
    const next = new FakeContext();
    state.ctx = next;
    state.masterGain = next.createGain();
    state.masterGain.connect(next.destination);

    const second = ensureAnalyser();

    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    expect(nodeOf(second).context).toBe(next);
    expect(() => applyEq(true, [3, -1, 0, 2, 4])).not.toThrow();
    expect(state.masterGain.targets.size).toBe(1);
    expect(nodeOf(second).targets.has(nodeOf(next.destination))).toBe(true);
  });
});

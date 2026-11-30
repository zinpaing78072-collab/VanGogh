const BANDS = [60, 240, 1000, 4000, 12000];

export const EQ_PRESETS = {
  Flat: [0, 0, 0, 0, 0],
  Bass: [7, 4, 0, -1, 1],
  Vocal: [-2, 1, 5, 3, 0],
  Treble: [-1, 0, 1, 5, 6],
  LateNight: [4, 2, 0, 3, -3]
};

/**
 * Five-band peaking EQ inserted between the player's input node and analyser.
 * Works for both Howler's master gain and a MediaElementAudioSourceNode.
 */
export class Equalizer {
  constructor(player) {
    this.player = player;
    this.ctx = player.ctx;
    this.filters = BANDS.map((frequency) => {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = frequency;
      filter.Q.value = 1.1;
      filter.gain.value = 0;
      return filter;
    });
    this.gains = [...EQ_PRESETS.Flat];
    this.preset = 'Flat';
    this.enabled = false;
    this.attach();
  }

  attach() {
    const input = this.player.inputNode;
    const analyser = this.player.analyser;
    if (!input || !analyser) return;

    // Disconnect only the analyser/destination legs. Butterchurn may also be
    // attached to the input node and must survive the EQ rewire.
    try { input.disconnect(analyser); } catch { /* no previous connection */ }
    try { input.disconnect(this.ctx.destination); } catch { /* no previous connection */ }
    try { analyser.disconnect(this.ctx.destination); } catch { /* no previous connection */ }
    this.filters.forEach((filter) => { try { filter.disconnect(); } catch { /* no-op */ } });

    let node = input;
    this.filters.forEach((filter) => { node.connect(filter); node = filter; });
    node.connect(analyser);
    analyser.connect(this.ctx.destination);
    this.enabled = true;
  }

  bypass() {
    const input = this.player.inputNode;
    const analyser = this.player.analyser;
    if (!input || !analyser) return;

    try { input.disconnect(analyser); } catch { /* no-op */ }
    this.filters.forEach((filter) => { try { filter.disconnect(); } catch { /* no-op */ } });
    input.connect(analyser);
    try { analyser.disconnect(this.ctx.destination); } catch { /* no-op */ }
    analyser.connect(this.ctx.destination);
    this.enabled = false;
  }

  setEnabled(enabled) {
    if (enabled) this.attach();
    else this.bypass();
  }

  setBand(index, db) {
    const i = Math.max(0, Math.min(this.filters.length - 1, index));
    const value = Math.max(-12, Math.min(12, Number(db) || 0));
    this.gains[i] = value;
    this.preset = 'Custom';
    this.filters[i].gain.setTargetAtTime(value, this.ctx.currentTime, 0.03);
  }

  setPreset(name) {
    const values = EQ_PRESETS[name];
    if (!values) return false;
    this.preset = name;
    this.gains = [...values];
    this.filters.forEach((filter, index) => {
      filter.gain.setTargetAtTime(values[index], this.ctx.currentTime, 0.03);
    });
    return true;
  }

  serialize() {
    return { enabled: this.enabled, preset: this.preset, gains: this.gains };
  }

  restore(state = {}) {
    if (Array.isArray(state.gains)) {
      this.gains = state.gains.slice(0, BANDS.length);
      while (this.gains.length < BANDS.length) this.gains.push(0);
      this.filters.forEach((filter, index) => { filter.gain.value = this.gains[index]; });
    }
    if (state.preset) this.preset = state.preset;
    this.setEnabled(state.enabled !== false);
  }
}

export { BANDS as EQ_BANDS };

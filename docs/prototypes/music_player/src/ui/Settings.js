import { EQ_BANDS, EQ_PRESETS } from '../audio/Equalizer.js';
import { escapeHtml } from '../utils.js';

const LABELS = ['60 Hz', '240 Hz', '1 kHz', '4 kHz', '12 kHz'];
const NAMES = ['Sub', 'Low', 'Mid', 'Presence', 'Air'];

/** Settings drawer: equalizer, JSON I/O, vendor status and shortcut reference. */
export class Settings {
  constructor(root, handlers) {
    this.root = root;
    this.handlers = handlers;
    this.buildEq();
    this.bind();
  }

  buildEq() {
    const host = this.root.querySelector('#eq-sliders');
    if (!host) return;
    host.innerHTML = EQ_BANDS.map((_, index) => `
      <label class="eq-band">
        <span>${LABELS[index]}</span>
        <input type="range" min="-12" max="12" step="1" value="0" data-band="${index}" aria-label="${NAMES[index]} gain">
        <output data-output="${index}">0 dB</output>
      </label>`).join('');
  }

  bind() {
    const on = (selector, event, handler) => this.root.querySelector(selector)?.addEventListener(event, handler);

    on('#close-settings', 'click', () => this.close());
    on('#eq-enabled', 'change', (event) => this.handlers.onEqEnabled?.(event.target.checked));
    on('#eq-preset', 'change', (event) => this.handlers.onEqPreset?.(event.target.value));
    on('#export-json', 'click', () => this.handlers.onExport?.());
    on('#import-json', 'click', () => this.handlers.onImport?.());

    this.root.querySelectorAll('[data-band]').forEach((slider) => {
      slider.addEventListener('input', () => {
        const index = Number(slider.dataset.band);
        const value = Number(slider.value);
        const output = this.root.querySelector(`[data-output="${index}"]`);
        if (output) output.textContent = `${value > 0 ? '+' : ''}${value} dB`;
        this.handlers.onEqBand?.(index, value);
      });
    });
  }

  open() { this.root.hidden = false; }

  close() { this.root.hidden = true; }

  toggle() {
    this.root.hidden = !this.root.hidden;
    return !this.root.hidden;
  }

  isOpen() { return !this.root.hidden; }

  setEq(state = {}) {
    const enabled = this.root.querySelector('#eq-enabled');
    if (enabled) enabled.checked = state.enabled !== false;
    const preset = this.root.querySelector('#eq-preset');
    if (preset) preset.value = Object.keys(EQ_PRESETS).includes(state.preset) ? state.preset : 'Custom';
    const gains = Array.isArray(state.gains) ? state.gains : Object.values(EQ_PRESETS.Flat);
    this.root.querySelectorAll('[data-band]').forEach((slider) => {
      const index = Number(slider.dataset.band);
      const value = gains[index] ?? 0;
      slider.value = String(value);
      const output = this.root.querySelector(`[data-output="${index}"]`);
      if (output) output.textContent = `${value > 0 ? '+' : ''}${value} dB`;
    });
  }

  setVendorStatus(status) {
    const list = this.root.querySelector('#vendor-list');
    const line = document.querySelector('#vendor-line');
    if (!list) return;
    const labels = {
      gsap: 'GSAP transitions',
      three: 'Three.js scene',
      wavesurfer: 'WaveSurfer waveform',
      howler: 'Howler playback',
      jsmediatags: 'Metadata reader',
      butterchurn: 'Butterchurn MilkDrop',
      butterchurnPresets: 'MilkDrop presets'
    };
    list.innerHTML = Object.entries(status).map(([key, value]) => `
      <li><span>${escapeHtml(labels[key] || key)}</span>
        <span class="${value === 'ready' ? 'ready' : value === 'idle' ? '' : 'fallback'}">${escapeHtml(value)}</span></li>`).join('');
    if (line) {
      const ready = Object.values(status).filter((value) => value === 'ready').length;
      line.textContent = `${ready}/${Object.keys(status).length} enhancers loaded · native fallbacks active`;
    }
  }
}

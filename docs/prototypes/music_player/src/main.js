import { loadVendors, getVendorStatus } from './vendor.js';
import { AudioPlayer } from './audio/AudioPlayer.js';
import { AudioAnalyzer } from './audio/AudioAnalyzer.js';
import { Equalizer } from './audio/Equalizer.js';
import { Playlist } from './audio/Playlist.js';
import { MusicLibrary } from './library/MusicLibrary.js';
import { AlbumArt } from './library/AlbumArt.js';
import { VisualizerManager } from './visualizer/VisualizerManager.js';
import { Sidebar } from './ui/Sidebar.js';
import { Settings } from './ui/Settings.js';
import { PlayerController } from './ui/PlayerController.js';

const DESIGN_IDS = ['starry', 'liquidneon', 'darkplatinum'];

async function boot() {
  const vendors = await loadVendors([
    'gsap', 'three', 'wavesurfer', 'howler', 'musicmetadata', 'jsmediatags', 'butterchurn', 'butterchurnPresets'
  ]);

  const library = new MusicLibrary();
  // Prefer music-metadata (Borewit/music-metadata); keep jsmediatags + local
  // ID3 fallbacks inside readMetadata for offline / CDN-unavailable cases.
  library.setMetadataReader(vendors.musicmetadata || vendors.jsmediatags);

  const queryDesign = new URLSearchParams(location.search).get('design');
  if (DESIGN_IDS.includes(queryDesign)) library.settings.design = queryDesign;

  const player = new AudioPlayer();
  await player.init(vendors);
  player.setVolume(library.settings.volume ?? 0.8);
  player.setRate(library.settings.rate ?? 1);

  const analyzer = new AudioAnalyzer(player);
  const equalizer = new Equalizer(player);
  if (library.eqState) equalizer.restore(library.eqState);

  const playlist = new Playlist(library.tracks);
  playlist.setShuffle(library.settings.shuffle || false);
  playlist.setRepeat(library.settings.repeat || 'all');

  const albumArt = new AlbumArt();
  const hudBar = document.getElementById('hud-bar');
  const hudReadout = document.getElementById('hud-readout');

  const visualizer = new VisualizerManager({
    canvas: document.getElementById('viz-canvas'),
    wrapper: document.getElementById('viz-wrap'),
    wavesurferHost: document.getElementById('wavesurfer-host'),
    threeHost: document.getElementById('three-host'),
    analyzer,
    player,
    albumArt,
    palette: {
      accent: '#D8A931',
      focus: '#7FA6C9',
      text: '#ffffff',
      bg: '#101B2D'
    },
    vendors,
    mode: library.settings.visualizer || 'spectrum',
    onMeter: (data) => {
      if (hudBar) hudBar.style.width = `${Math.round(Math.min(1, data.energy * 2.4) * 100)}%`;
      if (hudReadout) {
        hudReadout.textContent = `B ${data.bass.toFixed(2)} · M ${data.mid.toFixed(2)} · T ${data.treble.toFixed(2)}`;
      }
    }
  });
  await visualizer.init();

  const controller = new PlayerController({
    library,
    playlist,
    player,
    analyzer,
    visualizer,
    albumArt,
    eq: equalizer
  });

  controller.sidebar = new Sidebar(document.getElementById('sidebar'), {
    initialCollapsed: Boolean(library.settings.sidebarCollapsed),
    onView: (view) => controller.setView(view),
    onImportFiles: () => document.getElementById('file-input').click(),
    onPathsModal: () => controller.showPathsModal(),
    onOpenPaths: () => controller.openSavedPaths(),
    onSettings: () => {
      controller.settings.open();
      controller.el.eqBtn.setAttribute('aria-expanded', 'true');
    },
    onToggleRail: () => controller.toggleSidebar(),
    onTrackSelect: (id) => controller.playTrackById(id)
  });

  controller.settings = new Settings(document.getElementById('settings-drawer'), {
    onEqEnabled: (enabled) => controller.setEqEnabled(enabled),
    onEqPreset: (name) => controller.setEqPreset(name),
    onEqBand: (index, db) => controller.setEqBand(index, db),
    onExport: () => {
      library.exportJSON();
      controller.toast('Library JSON exported');
    },
    onImport: () => document.getElementById('json-input').click()
  });

  controller.init();
  controller.setVendorStatus(getVendorStatus());

  // Handy for poking at the prototype from DevTools.
  window.VG_MUSIC = { library, playlist, player, analyzer, equalizer, albumArt, visualizer, controller, vendors };
  document.body.dataset.ready = 'true';
}

boot().catch((error) => {
  console.error('[music-player] boot failed', error);
  const status = document.getElementById('viz-status');
  if (status) status.textContent = `Boot failed: ${error.message}`;
  const toast = document.getElementById('toast');
  if (toast) {
    toast.textContent = `Could not start the player: ${error.message}`;
    toast.classList.add('is-visible');
  }
});

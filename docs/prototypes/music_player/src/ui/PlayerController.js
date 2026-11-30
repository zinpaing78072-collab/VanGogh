import { VISUALIZER_MODES } from '../visualizer/VisualizerManager.js';
import { SORT_OPTIONS } from '../library/MusicLibrary.js';
import {
  fmtTime, fmtDate, extensionOf, escapeHtml, debounce,
  audioFilesFromDataTransfer, pathsFromDataTransfer, fileNameFromPath
} from '../utils.js';

const VIEW_TITLES = { now: 'Now playing', library: 'All tracks', paths: 'Saved paths' };

/** Glue between the audio core, library, visualizer and the DOM shell. */
export class PlayerController {
  constructor(deps) {
    Object.assign(this, deps);
    this.el = {};
    this.currentView = 'now';
    this.suppressSelect = false;
    this.seeking = false;
    this.toastTimer = null;
    this.loadedTrackId = null;
    this.scanProgressHideTimer = null;
    this.scanProgressTotal = 0;
    this.onLibrarySearch = debounce(() => this.renderLibrary(), 140);
  }

  $ = (id) => document.getElementById(id);

  init() {
    this.cacheDom();
    this.buildModes();
    this.buildSort();
    this.bindPlayer();
    this.bindPlaylist();
    this.bindLibrary();
    this.bindControls();
    this.bindOverlays();
    this.bindKeyboard();
    this.bindDragDrop();

    this.applyDesign(this.library.settings.design || 'starry', false);
    this.el.volume.value = String(Math.round(this.player.volume * 100));
    this.el.rate.value = String(this.player.rate);
    this.el.hudToggle.checked = this.library.settings.hud !== false;
    this.el.vizHud.classList.toggle('is-hidden', !this.el.hudToggle.checked);
    this.syncPlaylist(false);
    this.loadCurrent(false);
    this.setView('now');
    this.settings?.setEq(this.eq.serialize());
  }

  cacheDom() {
    const ids = {
      nowArt: 'now-art', nowSource: 'now-source', nowTitle: 'now-title', nowArtist: 'now-artist',
      nowAlbum: 'now-album', nowGenre: 'now-genre', nowYear: 'now-year', nowFormat: 'now-format',
      modeTabs: 'mode-tabs', presetSelect: 'preset-select', vizWrap: 'viz-wrap', vizHud: 'viz-hud',
      hudMode: 'hud-mode', hudBar: 'hud-bar', hudReadout: 'hud-readout', vizStatus: 'viz-status',
      hudToggle: 'hud-toggle', librarySearch: 'library-search', trackTable: 'track-table',
      sortBy: 'sort-by', sortDir: 'sort-dir',
      pathsList: 'paths-list', playlistMini: 'playlist-mini', viewTitle: 'view-title',
      fileInput: 'file-input', folderInput: 'folder-input', jsonInput: 'json-input',
      pathsModal: 'paths-modal', pathsInput: 'paths-input', toast: 'toast', dropOverlay: 'drop-overlay',
      scanProgress: 'scan-progress', scanProgressLabel: 'scan-progress-label',
      scanProgressCount: 'scan-progress-count', scanProgressTrack: 'scan-progress-track',
      scanProgressBar: 'scan-progress-bar', scanProgressCurrent: 'scan-progress-current',
      playBtn: 'play-btn', prevBtn: 'prev-btn', nextBtn: 'next-btn', stopBtn: 'stop-btn',
      shuffleBtn: 'shuffle-btn', repeatBtn: 'repeat-btn', seek: 'seek', timeCurrent: 'time-current',
      timeTotal: 'time-total', volume: 'volume', rate: 'rate', eqBtn: 'eq-btn',
      fullscreenBtn: 'fullscreen-btn', dockArt: 'dock-art', dockTitle: 'dock-title',
      dockArtist: 'dock-artist', viewNow: 'view-now', viewLibrary: 'view-library', viewPaths: 'view-paths'
    };
    this.el.dockTrack = document.querySelector('.dock-track');
    Object.entries(ids).forEach(([key, id]) => { this.el[key] = this.$(id); });
  }

  palette() {
    const style = getComputedStyle(document.documentElement);
    const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
    return {
      accent: read('--accent', '#D8A931'),
      focus: read('--focus', '#7FA6C9'),
      text: read('--text', '#ffffff'),
      bg: read('--bg', '#101B2D'),
      panel: read('--panel', '#0b0b12')
    };
  }

  applyDesign(design, save = true) {
    document.documentElement.dataset.design = design;
    document.querySelectorAll('.design-btn').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.design === design);
    });
    this.visualizer.refreshPalette(this.palette());
    this.library.settings.design = design;
    if (save) this.saveSettings();
  }

  saveSettings() {
    Object.assign(this.library.settings, {
      volume: this.player.volume,
      rate: this.player.rate,
      shuffle: this.playlist.shuffle,
      repeat: this.playlist.repeat,
      visualizer: this.visualizer.mode,
      hud: this.el.hudToggle?.checked !== false
    });
    this.library.eqState = this.eq.serialize();
    this.library.save();
  }

  /* ---------------------------------------------------------------- binding */

  buildModes() {
    this.el.modeTabs.innerHTML = VISUALIZER_MODES.map((mode) => `
      <button class="mode-tab" data-mode="${mode.id}" aria-pressed="false" title="${mode.hint}">
        <strong>${mode.label}</strong><small>${mode.hint}</small>
      </button>`).join('');
    this.el.modeTabs.addEventListener('click', (event) => {
      const button = event.target.closest('[data-mode]');
      if (button) this.setVisualizerMode(button.dataset.mode);
    });
    this.updateModeTabs();
    this.populatePresets();
  }

  populatePresets() {
    const names = this.visualizer.getPresets();
    if (!names.length) return;
    const current = this.visualizer.presetName;
    if (current && !names.includes(current)) names.unshift(current);
    this.el.presetSelect.innerHTML = names.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    this.el.presetSelect.value = current || names[0];
  }

  buildSort() {
    if (!this.el.sortBy || !this.el.sortDir) return;
    this.el.sortBy.innerHTML = SORT_OPTIONS
      .map((option) => `<option value="${option.id}">${option.label}</option>`).join('');
    this.el.sortBy.value = this.library.settings.sortBy || 'date-added';
    this.updateSortButton();

    this.el.sortBy.addEventListener('change', () => {
      this.library.setSort(this.el.sortBy.value, this.library.settings.sortDir);
      this.syncPlaylist(false);
    });
    this.el.sortDir.addEventListener('click', () => {
      const next = this.library.settings.sortDir === 'asc' ? 'desc' : 'asc';
      this.library.setSort(this.library.settings.sortBy, next);
      this.updateSortButton();
      this.syncPlaylist(false);
    });
  }

  updateSortButton() {
    if (!this.el.sortDir) return;
    const descending = this.library.settings.sortDir !== 'asc';
    this.el.sortDir.textContent = descending ? '↓' : '↑';
    const label = SORT_OPTIONS.find((option) => option.id === this.library.settings.sortBy)?.label || 'Date added';
    const direction = descending ? 'descending' : 'ascending';
    this.el.sortDir.setAttribute('aria-label', `Sort ${label} ${direction}`);
    this.el.sortDir.title = `${label} · ${direction}`;
  }

  bindPlayer() {
    const player = this.player;
    player.addEventListener('track', (event) => {
      this.loadedTrackId = event.detail.track?.id || null;
      this.renderNow(event.detail.track);
      this.updateTime(0, player.duration());
    });
    ['play', 'pause', 'stop'].forEach((type) => {
      player.addEventListener(type, () => this.updateTransport());
    });
    player.addEventListener('time', (event) => {
      if (!this.seeking) this.updateTime(event.detail.time, player.duration());
    });
    player.addEventListener('duration', (event) => this.updateTime(player.currentTime(), event.detail.duration));
    player.addEventListener('volume', () => { this.el.volume.value = String(Math.round(player.volume * 100)); });
    player.addEventListener('rate', () => { this.el.rate.value = String(player.rate); });
    player.addEventListener('error', (event) => this.toast(event.detail.message || 'Playback error'));
    player.addEventListener('ended', () => this.advance());
  }

  bindPlaylist() {
    this.playlist.addEventListener('change', () => this.renderAll());
    this.playlist.addEventListener('select', () => {
      if (this.suppressSelect) return;
      this.loadCurrent(true);
    });
    this.playlist.addEventListener('mode', () => {
      this.updateTransport();
      this.saveSettings();
    });
  }

  bindLibrary() {
    this.library.addEventListener('change', () => this.renderAll());
  }

  bindControls() {
    this.el.playBtn.addEventListener('click', () => { this.loadCurrent(false); this.player.toggle(); });
    this.el.prevBtn.addEventListener('click', () => this.playlist.prev());
    this.el.nextBtn.addEventListener('click', () => this.playlist.next());
    this.el.stopBtn.addEventListener('click', () => this.player.stop());
    this.el.shuffleBtn.addEventListener('click', () => this.playlist.setShuffle(!this.playlist.shuffle));
    this.el.repeatBtn.addEventListener('click', () => this.playlist.cycleRepeat());

    this.el.seek.addEventListener('pointerdown', () => { this.seeking = true; });
    this.el.seek.addEventListener('input', () => {
      const ratio = Number(this.el.seek.value) / 1000;
      this.el.timeCurrent.textContent = fmtTime(ratio * this.player.duration());
    });
    const commitSeek = () => {
      // `change` and `pointerup` both fire; only commit once.
      if (!this.seeking) return;
      this.seeking = false;
      this.player.seekRatio(Number(this.el.seek.value) / 1000);
    };
    this.el.seek.addEventListener('change', commitSeek);
    this.el.seek.addEventListener('pointerup', commitSeek);

    this.el.volume.addEventListener('input', () => this.player.setVolume(Number(this.el.volume.value) / 100));
    this.el.volume.addEventListener('change', () => this.saveSettings());
    this.el.rate.addEventListener('change', () => { this.player.setRate(Number(this.el.rate.value)); this.saveSettings(); });

    this.el.eqBtn.addEventListener('click', () => {
      const open = this.settings?.toggle();
      this.el.eqBtn.setAttribute('aria-expanded', String(Boolean(open)));
    });
    this.el.fullscreenBtn.addEventListener('click', () => this.visualizer.toggleFullscreen());
    this.el.hudToggle.addEventListener('change', () => {
      this.el.vizHud.classList.toggle('is-hidden', !this.el.hudToggle.checked);
      this.saveSettings();
    });

    this.el.librarySearch.addEventListener('input', this.onLibrarySearch);

    this.el.trackTable.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      const row = event.target.closest('[data-track-id]');
      if (!row) return;
      const id = row.dataset.trackId;
      const action = button?.dataset.action || 'play';

      if (action === 'menu') {
        event.stopPropagation();
        const menu = button.parentElement?.querySelector('.row-menu-dropdown');
        const willOpen = menu?.hidden ?? true;
        // Close any other open row menus.
        this.el.trackTable.querySelectorAll('.row-menu-dropdown').forEach((node) => { node.hidden = true; });
        this.el.trackTable.querySelectorAll('.track-menu-btn').forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
        if (menu) menu.hidden = !willOpen;
        button.setAttribute('aria-expanded', String(willOpen));
        return;
      }

      if (action === 'play') this.playTrackById(id);
      else if (action === 'remove') {
        this.el.trackTable.querySelectorAll('.row-menu-dropdown').forEach((node) => { node.hidden = true; });
        this.library.removeTrack(id);
        if (this.loadedTrackId === id) this.player.stop();
        this.syncPlaylist(false);
      }
    });

    // Bottom-left song: jump to the Now playing view.
    this.el.dockTrack?.addEventListener('click', () => this.setView('now'));

    // Close any open row menu when clicking outside it.
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.row-menu')) return;
      this.el.trackTable?.querySelectorAll('.row-menu-dropdown').forEach((node) => { node.hidden = true; });
      this.el.trackTable?.querySelectorAll('.track-menu-btn').forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
    });

    this.$('restore-demos')?.addEventListener('click', () => {
      const count = this.library.restoreDemos();
      this.syncPlaylist(false);
      this.toast(count ? `Restored ${count} demo track${count > 1 ? 's' : ''}` : 'Demo tracks are already in the library');
    });
    this.$('clear-library')?.addEventListener('click', () => {
      if (!window.confirm('Clear all tracks and saved paths in this prototype?')) return;
      this.library.tracks = [];
      this.library.paths = [];
      this.library.save();
      this.player.stop();
      this.playlist.clear();
      this.loadedTrackId = null;
      this.renderAll();
      this.toast('Library cleared');
    });

    document.querySelectorAll('.design-btn').forEach((button) => {
      button.addEventListener('click', () => this.applyDesign(button.dataset.design));
    });
    this.el.presetSelect?.addEventListener('change', () => {
      this.visualizer.setPreset(this.el.presetSelect.value);
      this.toast(`MilkDrop preset: ${this.visualizer.presetName}`);
    });
  }

  bindOverlays() {
    // Sidebar actions are owned by Sidebar; only non-sidebar overlays live here.
    this.$('close-paths')?.addEventListener('click', () => { this.el.pathsModal.hidden = true; });
    this.$('cancel-paths')?.addEventListener('click', () => { this.el.pathsModal.hidden = true; });
    this.$('save-paths')?.addEventListener('click', () => this.savePaths());

    this.el.fileInput.addEventListener('change', async () => {
      await this.importFiles(Array.from(this.el.fileInput.files));
      this.el.fileInput.value = '';
    });
    // Fallback for drops that only carry a folder path: the browser cannot
    // open a disk path by string, so the picker supplies real File handles.
    this.el.folderInput?.addEventListener('change', async () => {
      await this.importFiles(Array.from(this.el.folderInput.files), {
        autoplay: false,
        verb: 'Scanned from folder'
      });
      this.el.folderInput.value = '';
      this.pendingFolderPath = '';
    });
    // If the picker is cancelled, clear any indeterminate scan progress.
    this.el.folderInput?.addEventListener('cancel', () => {
      this.finishScanProgress('Scan cancelled');
      this.pendingFolderPath = '';
    });
    this.el.jsonInput.addEventListener('change', async () => {
      const file = this.el.jsonInput.files?.[0];
      if (!file) return;
      try {
        await this.library.importJSON(file);
        this.syncPlaylist(false);
        this.toast('Library JSON imported');
      } catch (error) { this.toast(`Import failed: ${error.message}`); }
      this.el.jsonInput.value = '';
    });

    this.el.pathsList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-path-action]');
      if (!button) return;
      const id = button.dataset.pathId;
      if (button.dataset.pathAction === 'remove') {
        this.library.removePath(id);
        this.syncPlaylist(false);
      } else {
        this.openSavedPaths();
      }
    });
  }

  bindKeyboard() {
    document.addEventListener('keydown', (event) => {
      const tag = event.target.tagName;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || event.target.isContentEditable;
      if (event.key === 'Escape') {
        this.el.pathsModal.hidden = true;
        this.settings?.close();
        this.el.eqBtn?.setAttribute('aria-expanded', 'false');
        return;
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === ' ') { event.preventDefault(); this.loadCurrent(false); this.player.toggle(); }
      else if (key === ',') this.playlist.prev();
      else if (key === '.') this.playlist.next();
      else if (key === '0') this.player.stop();
      else if (key === 's') this.playlist.setShuffle(!this.playlist.shuffle);
      else if (key === 'r') this.playlist.cycleRepeat();
      else if (key === 'v') {
        const index = VISUALIZER_MODES.findIndex((mode) => mode.id === this.visualizer.mode);
        this.setVisualizerMode(VISUALIZER_MODES[(index + 1) % VISUALIZER_MODES.length].id);
      } else if (key === 'f') this.visualizer.toggleFullscreen();
      else if (key === '/') { event.preventDefault(); this.setView('library'); this.el.librarySearch.focus(); }
      else if (key === 'arrowup') { event.preventDefault(); this.player.setVolume(this.player.volume + 0.05); }
      else if (key === 'arrowdown') { event.preventDefault(); this.player.setVolume(this.player.volume - 0.05); }
      else if (key === 'arrowleft') { event.preventDefault(); this.player.seek(this.player.currentTime() - 5); }
      else if (key === 'arrowright') { event.preventDefault(); this.player.seek(this.player.currentTime() + 5); }
    });
  }

  bindDragDrop() {
    let depth = 0;
    window.addEventListener('dragenter', (event) => {
      event.preventDefault();
      depth += 1;
      this.el.dropOverlay.hidden = false;
    });
    window.addEventListener('dragover', (event) => event.preventDefault());
    window.addEventListener('dragleave', () => {
      depth -= 1;
      if (depth <= 0) { depth = 0; this.el.dropOverlay.hidden = true; }
    });
    window.addEventListener('drop', async (event) => {
      event.preventDefault();
      depth = 0;
      this.el.dropOverlay.hidden = true;
      try {
        const files = await audioFilesFromDataTransfer(event.dataTransfer);
        if (files.length) {
          await this.importFiles(files, { autoplay: false, verb: 'Scanned from folder' });
          return;
        }
        const paths = pathsFromDataTransfer(event.dataTransfer);
        if (paths.length) {
          await this.handleDroppedPaths(paths);
          return;
        }
        this.toast('Drop audio files, a folder, or a folder path to scan its subfolders');
      } catch (error) {
        this.toast(`Could not read dropped folder: ${error.message}`);
      }
    });
  }

  /* ---------------------------------------------------------------- actions */

  async importFiles(files, { autoplay = true, verb = 'Imported' } = {}) {
    const list = [...(files || [])];
    // Non-blocking scan progress: visible, never interrupts, no alert.
    this.beginScanProgress({
      label: list.length
        ? `Scanning ${list.length} file${list.length > 1 ? 's' : ''}…`
        : 'Scanning…',
      indeterminate: true
    });

    const added = await this.library.addFiles(list, {
      onProgress: (progress) => this.updateScanProgress(progress)
    });

    if (!added.length) {
      this.finishScanProgress('No new audio files found');
      this.toast('No new audio files found');
      return;
    }
    this.syncPlaylist(false);
    if (autoplay) this.playTrackById(added[0].id);
    this.finishScanProgress(`Scanned ${this.scanProgressTotal} file${this.scanProgressTotal === 1 ? '' : 's'} · added ${added.length}`);
    this.toast(`${verb} ${added.length} track${added.length > 1 ? 's' : ''}`);
  }

  /* ------------------------------------------------- non-blocking scan UI */

  beginScanProgress({ label = 'Scanning…', scanned = 0, total = 0, indeterminate = false, current = '' } = {}) {
    clearTimeout(this.scanProgressHideTimer);
    this.scanProgressTotal = Number(total) || 0;
    this.setScanProgress({ label, scanned, total, indeterminate, current, done: false });
  }

  updateScanProgress(progress = {}) {
    const scanned = Number(progress.scanned) || 0;
    const total = Number(progress.total) || 0;
    this.scanProgressTotal = total;
    const done = Boolean(progress.done);
    const label = done
      ? `Scanned ${scanned} file${scanned === 1 ? '' : 's'}`
      : `Scanning ${scanned} / ${total} file${total === 1 ? '' : 's'}…`;
    this.setScanProgress({
      label,
      scanned,
      total,
      indeterminate: false,
      current: progress.current || progress.path || '',
      done
    });
  }

  finishScanProgress(label = 'Scan complete', { hideDelay = 1600 } = {}) {
    clearTimeout(this.scanProgressHideTimer);
    const total = this.scanProgressTotal;
    this.setScanProgress({
      label,
      scanned: total,
      total,
      indeterminate: false,
      current: '',
      done: true
    });
    if (hideDelay > 0) {
      this.scanProgressHideTimer = setTimeout(() => this.hideScanProgress(), hideDelay);
    }
  }

  hideScanProgress() {
    clearTimeout(this.scanProgressHideTimer);
    if (this.el.scanProgress) this.el.scanProgress.hidden = true;
  }

  setScanProgress({ label, scanned = 0, total = 0, indeterminate = false, current = '', done = false } = {}) {
    const root = this.el.scanProgress;
    if (!root) return;
    root.hidden = false;

    const scannedNum = Math.max(0, Number(scanned) || 0);
    const totalNum = Math.max(0, Number(total) || 0);
    const percent = totalNum > 0
      ? Math.round((scannedNum / totalNum) * 100)
      : (done ? 100 : 0);
    const clamped = Math.min(100, Math.max(0, percent));

    if (label !== undefined && this.el.scanProgressLabel) this.el.scanProgressLabel.textContent = label;
    if (this.el.scanProgressCount) {
      this.el.scanProgressCount.textContent = totalNum > 0
        ? `${scannedNum} / ${totalNum}`
        : (scannedNum ? `${scannedNum}` : '');
    }
    if (this.el.scanProgressBar) {
      this.el.scanProgressBar.style.width = `${clamped}%`;
      this.el.scanProgressBar.classList.toggle('is-indeterminate', Boolean(indeterminate && !done));
      this.el.scanProgressBar.classList.toggle('is-done', Boolean(done));
    }
    if (this.el.scanProgressTrack) {
      this.el.scanProgressTrack.setAttribute('aria-valuenow', String(clamped));
      this.el.scanProgressTrack.setAttribute('aria-valuetext',
        totalNum > 0 ? `${scannedNum} of ${totalNum}` : (done ? 'Done' : 'Scanning'));
    }
    if (this.el.scanProgressCurrent) {
      this.el.scanProgressCurrent.textContent = current ? String(current) : '';
    }
  }

  /**
   * A dropped path string cannot be opened by a browser page. A Krema-style
   * host can provide `scanFolder(path)`; otherwise the native directory picker
   * supplies the File handles needed to walk the folder and its children.
   */
  async handleDroppedPaths(paths) {
    const folders = paths.filter((path) => !extensionOf(path));
    const files = paths.filter((path) => extensionOf(path));
    // A folder is a scan target, not a playable track.
    const added = [
      ...this.library.addPaths(files.join('\n')),
      ...this.library.addPaths(folders.join('\n'), { createTracks: false })
    ];
    this.syncPlaylist(false);

    const folder = folders[0];
    if (folder) {
      // Dropped path is a scan target: show non-blocking scan progress while
      // scanning every file, without interrupting the user.
      this.beginScanProgress({
        label: `Scanning ${fileNameFromPath(folder) || folder}…`,
        indeterminate: true,
        current: folder
      });

      if (typeof window.vangoghMusicHost?.scanFolder === 'function') {
        try {
          const scanned = await window.vangoghMusicHost.scanFolder(folder);
          if (scanned?.length) {
            await this.importFiles(scanned, { autoplay: false, verb: 'Scanned from folder' });
            return;
          }
        } catch (error) {
          this.toast(`Host scan failed for ${folder}: ${error.message}`);
        }
      }

      if (this.el.folderInput) {
        this.pendingFolderPath = folder;
        // Must stay in the drop gesture: awaiting anything first loses it.
        // Keep indeterminate progress until the picker returns files or cancels.
        this.el.folderInput.click();
        this.toast(`Saved ${folder}. Pick the folder so the browser can scan it.`);
        return;
      }

      this.finishScanProgress('Saved path; pick the folder to scan');
    }
    this.toast(added.length
      ? `Saved ${added.length} path${added.length > 1 ? 's' : ''}. Disk paths need a host with local-file access.`
      : 'No new paths were added');
  }

  toggleSidebar(collapsed) {
    const next = this.sidebar?.toggleRail(collapsed);
    this.library.settings.sidebarCollapsed = Boolean(next);
    this.library.save();
    return next;
  }

  openSavedPaths() {
    const opened = this.library.openSavedPaths();
    this.syncPlaylist(false);
    if (!opened.length) { this.toast('No saved paths yet'); return; }
    this.toast(`${opened.length} path${opened.length > 1 ? 's' : ''} linked. Disk paths need a host with local-file access.`);
  }

  showPathsModal() {
    if (this.library.paths.length) {
      this.el.pathsInput.value = JSON.stringify(this.library.paths.map((entry) => entry.path), null, 2);
    }
    this.el.pathsModal.hidden = false;
    this.el.pathsInput.focus();
  }

  savePaths() {
    const added = this.library.addPaths(this.el.pathsInput.value);
    this.el.pathsModal.hidden = true;
    this.syncPlaylist(false);
    this.toast(added.length
      ? `Saved ${added.length} path${added.length > 1 ? 's' : ''}`
      : 'No new paths were added');
  }

  setVisualizerMode(mode) {
    this.visualizer.setMode(mode);
    this.library.settings.visualizer = mode;
    this.el.hudMode.textContent = mode.toUpperCase();
    this.updateModeTabs();
    this.saveSettings();
  }

  updateModeTabs() {
    this.el.modeTabs?.querySelectorAll('[data-mode]').forEach((button) => {
      const active = button.dataset.mode === this.visualizer.mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  advance() {
    const next = this.playlist.next({ auto: true });
    if (!next) {
      this.player.stop();
      this.toast('End of queue');
    }
  }

  playTrackById(id) {
    this.suppressSelect = true;
    const track = this.playlist.select(id);
    this.suppressSelect = false;
    if (track) { this.loadCurrent(true); this.renderAll(); this.setView('now'); }
  }

  syncPlaylist(load = true) {
    const currentId = this.playlist.currentId;
    this.suppressSelect = true;
    this.playlist.setTracks(this.library.sortTracks(this.library.tracks));
    if (currentId && this.library.tracks.some((track) => track.id === currentId)) {
      this.playlist.currentId = currentId;
    }
    this.suppressSelect = false;
    this.renderAll();
    if (load) this.loadCurrent(false);
  }

  loadCurrent(autoplay = false) {
    const track = this.playlist.current;
    if (!track) { this.renderNow(null); return; }
    if (this.loadedTrackId !== track.id) {
      this.loadedTrackId = track.id;
      this.player.load(track);
    }
    if (autoplay) this.player.play();
  }

  /* ----------------------------------------------------------------- render */

  renderAll() {
    this.sidebar?.render(this.playlist, this.library);
    this.renderLibrary();
    this.renderPaths();
    this.renderNow(this.playlist.current || this.player.track);
    this.updateTransport();
  }

  renderNow(track) {
    if (!track) {
      this.albumArt.apply(this.el.nowArt, null);
      this.albumArt.apply(this.el.dockArt, null);
      this.el.nowSource.textContent = 'NO TRACK';
      this.el.nowTitle.textContent = 'Nothing loaded';
      this.el.nowArtist.textContent = 'Import files or restore demos';
      ['nowAlbum', 'nowGenre', 'nowYear', 'nowFormat', 'dockTitle', 'dockArtist'].forEach((key) => {
        this.el[key].textContent = '—';
      });
      return;
    }

    this.albumArt.apply(this.el.nowArt, track);
    this.albumArt.apply(this.el.dockArt, track);
    const labels = { demo: 'DEMO SIGNAL', file: 'LOCAL FILE', path: 'SAVED PATH', json: 'IMPORTED JSON', saved: 'LIBRARY' };
    this.el.nowSource.textContent = labels[track.source] || 'LIBRARY';
    this.el.nowTitle.textContent = track.name || 'Untitled';
    this.el.nowArtist.textContent = track.artist || 'Unknown artist';
    this.el.nowAlbum.textContent = track.album || '—';
    this.el.nowGenre.textContent = track.genre || '—';
    this.el.nowYear.textContent = track.year || '—';
    this.el.nowFormat.textContent = track.demo ? 'WEB AUDIO SYNTH' : (extensionOf(track.path || track.name || '').toUpperCase() || '—');
    this.el.dockTitle.textContent = track.name || 'Untitled';
    this.el.dockArtist.textContent = track.artist || 'Unknown artist';
    this.el.hudMode.textContent = this.visualizer.mode.toUpperCase();
    document.title = `${track.name || 'Music'} · VanGogh`;
    this.visualizer.setTrack(track);
  }

  renderLibrary() {
    if (this.el.sortBy && this.el.sortBy.value !== this.library.settings.sortBy) {
      this.el.sortBy.value = this.library.settings.sortBy;
    }
    this.updateSortButton();
    const tracks = this.library.search(this.el.librarySearch.value);
    if (!tracks.length) {
      this.el.trackTable.innerHTML = '<div class="empty-row">No tracks match this search. Import files or restore the demo tracks.</div>';
      return;
    }
    this.el.trackTable.innerHTML = `
      <div class="track-header">
        <span></span><span>Track</span><span>Album</span><span>Genre</span><span>Year</span><span>Added</span><span></span><span></span>
      </div>
      ${tracks.map((track) => {
        const source = track.demo ? 'demo' : track.source === 'path' ? 'path' : 'file';
        return `
        <div class="track-row ${track.id === this.playlist.currentId ? 'is-current' : ''}" data-track-id="${escapeHtml(track.id)}">
          <img src="${escapeHtml(this.albumArt.urlFor(track))}" alt="">
          <div>
            <div class="track-name">${escapeHtml(track.name || 'Untitled')}</div>
            <div class="track-artist">${escapeHtml(track.artist || 'Unknown artist')} · <span class="track-tag ${source}">${source}</span></div>
          </div>
          <div class="track-album">${escapeHtml(track.album || '—')}</div>
          <div class="track-meta track-genre">${escapeHtml(track.genre || '—')}</div>
          <div class="track-meta track-year">${escapeHtml(track.year || '—')}</div>
          <div class="track-meta track-added">${escapeHtml(fmtDate(track.addedAt))}</div>
          <button class="icon-btn" data-action="play" aria-label="Play ${escapeHtml(track.name || 'track')}" title="Play">▶</button>
          <div class="row-menu">
            <button class="icon-btn track-menu-btn" data-action="menu" aria-haspopup="menu" aria-expanded="false" aria-label="More for ${escapeHtml(track.name || 'track')}" title="More">⋯</button>
            <div class="row-menu-dropdown" hidden role="menu">
              <button class="menu-item danger" data-action="remove" role="menuitem">Delete</button>
            </div>
          </div>
        </div>`;
      }).join('')}`;
  }

  renderPaths() {
    if (!this.library.paths.length) {
      this.el.pathsList.innerHTML = '<div class="empty-row">No saved paths. Use “Save file paths…” to add one or more.</div>';
      return;
    }
    this.el.pathsList.innerHTML = this.library.paths.map((entry) => `
      <article class="path-card panel">
        <div class="path-name">${escapeHtml(entry.name || 'Untitled path')}</div>
        <div class="path-value">${escapeHtml(entry.path)}</div>
        <footer>
          <span class="track-tag">${escapeHtml(entry.status || 'saved')}</span>
          <div class="button-row">
            <button class="btn ghost" data-path-action="open" data-path-id="${escapeHtml(entry.id)}">Link</button>
            <button class="btn danger" data-path-action="remove" data-path-id="${escapeHtml(entry.id)}">Remove</button>
          </div>
        </footer>
      </article>`).join('');
  }

  updateTransport() {
    this.el.playBtn.textContent = this.player.playing ? '❚❚' : '▶';
    this.el.playBtn.setAttribute('aria-label', this.player.playing ? 'Pause' : 'Play');
    this.el.shuffleBtn.setAttribute('aria-pressed', String(this.playlist.shuffle));
    const repeat = this.playlist.repeat;
    this.el.repeatBtn.setAttribute('aria-pressed', String(repeat !== 'off'));
    this.el.repeatBtn.title = `Repeat: ${repeat} (R)`;
    this.el.repeatBtn.textContent = repeat === 'one' ? '↻¹' : '↻';
  }

  updateTime(time, duration) {
    this.el.timeCurrent.textContent = fmtTime(time);
    this.el.timeTotal.textContent = fmtTime(duration);
    this.el.seek.value = duration ? String(Math.round((time / duration) * 1000)) : '0';
    this.visualizer.setTime(time, duration);
  }

  setView(view) {
    if (!VIEW_TITLES[view]) return;
    this.currentView = view;
    this.el.viewNow.hidden = view !== 'now';
    this.el.viewLibrary.hidden = view !== 'library';
    this.el.viewPaths.hidden = view !== 'paths';
    this.el.viewTitle.textContent = VIEW_TITLES[view];
    this.sidebar?.setView(view);
    if (view === 'library') this.renderLibrary();
    if (view === 'paths') this.renderPaths();
  }

  setVendorStatus(status) {
    this.settings?.setVendorStatus(status);
    const ready = Object.values(status).filter((value) => value === 'ready').length;
    this.el.vizStatus.textContent = `Web Audio ready · ${ready}/${Object.keys(status).length} enhancers loaded`;
  }

  setEqEnabled(enabled) {
    this.eq.setEnabled(enabled);
    this.visualizer.reconnectAudio();
    this.saveSettings();
  }

  setEqPreset(name) {
    if (!this.eq.setPreset(name)) return;
    this.settings?.setEq(this.eq.serialize());
    this.saveSettings();
  }

  setEqBand(index, db) {
    this.eq.setBand(index, db);
    this.saveSettings();
  }

  toast(message) {
    clearTimeout(this.toastTimer);
    this.el.toast.textContent = message;
    this.el.toast.classList.add('is-visible');
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('is-visible'), 3400);
  }
}

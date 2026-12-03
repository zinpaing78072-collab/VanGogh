import { VISUALIZER_MODES } from '../visualizer/VisualizerManager.js';
import { SORT_OPTIONS } from '../library/MusicLibrary.js';
import {
  fmtTime, fmtDate, extensionOf, escapeHtml, debounce, uid,
  audioFilesFromDataTransfer, pathsFromDataTransfer, fileNameFromPath
} from '../utils.js';

const PAGE_SIZE = 50;
const QUEUE_PAGE_SIZE = 50;

const VIEW_TITLES = {
  home: 'Home',
  tracks: 'All tracks',
  albums: 'Albums',
  artists: 'Artists',
  genres: 'Genres',
  folders: 'Folders',
  queue: 'Queue',
  now: 'Now playing'
};

const FILTER_LABELS = { album: 'Album', artist: 'Artist', genre: 'Genre', folder: 'Folder' };

/** Glue between the audio core, library, visualizer and the DOM shell. */
export class PlayerController {
  constructor(deps) {
    Object.assign(this, deps);
    this.el = {};
    this.currentView = 'home';
    this.trackFilter = null;
    this.trackPage = { list: [], shown: 0, total: 0 };
    this.queueShown = 0;
    this.notifications = [];
    this.unread = 0;
    this.suppressSelect = false;
    this.seeking = false;
    this.toastTimer = null;
    this.loadedTrackId = null;
    this.scanProgressHideTimer = null;
    this.scanProgressTotal = 0;
    this.trackObserver = null;
    this.onLibrarySearch = debounce(() => this.renderLibrary(), 140);
  }

  $ = (id) => document.getElementById(id);

  init() {
    this.cacheDom();
    this.buildModes();
    this.buildSort();
    this.bindPlayer();
    this.bindPlaylist();
    this.bindTopbar();
    this.bindDashboard();
    this.bindLibrary();
    this.bindCollections();
    this.bindControls();
    this.bindInputs();
    this.bindKeyboard();

    this.applyDesign(this.library.settings.design || 'starry', false);
    this.el.volume.value = String(Math.round(this.player.volume * 100));
    this.el.rate.value = String(this.player.rate);
    this.el.hudToggle.checked = this.library.settings.hud !== false;
    this.el.vizHud.classList.toggle('is-hidden', !this.el.hudToggle.checked);
    this.syncPlaylist(false);
    this.loadCurrent(false);
    this.seedNotifications();
    this.setView('home');
    this.settings?.setEq(this.eq.serialize());
  }

  cacheDom() {
    const ids = {
      nowArt: 'now-art', nowSource: 'now-source', nowTitle: 'now-title', nowArtist: 'now-artist',
      nowAlbum: 'now-album', nowGenre: 'now-genre', nowYear: 'now-year', nowFormat: 'now-format',
      modeTabs: 'mode-tabs', presetSelect: 'preset-select', vizWrap: 'viz-wrap', vizHud: 'viz-hud',
      hudMode: 'hud-mode', hudBar: 'hud-bar', hudReadout: 'hud-readout', vizStatus: 'viz-status',
      hudToggle: 'hud-toggle', librarySearch: 'library-search', trackTable: 'track-table',
      trackRows: 'track-rows', trackMore: 'track-more', trackMoreLabel: 'track-more-label',
      loadMore: 'load-more', trackCountLabel: 'track-count-label', filterRow: 'filter-row',
      sortBy: 'sort-by', sortDir: 'sort-dir',
      dashGreeting: 'dash-greeting', dashStats: 'dash-stats', dashCollections: 'dash-collections',
      dashRecent: 'dash-recent', dashNowArt: 'dash-now-art', dashNowTitle: 'dash-now-title',
      dashNowArtist: 'dash-now-artist', dashShuffle: 'dash-shuffle', dashPlay: 'dash-play',
      albumsGrid: 'albums-grid', albumsCount: 'albums-count',
      artistsGrid: 'artists-grid', artistsCount: 'artists-count',
      genresGrid: 'genres-grid', genresCount: 'genres-count',
      foldersList: 'folders-list', foldersCount: 'folders-count',
      queueList: 'queue-list', queueCount: 'queue-count', queueMore: 'queue-more',
      queueMoreLabel: 'queue-more-label', queueLoadMore: 'queue-load-more',
      topnav: 'topnav', addToggle: 'add-toggle', addPopover: 'add-popover',
      addDropzone: 'add-dropzone', openFolder: 'open-folder', closeAdd: 'close-add',
      notiBtn: 'noti-btn', notiPopover: 'noti-popover', notiList: 'noti-list',
      notiCount: 'noti-count', closeNoti: 'close-noti', notiClear: 'noti-clear',
      userBtn: 'user-btn', userPopover: 'user-popover', openSettings: 'open-settings',
      exportJsonMenu: 'export-json-menu', importJsonMenu: 'import-json-menu',
      clearLibraryMenu: 'clear-library-menu',
      folderInput: 'folder-input', jsonInput: 'json-input',
      toast: 'toast',
      scanProgress: 'scan-progress', scanProgressLabel: 'scan-progress-label',
      scanProgressCount: 'scan-progress-count', scanProgressTrack: 'scan-progress-track',
      scanProgressBar: 'scan-progress-bar', scanProgressCurrent: 'scan-progress-current',
      playBtn: 'play-btn', prevBtn: 'prev-btn', nextBtn: 'next-btn', stopBtn: 'stop-btn',
      shuffleBtn: 'shuffle-btn', repeatBtn: 'repeat-btn', seek: 'seek', timeCurrent: 'time-current',
      timeTotal: 'time-total', volume: 'volume', rate: 'rate', eqBtn: 'eq-btn',
      fullscreenBtn: 'fullscreen-btn', dockArt: 'dock-art', dockTitle: 'dock-title',
      dockArtist: 'dock-artist',
      viewHome: 'view-home', viewTracks: 'view-tracks', viewAlbums: 'view-albums',
      viewArtists: 'view-artists', viewGenres: 'view-genres', viewFolders: 'view-folders',
      viewQueue: 'view-queue', viewNow: 'view-now'
    };
    this.el.topnav = document.getElementById('topnav');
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

  bindTopbar() {
    document.querySelectorAll('[data-view]').forEach((button) => {
      button.addEventListener('click', () => this.setView(button.dataset.view));
    });

    this.el.addToggle.addEventListener('click', (event) => {
      event.stopPropagation();
      this.togglePopover('add');
    });
    this.el.notiBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.togglePopover('noti');
    });
    this.el.userBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.togglePopover('user');
    });

    this.el.closeAdd.addEventListener('click', () => this.closePopovers());
    this.el.closeNoti.addEventListener('click', () => this.closePopovers());
    this.el.notiClear.addEventListener('click', () => this.markNotificationsRead());

    this.el.openFolder.addEventListener('click', () => {
      this.closePopovers();
      this.el.folderInput.click();
    });

    this.el.openSettings.addEventListener('click', () => {
      this.closePopovers();
      this.settings?.open();
      this.el.eqBtn.setAttribute('aria-expanded', 'true');
    });
    this.el.exportJsonMenu.addEventListener('click', () => {
      this.closePopovers();
      this.library.exportJSON();
      this.toast('Library JSON exported');
      this.pushNotification('Library exported', 'A JSON copy of the library was downloaded.');
    });
    this.el.importJsonMenu.addEventListener('click', () => {
      this.closePopovers();
      this.el.jsonInput.click();
    });
    this.el.clearLibraryMenu.addEventListener('click', () => {
      this.closePopovers();
      this.clearLibrary();
    });

    // Close popovers when clicking anywhere outside their anchor.
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.menu-anchor')) return;
      this.closePopovers();
    });

    this.bindAddDropzone();
  }

  bindAddDropzone() {
    const zone = this.el.addDropzone;
    if (!zone) return;

    ['dragenter', 'dragover'].forEach((type) => {
      zone.addEventListener(type, (event) => {
        event.preventDefault();
        event.stopPropagation();
        zone.classList.add('is-over');
      });
    });
    ['dragleave', 'dragend'].forEach((type) => {
      zone.addEventListener(type, () => zone.classList.remove('is-over'));
    });

    zone.addEventListener('drop', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      zone.classList.remove('is-over');
      const files = await audioFilesFromDataTransfer(event.dataTransfer);
      if (files.length) {
        this.closePopovers();
        await this.importFiles(files, { autoplay: false, verb: 'Added' });
        return;
      }
      const paths = pathsFromDataTransfer(event.dataTransfer);
      if (paths.length) {
        this.closePopovers();
        await this.handleDroppedPaths(paths);
        return;
      }
      this.toast('Drop audio files or a folder in this panel');
    });

    zone.addEventListener('click', () => this.el.folderInput.click());
    zone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.el.folderInput.click();
      }
    });

    // A drop outside the panel must not navigate away or open the file.
    window.addEventListener('dragover', (event) => event.preventDefault());
    window.addEventListener('drop', (event) => {
      if (event.target instanceof Element && event.target.closest('#add-popover')) return;
      event.preventDefault();
      this.toast('Drop music in the + panel');
    });
  }

  togglePopover(name) {
    const map = {
      add: [this.el.addPopover, this.el.addToggle],
      noti: [this.el.notiPopover, this.el.notiBtn],
      user: [this.el.userPopover, this.el.userBtn]
    };
    const entry = map[name];
    if (!entry) return;
    const [popover, button] = entry;
    const willOpen = popover.hidden;
    this.closePopovers(name);
    popover.hidden = !willOpen;
    button.setAttribute('aria-expanded', String(willOpen));
    if (willOpen && name === 'noti') this.markNotificationsRead();
  }

  closePopovers(except = '') {
    const entries = [
      ['add', this.el.addPopover, this.el.addToggle],
      ['noti', this.el.notiPopover, this.el.notiBtn],
      ['user', this.el.userPopover, this.el.userBtn]
    ];
    entries.forEach(([name, popover, button]) => {
      if (name === except || !popover) return;
      popover.hidden = true;
      button?.setAttribute('aria-expanded', 'false');
    });
  }

  /* ------------------------------------------------------------ notifications */

  seedNotifications() {
    if (this.notifications.length) return;
    this.pushNotification(
      'Welcome to VanGogh Music',
      'Use + to drop a folder or open one. Only that panel accepts drops.'
    );
    this.notifications[0].read = true;
    this.unread = 0;
    this.renderNotifications();
  }

  pushNotification(title, body) {
    this.notifications.unshift({
      id: uid('note'),
      title,
      body,
      at: Date.now(),
      read: false
    });
    this.notifications = this.notifications.slice(0, 12);
    this.unread += 1;
    this.renderNotifications();
  }

  markNotificationsRead() {
    this.notifications.forEach((notification) => { notification.read = true; });
    this.unread = 0;
    this.renderNotifications();
  }

  renderNotifications() {
    const list = this.el.notiList;
    if (!list) return;
    list.innerHTML = this.notifications.length
      ? this.notifications.map((notification) => `
          <article class="noti-item ${notification.read ? '' : 'is-unread'}">
            <span class="noti-dot" aria-hidden="true"></span>
            <div class="noti-main">
              <strong>${escapeHtml(notification.title)}</strong>
              <span>${escapeHtml(notification.body)}</span>
            </div>
            <span class="noti-time">${this.timeAgo(notification.at)}</span>
          </article>`).join('')
      : '<div class="empty-note">No notifications yet.</div>';
    if (this.el.notiCount) {
      this.el.notiCount.hidden = this.unread <= 0;
      this.el.notiCount.textContent = this.unread > 9 ? '9+' : String(this.unread);
    }
  }

  timeAgo(timestamp) {
    const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (seconds < 60) return 'now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
    return `${Math.floor(seconds / 86400)}d`;
  }

  /* -------------------------------------------------------------- dashboard */

  bindDashboard() {
    this.el.dashShuffle.addEventListener('click', () => this.shufflePlay());
    this.el.dashPlay.addEventListener('click', () => { this.loadCurrent(false); this.player.toggle(); });

    this.el.dashCollections.addEventListener('click', (event) => {
      const play = event.target.closest('[data-track-id]');
      if (play) { this.playTrackById(play.dataset.trackId); return; }
      const card = event.target.closest('[data-group-type]');
      if (card) this.openGroup(card.dataset.groupType, card.dataset.groupValue);
    });

    this.el.dashRecent.addEventListener('click', (event) => {
      const row = event.target.closest('[data-track-id]');
      if (row) this.playTrackById(row.dataset.trackId);
    });
  }

  bindCollections() {
    const bindGrid = (grid) => {
      if (!grid) return;
      grid.addEventListener('click', (event) => {
        const play = event.target.closest('[data-play-track]');
        if (play) { this.playTrackById(play.dataset.playTrack); return; }
        const card = event.target.closest('[data-group-type]');
        if (card) this.openGroup(card.dataset.groupType, card.dataset.groupValue);
      });
    };
    bindGrid(this.el.albumsGrid);
    bindGrid(this.el.artistsGrid);
    bindGrid(this.el.genresGrid);
    bindGrid(this.el.foldersList);

    this.el.queueList.addEventListener('click', (event) => {
      const row = event.target.closest('[data-track-id]');
      if (row) this.playTrackById(row.dataset.trackId);
    });
    this.el.queueLoadMore.addEventListener('click', () => {
      this.queueShown += QUEUE_PAGE_SIZE;
      this.renderQueue();
    });
  }

  bindLibrary() {
    this.el.librarySearch.addEventListener('input', this.onLibrarySearch);

    this.el.loadMore.addEventListener('click', () => this.loadMoreTracks());

    this.el.filterRow.addEventListener('click', (event) => {
      if (event.target.closest('[data-filter-clear]')) {
        this.trackFilter = null;
        this.renderLibrary();
      }
    });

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

    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.row-menu')) return;
      this.el.trackTable?.querySelectorAll('.row-menu-dropdown').forEach((node) => { node.hidden = true; });
      this.el.trackTable?.querySelectorAll('.track-menu-btn').forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
    });

    this.$('restore-demos')?.addEventListener('click', () => {
      const count = this.library.restoreDemos();
      this.syncPlaylist(false);
      if (count) {
        this.pushNotification('Demo tracks restored', `${count} generated track${count > 1 ? 's' : ''} added.`);
      }
      this.toast(count ? `Restored ${count} demo track${count > 1 ? 's' : ''}` : 'Demo tracks are already in the library');
    });
    this.$('clear-library')?.addEventListener('click', () => this.clearLibrary());

    if ('IntersectionObserver' in window) {
      this.trackObserver = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) this.loadMoreTracks();
      }, { rootMargin: '320px 0px' });
      this.trackObserver.observe(this.el.trackMore);
    }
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

    // Bottom-left song: jump to the Now playing view.
    this.el.dockTrack?.addEventListener('click', () => this.setView('now'));

    this.el.presetSelect?.addEventListener('change', () => {
      this.visualizer.setPreset(this.el.presetSelect.value);
      this.toast(`MilkDrop preset: ${this.visualizer.presetName}`);
    });
  }

  bindInputs() {
    // Fallback for drops that only carry a folder path: the browser cannot
    // open a disk path by string, so the picker supplies real File handles.
    this.el.folderInput?.addEventListener('change', async () => {
      await this.importFiles(Array.from(this.el.folderInput.files), {
        autoplay: false,
        verb: 'Added'
      });
      this.el.folderInput.value = '';
      this.pendingFolderPath = '';
    });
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
        this.pushNotification('Library imported', file.name);
      } catch (error) { this.toast(`Import failed: ${error.message}`); }
      this.el.jsonInput.value = '';
    });
  }

  bindKeyboard() {
    document.addEventListener('keydown', (event) => {
      const tag = event.target.tagName;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || event.target.isContentEditable;
      if (event.key === 'Escape') {
        this.closePopovers();
        this.settings?.close();
        this.el.eqBtn?.setAttribute('aria-expanded', 'false');
        this.el.trackTable?.querySelectorAll('.row-menu-dropdown').forEach((node) => { node.hidden = true; });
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
      else if (key === '/') { event.preventDefault(); this.setView('tracks'); this.el.librarySearch.focus(); }
      else if (key === 'arrowup') { event.preventDefault(); this.player.setVolume(this.player.volume + 0.05); }
      else if (key === 'arrowdown') { event.preventDefault(); this.player.setVolume(this.player.volume - 0.05); }
      else if (key === 'arrowleft') { event.preventDefault(); this.player.seek(this.player.currentTime() - 5); }
      else if (key === 'arrowright') { event.preventDefault(); this.player.seek(this.player.currentTime() + 5); }
    });
  }

  /* ----------------------------------------------------------------- actions */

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
    this.pushNotification(
      'Library updated',
      `${added.length} track${added.length > 1 ? 's' : ''} added from ${list.length === 1 ? fileNameFromPath(list[0]?.name || '') : 'this folder'}.`
    );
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

    const folder = folders[0];
    if (folder) {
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
        this.el.folderInput.click();
        this.toast(`Pick the folder so the browser can scan it.`);
        return;
      }

      this.finishScanProgress('Pick the folder to scan');
      return;
    }

    this.toast('Drop the audio files themselves, or use Open folder');
  }

  clearLibrary() {
    if (!window.confirm('Clear all tracks in this prototype?')) return;
    this.library.tracks = [];
    this.library.save();
    this.player.stop();
    this.playlist.clear();
    this.loadedTrackId = null;
    this.trackFilter = null;
    this.renderAll();
    this.toast('Library cleared');
    this.pushNotification('Library cleared', 'All tracks were removed from this browser.');
  }

  shufflePlay() {
    if (!this.library.tracks.length) { this.toast('Add some music first'); return; }
    this.playlist.setShuffle(true);
    const pick = this.library.tracks[Math.floor(Math.random() * this.library.tracks.length)];
    this.playTrackById(pick.id);
  }

  openGroup(type, value) {
    this.trackFilter = { type, value };
    this.el.librarySearch.value = '';
    this.setView('tracks');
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

  /* ------------------------------------------------------------------ views */

  setView(view) {
    if (!VIEW_TITLES[view]) return;
    this.currentView = view;
    const views = {
      home: this.el.viewHome,
      tracks: this.el.viewTracks,
      albums: this.el.viewAlbums,
      artists: this.el.viewArtists,
      genres: this.el.viewGenres,
      folders: this.el.viewFolders,
      queue: this.el.viewQueue,
      now: this.el.viewNow
    };
    Object.entries(views).forEach(([key, node]) => {
      if (node) node.hidden = key !== view;
    });
    this.el.topnav?.querySelectorAll('[data-view]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.view === view);
    });

    if (view === 'home') this.renderDashboard();
    else if (view === 'tracks') this.renderLibrary();
    else if (view === 'albums') this.renderCollection('album');
    else if (view === 'artists') this.renderCollection('artist');
    else if (view === 'genres') this.renderCollection('genre');
    else if (view === 'folders') this.renderFolders();
    else if (view === 'queue') { this.queueShown = 0; this.renderQueue(); }
    else if (view === 'now') requestAnimationFrame(() => this.visualizer.resize());

    if (view !== 'now') window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* -------------------------------------------------------------- grouping */

  albumName(track) {
    return String(track.album || '').trim();
  }

  artistName(track) {
    return String(track.artist || '').trim() || 'Unknown artist';
  }

  genreName(track) {
    return String(track.genre || '').trim() || 'Unspecified';
  }

  folderOf(track) {
    const path = String(track.path || '').replace(/\\/g, '/');
    const index = path.lastIndexOf('/');
    if (index > 0) return path.slice(0, index);
    if (index === 0) return '/';
    return track.source === 'demo' ? 'Demo tracks' : 'Imported files';
  }

  folderLabel(value) {
    const parts = String(value || '').split('/').filter(Boolean);
    return parts[parts.length - 1] || value || 'Imported files';
  }

  countText(value, singular, plural = `${singular}s`) {
    const count = Number(value) || 0;
    return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
  }

  groupTracks(keyFn) {
    const groups = new Map();
    this.library.tracks.forEach((track) => {
      const key = keyFn(track);
      if (!key) return;
      let entry = groups.get(key);
      if (!entry) {
        entry = { key, tracks: [] };
        groups.set(key, entry);
      }
      entry.tracks.push(track);
    });
    return [...groups.values()];
  }

  sortGroups(groups) {
    return [...groups].sort((a, b) => b.tracks.length - a.tracks.length
      || a.key.localeCompare(b.key, undefined, { sensitivity: 'base' }));
  }

  /* ------------------------------------------------------------------ render */

  renderAll() {
    if (this.currentView === 'home') this.renderDashboard();
    else if (this.currentView === 'tracks') this.renderLibrary();
    else if (this.currentView === 'albums') this.renderCollection('album');
    else if (this.currentView === 'artists') this.renderCollection('artist');
    else if (this.currentView === 'genres') this.renderCollection('genre');
    else if (this.currentView === 'folders') this.renderFolders();
    else if (this.currentView === 'queue') this.renderQueue();

    this.renderNow(this.playlist.current || this.player.track);
    this.updateTransport();
  }

  renderDashboard() {
    const tracks = this.library.tracks;
    const albums = new Set(tracks.map((track) => this.albumName(track)).filter(Boolean)).size;
    const artists = new Set(tracks.map((track) => this.artistName(track))).size;
    const folders = new Set(tracks.map((track) => this.folderOf(track))).size;

    const hour = new Date().getHours();
    this.el.dashGreeting.textContent = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    this.el.dashStats.textContent = tracks.length
      ? `${this.countText(tracks.length, 'track')} · ${this.countText(albums, 'album')} · ${this.countText(artists, 'artist')} · ${this.countText(folders, 'folder')}`
      : 'Your library is empty. Use + to drop a folder or open one.';

    const collections = this.sortGroups(this.groupTracks((track) => {
      const album = this.albumName(track);
      return album ? `album:${album}` : `folder:${this.folderOf(track)}`;
    })).slice(0, 3);

    this.el.dashCollections.innerHTML = collections.length
      ? collections.map((entry) => this.topCollectionCard(entry)).join('')
      : '<div class="panel empty-row">No albums or folders yet. Add music with the + button.</div>';

    const recent = [...tracks]
      .sort((a, b) => (Number(b.addedAt) || 0) - (Number(a.addedAt) || 0))
      .slice(0, 8);
    this.el.dashRecent.innerHTML = recent.length
      ? recent.map((track, index) => `
          <div class="recent-row" data-track-id="${escapeHtml(track.id)}" role="button" tabindex="0">
            <span class="recent-index">${String(index + 1).padStart(2, '0')}</span>
            <img class="recent-cover" src="${escapeHtml(this.albumArt.urlFor(track))}" alt="">
            <div class="recent-main">
              <div class="recent-name">${escapeHtml(track.name || 'Untitled')}</div>
              <div class="recent-artist">${escapeHtml(track.artist || 'Unknown artist')} · ${escapeHtml(track.album || '—')}</div>
            </div>
            <button class="recent-play" data-action="play" aria-label="Play ${escapeHtml(track.name || 'track')}">▶</button>
          </div>`).join('')
      : '<div class="empty-note">Recently added tracks will appear here.</div>';
  }

  topCollectionCard(entry) {
    const separator = entry.key.indexOf(':');
    const type = entry.key.slice(0, separator);
    const value = entry.key.slice(separator + 1);
    const first = entry.tracks[0];
    const sub = type === 'album'
      ? this.artistName(first)
      : this.folderLabel(value);
    return `
      <article class="collection-card panel" data-group-type="${escapeHtml(type)}" data-group-value="${escapeHtml(value)}">
        <button class="collection-open" aria-label="Open ${escapeHtml(value)}">
          <img class="collection-cover" src="${escapeHtml(this.albumArt.urlFor(first))}" alt="">
          <span class="collection-meta">
            <span class="collection-kicker">${type === 'album' ? 'ALBUM' : 'FOLDER'} · ${this.countText(entry.tracks.length, 'TRACK').toUpperCase()}</span>
            <span class="collection-name">${escapeHtml(value)}</span>
            <span class="collection-sub">${escapeHtml(sub)}</span>
          </span>
        </button>
        <ul class="collection-tracks">
          ${entry.tracks.slice(0, 4).map((track, index) => `
            <li>
              <button class="collection-track" data-track-id="${escapeHtml(track.id)}" title="Play ${escapeHtml(track.name || 'track')}">
                <span class="ct-index">${index + 1}</span>
                <span class="ct-name">${escapeHtml(track.name || 'Untitled')}</span>
                <span class="ct-play" aria-hidden="true">▶</span>
              </button>
            </li>`).join('')}
        </ul>
      </article>`;
  }

  renderCollection(type) {
    const keyFn = {
      album: (track) => this.albumName(track) || 'Untitled album',
      artist: (track) => this.artistName(track),
      genre: (track) => this.genreName(track)
    }[type];
    const grid = {
      album: this.el.albumsGrid,
      artist: this.el.artistsGrid,
      genre: this.el.genresGrid
    }[type];
    const count = {
      album: this.el.albumsCount,
      artist: this.el.artistsCount,
      genre: this.el.genresCount
    }[type];
    const groups = this.sortGroups(this.groupTracks(keyFn));
    count.textContent = `${this.countText(groups.length, type === 'album' ? 'album' : type === 'artist' ? 'artist' : 'genre')} · ${this.countText(this.library.tracks.length, 'track')}`;

    grid.innerHTML = groups.length
      ? groups.map((group) => {
        const first = group.tracks[0];
        const albumCount = new Set(group.tracks.map((track) => this.albumName(track)).filter(Boolean)).size;
        const label = type === 'album' ? 'Album' : type === 'artist' ? 'Artist' : 'Genre';
        const sub = type === 'album'
          ? `${this.artistName(first)} · ${this.countText(group.tracks.length, 'track')}`
          : type === 'artist'
            ? `${this.countText(group.tracks.length, 'track')} · ${this.countText(albumCount, 'album')}`
            : this.countText(group.tracks.length, 'track');
        return `
          <article class="group-card panel" data-group-type="${escapeHtml(type)}" data-group-value="${escapeHtml(group.key)}">
            <div class="group-cover">
              <img src="${escapeHtml(this.albumArt.urlFor(first))}" alt="" loading="lazy">
              <button class="group-play" data-play-track="${escapeHtml(first.id)}" aria-label="Play ${label} ${escapeHtml(group.key)}">▶</button>
            </div>
            <div class="group-name" title="${escapeHtml(group.key)}">${escapeHtml(group.key)}</div>
            <div class="group-meta">${escapeHtml(sub)}</div>
          </article>`;
      }).join('')
      : '<div class="empty-row">Nothing here yet. Add music with the + button.</div>';
  }

  renderFolders() {
    const groups = this.sortGroups(this.groupTracks((track) => this.folderOf(track)));
    this.el.foldersCount.textContent = `${this.countText(groups.length, 'folder')} · ${this.countText(this.library.tracks.length, 'track')}`;
    this.el.foldersList.innerHTML = groups.length
      ? groups.map((group) => {
        const first = group.tracks[0];
        return `
          <article class="folder-card panel" data-group-type="folder" data-group-value="${escapeHtml(group.key)}">
            <span class="folder-icon" aria-hidden="true">▤</span>
            <div class="folder-main">
              <div class="folder-name">${escapeHtml(this.folderLabel(group.key))}</div>
              <div class="folder-path">${escapeHtml(group.key)}</div>
            </div>
            <span class="folder-count">${group.tracks.length.toLocaleString()} track${group.tracks.length === 1 ? '' : 's'}</span>
            <button class="icon-btn" data-play-track="${escapeHtml(first.id)}" aria-label="Play ${escapeHtml(this.folderLabel(group.key))}">▶</button>
          </article>`;
      }).join('')
      : '<div class="empty-row">No folders yet. Add music with the + button.</div>';
  }

  renderQueue() {
    const tracks = this.playlist.tracks;
    const target = Math.max(QUEUE_PAGE_SIZE, this.queueShown);
    const visible = tracks.slice(0, target);
    this.queueShown = visible.length;
    this.el.queueCount.textContent = tracks.length
      ? `${this.countText(tracks.length, 'track')} in the play queue${this.playlist.shuffle ? ' · shuffled' : ''}`
      : 'The queue is empty.';

    this.el.queueList.innerHTML = visible.length
      ? visible.map((track, index) => `
          <div class="queue-row ${track.id === this.playlist.currentId ? 'is-current' : ''}" data-track-id="${escapeHtml(track.id)}" role="button" tabindex="0">
            <span class="queue-index">${String(index + 1).padStart(2, '0')}</span>
            <img class="queue-cover" src="${escapeHtml(this.albumArt.urlFor(track))}" alt="" loading="lazy">
            <div class="queue-main">
              <div class="queue-name">${escapeHtml(track.name || 'Untitled')}</div>
              <div class="queue-artist">${escapeHtml(track.artist || 'Unknown artist')} · ${escapeHtml(track.album || '—')}</div>
            </div>
            <button class="queue-play" aria-label="Play ${escapeHtml(track.name || 'track')}">${track.id === this.playlist.currentId ? '❚❚' : '▶'}</button>
          </div>`).join('')
      : '<div class="empty-row">Queue is empty. Add music or restore the demo tracks.</div>';

    const remaining = tracks.length - visible.length;
    this.el.queueMore.hidden = remaining <= 0;
    this.el.queueMoreLabel.textContent = `${visible.length.toLocaleString()} of ${tracks.length.toLocaleString()} tracks`;
  }

  renderLibrary() {
    if (this.el.sortBy && this.el.sortBy.value !== this.library.settings.sortBy) {
      this.el.sortBy.value = this.library.settings.sortBy;
    }
    this.updateSortButton();

    const tracks = this.filteredTracks();
    this.trackPage = { list: tracks, shown: 0, total: tracks.length };
    this.el.trackRows.innerHTML = '';
    this.renderFilterChip();

    if (tracks.length === this.library.tracks.length) {
      this.el.trackCountLabel.textContent = `${this.countText(tracks.length, 'track')} in your library`;
    } else {
      this.el.trackCountLabel.textContent = `${tracks.length.toLocaleString()} of ${this.library.tracks.length.toLocaleString()} tracks match`;
    }

    if (!tracks.length) {
      this.el.trackRows.innerHTML = '<div class="empty-row">No tracks match this search. Add music with + or restore the demo tracks.</div>';
      this.el.trackMore.hidden = true;
      return;
    }

    this.appendTrackRows(PAGE_SIZE);
    this.updateTrackMore();
  }

  filteredTracks() {
    const tracks = this.library.search(this.el.librarySearch?.value || '');
    if (!this.trackFilter) return tracks;
    const { type, value } = this.trackFilter;
    return tracks.filter((track) => {
      if (type === 'album') return this.albumName(track) === value;
      if (type === 'artist') return this.artistName(track) === value;
      if (type === 'genre') return this.genreName(track) === value;
      if (type === 'folder') return this.folderOf(track) === value;
      return true;
    });
  }

  renderFilterChip() {
    const row = this.el.filterRow;
    if (!row) return;
    if (!this.trackFilter) {
      row.hidden = true;
      row.innerHTML = '';
      return;
    }
    row.hidden = false;
    row.innerHTML = `
      <span class="filter-label">Showing</span>
      <button class="filter-chip" data-filter-clear title="Clear filter">
        ${escapeHtml(FILTER_LABELS[this.trackFilter.type] || 'Filter')}: ${escapeHtml(this.trackFilter.value)}
        <span aria-hidden="true">×</span>
      </button>`;
  }

  trackRowHtml(track) {
    const source = track.demo ? 'demo' : 'file';
    return `
      <div class="track-row ${track.id === this.playlist.currentId ? 'is-current' : ''}" data-track-id="${escapeHtml(track.id)}">
        <img src="${escapeHtml(this.albumArt.urlFor(track))}" alt="" loading="lazy">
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
  }

  appendTrackRows(count) {
    const page = this.trackPage;
    if (!page || page.shown >= page.list.length) return 0;
    const slice = page.list.slice(page.shown, page.shown + count);
    if (!slice.length) return 0;
    page.shown += slice.length;
    this.el.trackRows.insertAdjacentHTML('beforeend', slice.map((track) => this.trackRowHtml(track)).join(''));
    return slice.length;
  }

  loadMoreTracks() {
    if (this.currentView !== 'tracks') return;
    const page = this.trackPage;
    if (!page || page.shown >= page.list.length) {
      this.updateTrackMore();
      return;
    }
    this.appendTrackRows(PAGE_SIZE);
    this.updateTrackMore();
    // Keep filling when the footer is still inside the viewport, which happens
    // on tall windows or after the first short page.
    if (page.shown < page.list.length) {
      requestAnimationFrame(() => {
        if (this.currentView !== 'tracks') return;
        const footer = this.el.trackMore.getBoundingClientRect();
        if (footer.top < window.innerHeight + 280) this.loadMoreTracks();
      });
    }
  }

  updateTrackMore() {
    const page = this.trackPage;
    if (!this.el.trackMore) return;
    if (!page || !page.total) {
      this.el.trackMore.hidden = true;
      return;
    }
    this.el.trackMore.hidden = false;
    const done = page.shown >= page.total;
    this.el.trackMoreLabel.textContent = done
      ? `All ${page.total.toLocaleString()} tracks loaded`
      : `Showing ${page.shown.toLocaleString()} of ${page.total.toLocaleString()} tracks`;
    this.el.loadMore.hidden = done;
  }

  renderNow(track) {
    if (!track) {
      this.albumArt.apply(this.el.nowArt, null);
      this.albumArt.apply(this.el.dockArt, null);
      this.albumArt.apply(this.el.dashNowArt, null);
      this.el.nowSource.textContent = 'NO TRACK';
      this.el.nowTitle.textContent = 'Nothing loaded';
      this.el.nowArtist.textContent = 'Import files or restore demos';
      ['nowAlbum', 'nowGenre', 'nowYear', 'nowFormat', 'dockTitle', 'dockArtist'].forEach((key) => {
        this.el[key].textContent = '—';
      });
      this.el.dashNowTitle.textContent = 'Nothing loaded';
      this.el.dashNowArtist.textContent = 'Add music to begin';
      return;
    }

    this.albumArt.apply(this.el.nowArt, track);
    this.albumArt.apply(this.el.dockArt, track);
    this.albumArt.apply(this.el.dashNowArt, track);
    const labels = { demo: 'DEMO SIGNAL', file: 'LOCAL FILE', json: 'IMPORTED JSON', saved: 'LIBRARY' };
    this.el.nowSource.textContent = labels[track.source] || 'LIBRARY';
    this.el.nowTitle.textContent = track.name || 'Untitled';
    this.el.nowArtist.textContent = track.artist || 'Unknown artist';
    this.el.nowAlbum.textContent = track.album || '—';
    this.el.nowGenre.textContent = track.genre || '—';
    this.el.nowYear.textContent = track.year || '—';
    this.el.nowFormat.textContent = track.demo ? 'WEB AUDIO SYNTH' : (extensionOf(track.path || track.name || '').toUpperCase() || '—');
    this.el.dockTitle.textContent = track.name || 'Untitled';
    this.el.dockArtist.textContent = track.artist || 'Unknown artist';
    this.el.dashNowTitle.textContent = track.name || 'Untitled';
    this.el.dashNowArtist.textContent = `${track.artist || 'Unknown artist'} · ${track.album || '—'}`;
    this.el.hudMode.textContent = this.visualizer.mode.toUpperCase();
    document.title = `${track.name || 'Music'} · VanGogh`;
    this.visualizer.setTrack(track);
  }

  updateTransport() {
    this.el.playBtn.textContent = this.player.playing ? '❚❚' : '▶';
    this.el.playBtn.setAttribute('aria-label', this.player.playing ? 'Pause' : 'Play');
    if (this.el.dashPlay) this.el.dashPlay.textContent = this.player.playing ? 'Pause' : 'Play';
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

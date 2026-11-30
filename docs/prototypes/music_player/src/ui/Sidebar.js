import { escapeHtml } from '../utils.js';

/** Rail navigation, import actions and the compact queue. */
export class Sidebar {
  constructor(root, handlers = {}) {
    this.root = root;
    this.handlers = handlers;
    this.toggleButton = this.root.querySelector('#sidebar-toggle');
    this.root.classList.toggle('is-collapsed', Boolean(handlers.initialCollapsed));
    this.syncToggle();
    this.bind();
  }

  bind() {
    const actions = {
      'add-files': 'onImportFiles',
      'add-paths': 'onPathsModal',
      'open-paths': 'onOpenPaths',
      'open-settings': 'onSettings',
      'sidebar-toggle': 'onToggleRail'
    };
    this.root.querySelectorAll('[data-view]').forEach((button) => {
      button.addEventListener('click', () => this.handlers.onView?.(button.dataset.view));
    });
    Object.entries(actions).forEach(([id, handler]) => {
      this.root.querySelector(`#${id}`)?.addEventListener('click', () => this.handlers[handler]?.());
    });
    this.root.querySelector('#playlist-mini')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-track-id]');
      if (button) this.handlers.onTrackSelect?.(button.dataset.trackId);
    });
  }

  setView(view) {
    this.root.querySelectorAll('[data-view]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.view === view);
    });
  }

  syncToggle() {
    if (!this.toggleButton) return;
    const collapsed = this.root.classList.contains('is-collapsed');
    this.toggleButton.textContent = collapsed ? '›' : '‹';
    this.toggleButton.setAttribute('aria-expanded', String(!collapsed));
    this.toggleButton.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
    this.toggleButton.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  }

  toggleRail(collapsed = !this.root.classList.contains('is-collapsed')) {
    this.root.classList.toggle('is-collapsed', collapsed);
    this.syncToggle();
    return this.root.classList.contains('is-collapsed');
  }

  render(playlist, library) {
    const trackCount = this.root.querySelector('#track-count');
    const pathCount = this.root.querySelector('#path-count');
    if (trackCount) trackCount.textContent = String(library.tracks.length);
    if (pathCount) pathCount.textContent = String(library.paths.length);

    const mini = this.root.querySelector('#playlist-mini');
    if (!mini) return;
    const tracks = playlist.tracks.slice(0, 8);
    mini.innerHTML = tracks.length
      ? tracks.map((track) => `
          <button class="mini-track ${track.id === playlist.currentId ? 'is-current' : ''}" data-track-id="${escapeHtml(track.id)}" title="${escapeHtml(track.name)}">
            <span class="mini-dot"></span>
            <span class="mini-name">${escapeHtml(track.name || 'Untitled')}</span>
          </button>`).join('')
      : '<div class="vendor-line">Queue is empty. Import files or restore the demo tracks.</div>';
  }
}

export const AUDIO_EXTENSIONS = new Set([
  'mp3', 'wav', 'ogg', 'oga', 'm4a', 'mp4', 'aac', 'flac', 'opus',
  'webm', 'aiff', 'aif', 'wma', 'mid', 'midi'
]);

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function fmtTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtBytes(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function fmtDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

export function hashString(value = '') {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function initials(value = '') {
  return String(value)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('') || '♪';
}

export function extensionOf(name = '') {
  const clean = String(name).split(/[?\\/]/).pop() || '';
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
}

export function isAudioName(name) {
  return AUDIO_EXTENSIONS.has(extensionOf(name));
}

async function readDirectoryEntries(directory) {
  const reader = directory.createReader();
  const entries = [];
  // readEntries returns batches; an empty batch means the directory is done.
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) return entries;
    entries.push(...batch);
  }
}

function withRelativePath(file, relativePath) {
  try {
    Object.defineProperty(file, 'webkitRelativePath', { value: relativePath, configurable: true });
  } catch { /* File objects may be frozen; name fallback still works */ }
  return file;
}

async function collectEntry(entry, prefix, files) {
  if (!entry) return;
  const name = entry.name || '';
  const relativePath = prefix ? `${prefix}/${name}` : name;
  if (entry.isFile) {
    if (!isAudioName(name)) return;
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    files.push(withRelativePath(file, relativePath));
    return;
  }
  if (entry.isDirectory) {
    const children = await readDirectoryEntries(entry);
    for (const child of children) await collectEntry(child, relativePath, files);
  }
}

/** Audio files from a drop, walking dropped directories recursively. */
export async function audioFilesFromDataTransfer(dataTransfer) {
  const files = [];
  const seen = new Set();
  const add = (file) => {
    if (!file || !isAudioName(file.name)) return;
    const key = `${file.webkitRelativePath || file.path || file.name}|${file.size}|${file.lastModified}`;
    if (seen.has(key)) return;
    seen.add(key);
    files.push(file);
  };

  const entries = Array.from(dataTransfer?.items || [])
    .map((item) => item.webkitGetAsEntry?.())
    .filter(Boolean);
  for (const entry of entries) {
    await collectEntry(entry, '', files);
  }
  // Some hosts expose `files` but no usable entries (text drops, shortcuts,
  // older WebViews). Merge them instead of losing those drops entirely.
  Array.from(dataTransfer?.files || []).forEach(add);
  return files;
}

/** Decodes a `file://` URI into the path a desktop host would understand. */
export function pathFromFileUrl(value) {
  const text = String(value || '').trim();
  if (!/^file:/i.test(text)) return text;
  try {
    const url = new URL(text);
    let path = decodeURIComponent(url.pathname);
    if (/^\/[A-Za-z]:[\\/]/.test(path)) path = path.slice(1);
    return path.replace(/\//g, '\\');
  } catch {
    return text.replace(/^file:\/\//i, '').replace(/^\/+/, '');
  }
}

/** Absolute Windows/UNC or POSIX paths dropped as plain text. */
export function pathsFromDataTransfer(dataTransfer) {
  const raw = [
    dataTransfer?.getData?.('text/uri-list'),
    dataTransfer?.getData?.('text/plain')
  ].filter(Boolean).join('\n');
  if (!raw.trim()) return [];
  return raw
    .split(/[\r\n]+/)
    .map((line) => pathFromFileUrl(line.trim().replace(/^['"]|['"]$/g, '')))
    .filter((line) => /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(line))
    .filter((line, index, all) => all.indexOf(line) === index);
}

export function fileNameFromPath(path = '') {
  return String(path).replace(/\\/g, '/').split('/').filter(Boolean).pop() || path;
}

export function shuffled(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function debounce(fn, wait = 160) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function downloadJSON(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Could not read file'));
    reader.readAsText(file);
  });
}

/**
 * Optional vendor loader.
 *
 * The prototype runs from a plain static server: these libraries are loaded
 * from a pinned CDN, one at a time, and every consumer treats `null` as a
 * signal to use its built-in fallback. `npm install` is optional — it gives
 * offline copies for Vite, but nothing here requires a build step.
 */

const SOURCES = {
  gsap: {
    type: 'module',
    url: 'https://cdn.jsdelivr.net/npm/gsap@3.13.0/+esm'
  },
  three: {
    type: 'module',
    url: 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js'
  },
  wavesurfer: {
    type: 'module',
    url: 'https://cdn.jsdelivr.net/npm/wavesurfer.js@7.10.1/dist/wavesurfer.esm.js'
  },
  howler: {
    type: 'script',
    url: 'https://cdn.jsdelivr.net/npm/howler@2.2.4/dist/howler.min.js',
    global: 'Howler'
  },
  jsmediatags: {
    type: 'script',
    url: 'https://cdn.jsdelivr.net/npm/jsmediatags@3.9.7/dist/jsmediatags.min.js',
    global: 'jsmediatags'
  },
  // Borewit/music-metadata: richer tag + cover extraction across formats.
  musicmetadata: {
    type: 'module',
    url: 'https://cdn.jsdelivr.net/npm/music-metadata@11.16.1/+esm'
  },
  butterchurn: {
    type: 'script',
    url: 'https://cdn.jsdelivr.net/npm/butterchurn@2.6.7/lib/butterchurn.min.js',
    global: 'butterchurn'
  },
  butterchurnPresets: {
    type: 'script',
    url: 'https://cdn.jsdelivr.net/npm/butterchurn-presets@2.4.7/lib/butterchurnPresets.min.js',
    global: 'butterchurnPresets'
  }
};

const cache = new Map();
const status = Object.fromEntries(Object.keys(SOURCES).map((key) => [key, 'idle']));

function loadScript(url, globalName) {
  return new Promise((resolve, reject) => {
    if (window[globalName]) {
      resolve(window[globalName]);
      return;
    }
    const existing = document.querySelector(`script[data-vendor="${globalName}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(window[globalName]), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${url}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.dataset.vendor = globalName;
    script.addEventListener('load', () => resolve(window[globalName] || null), { once: true });
    script.addEventListener('error', () => reject(new Error(`Failed to load ${url}`)), { once: true });
    document.head.append(script);
  });
}

/** Returns the library object, or `null` when the CDN is unreachable. */
export async function loadVendor(name) {
  if (!SOURCES[name]) return null;
  if (cache.has(name)) return cache.get(name);

  const source = SOURCES[name];
  const task = (async () => {
    try {
      let value = source.type === 'script'
        ? await loadScript(source.url, source.global)
        : await import(/* @vite-ignore */ source.url);
      // Howler's UMD build exposes the manager as `Howler` and the constructor
      // as a separate `Howl` global; keep both on one vendor object.
      if (name === 'howler' && value && window.Howl) value.Howl = window.Howl;
      // jsdelivr's UMD→ESM wrappers expose the API on `default`.
      if ((name === 'gsap' || name === 'butterchurn') && value?.default) value = value.default;
      status[name] = value ? 'ready' : 'unavailable';
      return value || null;
    } catch (error) {
      status[name] = 'fallback';
      console.warn(`[vendor] ${name} unavailable; using fallback.`, error);
      return null;
    }
  })();

  cache.set(name, task);
  return task;
}

export async function loadVendors(names) {
  const entries = await Promise.all(names.map(async (name) => [name, await loadVendor(name)]));
  return Object.fromEntries(entries);
}

export function getVendorStatus() {
  return { ...status };
}

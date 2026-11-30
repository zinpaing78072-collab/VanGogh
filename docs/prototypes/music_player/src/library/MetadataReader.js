import { fileNameFromPath } from '../utils.js';

const TAGS = ['title', 'artist', 'album', 'genre', 'year', 'track', 'picture'];

function decodeText(bytes, encoding) {
  if (!bytes.length) return '';
  try {
    if (encoding === 1) {
      const hasBE = bytes[0] === 0xfe && bytes[1] === 0xff;
      const hasLE = bytes[0] === 0xff && bytes[1] === 0xfe;
      const offset = hasBE || hasLE ? 2 : 0;
      const label = hasLE || (!hasBE && !hasLE) ? 'utf-16le' : 'utf-16be';
      return new TextDecoder(label).decode(bytes.subarray(offset)).replace(/\0+$/, '');
    }
    if (encoding === 2) return new TextDecoder('utf-16be').decode(bytes).replace(/\0+$/, '');
    if (encoding === 3) return new TextDecoder('utf-8').decode(bytes).replace(/\0+$/, '');
    return new TextDecoder('latin1').decode(bytes).replace(/\0+$/, '');
  } catch {
    return new TextDecoder('latin1').decode(bytes).replace(/\0+$/, '');
  }
}

function syncSafe(bytes, offset) {
  return ((bytes[offset] & 0x7f) << 21)
    | ((bytes[offset + 1] & 0x7f) << 14)
    | ((bytes[offset + 2] & 0x7f) << 7)
    | (bytes[offset + 3] & 0x7f);
}

function decodePicture(bytes) {
  if (!bytes.length) return null;
  const encoding = bytes[0];
  let cursor = 1;
  const mimeEnd = bytes.indexOf(0, cursor);
  if (mimeEnd < 0) return null;
  const mime = new TextDecoder('latin1').decode(bytes.subarray(cursor, mimeEnd));
  cursor = mimeEnd + 1 + 1; // skip picture type
  const terminator = encoding === 1 || encoding === 2 ? [0, 0] : [0];
  while (cursor < bytes.length) {
    let matched = true;
    for (let i = 0; i < terminator.length; i += 1) {
      if (bytes[cursor + i] !== terminator[i]) { matched = false; break; }
    }
    if (matched) { cursor += terminator.length; break; }
    cursor += 1;
  }
  const data = bytes.subarray(cursor);
  if (!data.length) return null;
  return URL.createObjectURL(new Blob([data], { type: mime || 'image/jpeg' }));
}

/** Minimal ID3v2 reader used when no richer reader can be loaded. */
function parseId3(buffer) {
  const bytes = new Uint8Array(buffer);
  const meta = { title: '', artist: '', album: '', genre: '', year: '', track: '', artUrl: null };
  if (bytes.length < 10 || String.fromCharCode(...bytes.subarray(0, 3)) !== 'ID3') return meta;

  const version = bytes[3];
  const total = syncSafe(bytes, 6);
  let offset = 10;
  const end = Math.min(bytes.length, 10 + total);

  while (offset + 10 < end) {
    const id = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const size = version === 4 ? syncSafe(bytes, offset + 4) : ((bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]);
    const body = bytes.subarray(offset + 10, offset + 10 + size);
    offset += 10 + size;
    if (size <= 0) continue;

    if (id === 'APIC' || id === 'PIC') {
      meta.artUrl = decodePicture(body);
      continue;
    }
    if (!/^T/.test(id)) continue;
    const value = decodeText(body.subarray(1), body[0]).trim();
    if (!value) continue;
    if (id === 'TIT2' || id === 'TT2') meta.title = value;
    else if (id === 'TPE1' || id === 'TP1') meta.artist = value;
    else if (id === 'TALB' || id === 'TAL') meta.album = value;
    else if (id === 'TCON' || id === 'TCO') meta.genre = value;
    else if (id === 'TYER' || id === 'TYE' || id === 'TDRC') meta.year = value.slice(0, 4);
    else if (id === 'TRCK' || id === 'TRK') meta.track = value.split('/')[0];
  }
  return meta;
}

function artUrlFromPicture(picture) {
  if (!picture?.data?.length) return null;
  const data = picture.data instanceof Uint8Array ? picture.data : new Uint8Array(picture.data);
  const type = picture.format || picture.mime || 'image/jpeg';
  try { return URL.createObjectURL(new Blob([data], { type })); }
  catch { return null; }
}

function normalizeGenre(genre) {
  if (Array.isArray(genre)) return genre.filter(Boolean).join(', ');
  return genre ? String(genre) : '';
}

function normalizeText(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.filter(Boolean).join(', ');
  return String(value);
}

/* ------------------------------------------------------------------ readers */

/** music-metadata (Borewit/music-metadata): parse a browser File. */
async function readWithMusicMetadata(file, reader, base) {
  const meta = await reader.parseBlob(file);
  const common = meta?.common || {};
  const pictures = Array.isArray(common.picture) ? common.picture : [];
  const cover = (reader.selectCover?.(pictures)) || pictures.find((p) => p?.data?.length) || pictures[0] || null;

  const track = common.track || {};
  const disk = common.disk || {};
  const artist = normalizeText(common.artist) || normalizeText(common.albumartist) || base.artist;
  const title = normalizeText(common.title) || base.name;
  const album = normalizeText(common.album) || base.album;
  const genre = normalizeGenre(common.genre);
  const year = common.year != null ? String(common.year) : (common.date ? String(common.date).slice(0, 4) : '');

  return {
    ...base,
    name: title,
    artist,
    albumArtist: normalizeText(common.albumartist),
    album,
    genre,
    year,
    track: track.no != null ? String(track.no) : normalizeText(common.track),
    trackTotal: track.of != null ? String(track.of) : '',
    disk: disk.no != null ? String(disk.no) : '',
    diskTotal: disk.of != null ? String(disk.of) : '',
    composer: normalizeText(common.composer),
    comment: normalizeText(common.comment),
    label: normalizeText(common.label),
    artUrl: artUrlFromPicture(cover),
    pictures: pictures.length ? pictures.map((p) => ({ format: p.format, type: p.type, description: p.description })) : [],
    // Keep the full native tag map for anything not surfaced above.
    native: meta?.native || null,
    format: meta?.format || null
  };
}

/** jsmediatags fallback. */
async function readWithJsMediaTags(file, reader, base) {
  const tags = await new Promise((resolve, reject) => {
    new reader.Reader(file)
      .setTagsToRead(TAGS)
      .read({ onSuccess: resolve, onError: reject });
  });
  const picture = tags.picture;
  return {
    ...base,
    name: String(tags.title || base.name),
    artist: String(tags.artist || base.artist),
    album: String(tags.album || base.album),
    genre: String(tags.genre || ''),
    year: String(tags.year || ''),
    track: String(tags.track || ''),
    artUrl: picture?.data
      ? URL.createObjectURL(new Blob([new Uint8Array(picture.data)], { type: picture.format || 'image/jpeg' }))
      : null
  };
}

/** Reads all available metadata from a File. Never rejects. */
export async function readMetadata(file, reader = null) {
  const fallbackName = fileNameFromPath(file.webkitRelativePath || file.name || file.path || 'Unknown track');
  const base = {
    name: fallbackName.replace(/\.[^.]+$/, ''),
    artist: 'Unknown artist',
    album: 'Unknown album',
    genre: '',
    year: '',
    track: '',
    artUrl: null
  };

  // 1) Borewit/music-metadata.
  if (reader?.parseBlob) {
    try { return await readWithMusicMetadata(file, reader, base); }
    catch { /* fall through to the next reader */ }
  }

  // 2) jsmediatags, if that's what was loaded.
  if (reader?.Reader) {
    try { return await readWithJsMediaTags(file, reader, base); }
    catch { /* fall through to the local parser */ }
  }

  // 3) Minimal built-in ID3v2 reader.
  try {
    const parsed = parseId3(await file.slice(0, 4 * 1024 * 1024).arrayBuffer());
    return {
      ...base,
      name: parsed.title || base.name,
      artist: parsed.artist || base.artist,
      album: parsed.album || base.album,
      genre: parsed.genre,
      year: parsed.year,
      track: parsed.track,
      artUrl: parsed.artUrl
    };
  } catch {
    return base;
  }
}

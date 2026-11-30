# Music player — standalone prototype

A no-IPC, no-build music player prototype under `docs/prototypes/music_player/`.
It uses the real VanGogh role tokens and three shipped skins, plus Web Audio,
Three.js, GSAP, Howler.js, WaveSurfer.js and Butterchurn. Every optional library
has a native fallback, so the page still plays and draws if the CDN is offline.

Nothing here imports `frontend/` or `src/main/java/`. It is a review artifact.

## Run it

```sh
# from the repo root
jwebserver -p 8642 -b 127.0.0.1 -d .
# open http://127.0.0.1:8642/docs/prototypes/music_player/index.html
```

Or with Python: `python -m http.server 8642` from the repo root.

`package.json` pins the CDN versions and adds an optional Vite dev server:

```sh
cd docs/prototypes/music_player
npm install
npm run dev
```

Opening `index.html` directly from `file://` works for the UI, but saved URL
paths and folder scanning behave better over a real server.

## Three sample designs

The header switch applies all three instantly; each is also bookmarkable:

| URL | Design | Visual language |
|---|---|---|
| `index.html?design=starry` | **Starry Night** (default) | Frosted blue glass, gold accent, soft backdrop and grain |
| `index.html?design=liquidneon` | **Liquid Neon** | Flat near-black fills, magenta/cyan 1px edges, HUD brackets, mono labels, cut-corner buttons — no gradients |
| `index.html?design=darkplatinum` | **Dark Platinum** | Smoked graphite glass, silver hairlines, metallic engraved headings and tabular numerals |

Tokens live in `src/styles/main.css` as `[data-design="…"]` blocks. Themes only
recolor; structure stays in `main.css` / `player.css` / `visualizer.css`.

## What works

- **Playback:** Howler.js first (Web Audio decode, with an automatic HTML5 streaming retry for formats the decoder rejects), native `<audio>` fallback. Blob imports pass an explicit format hint so Howler opens dragged files; unknown codecs are handed to the browser to decode. Play / pause / stop, previous / next, shuffle, repeat (off / all / one), seek, volume, playback speed.
- **Library:** import audio files, drop a folder to scan every subfolder for songs, search, sort by date/name/artist/album/genre/year/path/size, remove tracks, restore three generated demo tracks. There is no separate scan button.
- **Metadata:** title, artist, album, album-artist, genre, year, track/disk, composer, comment, label and embedded cover art via **music-metadata** (Borewit/music-metadata), with jsmediatags and a local ID3v2 reader as fallbacks. Tracks without art get a generated SVG cover.
- **Paths:** save unlimited file paths from a textarea (one per line) or a JSON array, export/import the whole library as JSON, link saved paths in bulk.
- **Visualizers:** spectrum bars, WaveSurfer waveform + oscilloscope, circular spectrum, bass particles, Butterchurn MilkDrop presets (with a canvas kaleidoscope fallback), and a Three.js audio-reactive object with procedural shapes and drag-to-rotate.
- **Equalizer:** five peaking bands with Flat / Bass / Vocal / Treble / LateNight presets, inserted between the audio source and analyser.
- **Fullscreen** visualizer, HUD readout, keyboard shortcuts and `prefers-reduced-motion` handling.

### Keyboard

`Space` play/pause · `,` previous · `.` next · `0` stop · `S` shuffle ·
`R` repeat · `V` cycle visualizer · `F` fullscreen · `↑/↓` volume ·
`←/→` seek ±5 s · `/` search · `Esc` close overlay.

### Drop scanning and sorting

Drop a folder anywhere on the page: every nested folder is read and all audio
files are added to the library with their relative path as metadata. Dropping a
literal path such as `C:\eclipse\workshop\music_player` saves it and asks the
host to scan it when `window.vangoghMusicHost.scanFolder(path)` is available;
otherwise the browser opens its directory picker so the files can be read. The
old “Scan music folder” button is gone. In **All tracks**, use the **Sort**
select and the direction button to order by date added, name, artist, album,
genre, year, file path or file size; the choice is persisted with the rest of
the settings. The sidebar rail toggle is also persisted.

## Saved-path JSON

The path example from your prompt is stored verbatim. `library.example.json`
shows the shape; the **Settings → Export JSON** button writes the same format.

```json
{
  "version": 1,
  "paths": [
    "C:\\Users\\ASUS\\AppData\\Local\\Packages\\12030rocksdanister.LivelyWallpaper_97hta09mmv6hy\\LocalCache\\Local\\Lively Wallpaper\\Library\\wallpapers\\spfaevge.qza",
    "D:\\Music\\Albums\\Afterimage\\01-neon-rain.mp3"
  ],
  "settings": { "design": "liquidneon", "visualizer": "spectrum" }
}
```

Browser sandbox rule: a page cannot open an arbitrary Windows path by string.
Saved paths are persisted and listed, and `Link` tries to attach them, but real
disk playback requires either re-selecting the file, an `http(s)`/`blob:` URL, or
a host webview that grants local-file access. Known audio extensions are
`mp3 wav ogg m4a aac flac opus webm aiff wma mid`; browser decoding varies by
platform (FLAC/WMA are not universal).

## File map

```
music-player/
├── index.html                 shell + all three design switch controls
├── package.json               pinned versions, optional Vite server
├── library.example.json       sample saved-path JSON
├── README.md
├── assets/
│   ├── backgrounds/           three SVG skies (one per design)
│   ├── icons/                 SVG control sprite
│   └── models/                note about procedural/GLTF models
└── src/
    ├── main.js                boot, vendor loading, wiring
    ├── vendor.js              CDN loader with fallback contract
    ├── utils.js               time/format/JSON helpers
    ├── audio/                 AudioPlayer, AudioAnalyzer, Playlist, Equalizer
    ├── visualizer/            manager + five renderers
    ├── 3d/                    scene, model loader/controller, animation
    ├── library/               MusicLibrary, MetadataReader, AlbumArt
    ├── ui/                    PlayerController, Sidebar, Settings
    └── styles/                main.css, player.css, visualizer.css
```

## Fallback matrix

| Library | Used for | Without it |
|---|---|---|
| Howler | buffered playback, HTML5 streaming retry with analyser re-attach | `<audio>` + `MediaElementAudioSourceNode` |
| WaveSurfer.js | decoded waveform | canvas FFT waveform + oscilloscope |
| GSAP | mode/camera transitions | linear lerp / instant switch |
| Three.js | 3D object | 2D rotating wireframe |
| Butterchurn + presets | MilkDrop | canvas kaleidoscope with preset names |
| jsmediatags | ID3/art reads | built-in ID3v2 parser + generated cover |

The demo tracks are generated Web Audio oscillator patterns, so every
visualizer and transport control can be exercised before importing any file.

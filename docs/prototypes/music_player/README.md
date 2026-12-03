# Music player — standalone prototype

A no-IPC, no-build music player prototype under `docs/prototypes/music_player/`.
It uses the real VanGogh role tokens and three shipped skins, plus Web Audio,
Three.js, GSAP, Howler.js, WaveSurfer.js and Butterchurn. Every optional library
has a native fallback, so the page still plays and draws if the CDN is offline.

Nothing here imports `frontend/` or `src/main/java/`. It is a review artifact
meant to be folded into the main VanGogh shell, so it deliberately has **no app
sidebar, no page theme switch and no saved-path management**.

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

Opening `index.html` directly from `file://` works for the UI, but folder
scanning behaves better over a real server.

## Shell

- **One top bar.** Brand, the music nav (Home, All tracks, Albums, Artists,
  Genres, Folders, Queue, Now playing), then **+**, notifications and the user
  menu. There is no second sidebar because the main app provides that chrome.
- **+ panel.** Opens a small dropdown with an **Open folder…** button and a
  dedicated drop zone. Only that drop zone accepts drag-and-drop; dropping
  anywhere else is ignored with a hint instead of covering the whole page.
- **Notifications.** Local activity feed (welcome, import complete, library
  cleared). Opening the panel marks everything read; the badge tracks unread.
- **User menu.** Settings (EQ, JSON I/O, enhancer status, shortcuts), export /
  import library JSON and clear library.
- **Theme.** No in-page selector. The host or a `?design=starry`,
  `?design=liquidneon` or `?design=darkplatinum` URL chooses the skin.

## Dashboard

`Home` is the first view:

- Three **top collection** cards — albums, or folders when a track has no album.
  Each card shows its cover, the collection artist / folder path, and its first
  four tracks with one-click play.
- **Recently added** list with generated covers.
- **On the deck** card with the current track and a Play/Pause control.
- Browse chips for All tracks, Albums, Artists, Genres, Folders and Queue.

Every collection card opens the track list pre-filtered to that album, artist,
genre or folder. A removable filter chip shows what is being viewed.

## Large libraries

The track list paints **50 rows at a time**. An IntersectionObserver loads the
next 50 when the footer scrolls near the viewport, and the footer also has a
**Load more** button. A 3,000-file library opens quickly instead of building
3,000 rows, and artwork is generated lazily only for rows that exist. Queue rows
use the same 50-row paging.

## What works

- **Playback:** Howler.js first (Web Audio decode, with an automatic HTML5
  streaming retry for formats the decoder rejects), native `<audio>` fallback.
  Play / pause / stop, previous / next, shuffle, repeat (off / all / one), seek,
  volume and playback speed.
- **Library:** add a folder (recursively) through **+**, drop audio files on the
  panel, search, sort by date/name/artist/album/genre/year/path/size, remove
  tracks and restore three generated demo tracks.
- **Metadata:** title, artist, album, album-artist, genre, year, track/disk,
  composer, comment, label and embedded cover art via **music-metadata**, with
  jsmediatags and a local ID3v2 reader as fallbacks. Tracks without art get a
  generated SVG cover.
- **Collection views:** album, artist, genre and folder grids built from the
  library on demand; queue view reflects the current playlist order.
- **Visualizers:** spectrum bars, WaveSurfer waveform + oscilloscope, circular
  spectrum, bass particles, Butterchurn MilkDrop presets (with a canvas
  kaleidoscope fallback), and a Three.js audio-reactive object.
- **Equalizer:** five peaking bands with Flat / Bass / Vocal / Treble /
  LateNight presets.
- **Fullscreen** visualizer, HUD readout, keyboard shortcuts and
  `prefers-reduced-motion` handling.

### Keyboard

`Space` play/pause · `,` previous · `.` next · `0` stop · `S` shuffle ·
`R` repeat · `V` cycle visualizer · `F` fullscreen · `↑/↓` volume ·
`←/→` seek ±5 s · `/` search · `Esc` close overlay.

## Library JSON

**Settings → Export JSON** writes metadata for every track. Import merges the
same shape; audio files themselves are never embedded. `library.example.json`
shows the shape:

```json
{
  "version": 1,
  "settings": { "visualizer": "spectrum", "sortBy": "date-added" },
  "tracks": [
    {
      "id": "demo-1",
      "name": "Neon Rain",
      "artist": "Kairo Signal",
      "album": "Afterimage",
      "genre": "Synthwave",
      "year": "2024",
      "source": "demo",
      "demo": true
    }
  ]
}
```

Browser sandbox rule: a page cannot open an arbitrary Windows path by string.
The **+** panel asks for real `File` handles through the folder picker, so the
scanner can walk every nested folder. A host webview can still provide
`window.vangoghMusicHost.scanFolder(path)` for path drops that arrive as text.

Known audio extensions are `mp3 wav ogg m4a aac flac opus webm aiff wma mid`;
browser decoding varies by platform (FLAC/WMA are not universal).

## File map

```
music-player/
├── index.html                 shell, top bar, dashboard and views
├── package.json               pinned versions, optional Vite server
├── library.example.json       sample library JSON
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
    ├── ui/                    PlayerController, Settings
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

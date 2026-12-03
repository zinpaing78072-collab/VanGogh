import type { Track } from "../../lib/music";

/**
 * The demo library.
 *
 * Sixty rows, five albums: enough to exercise the 50-row first page without
 * shipping an audio file or an import button that cannot work yet. Every row is
 * marked `demo` and has no path, so a later index slice can replace this list
 * wholesale without the view changing shape.
 */
interface DemoAlbum {
  album: string;
  artist: string;
  genre: string;
  year: number;
  titles: string[];
}

const ALBUMS: DemoAlbum[] = [
  {
    album: "Afterimage",
    artist: "Kairo Signal",
    genre: "Synthwave",
    year: 2024,
    titles: [
      "Neon Rain",
      "Chrome Horizon",
      "Static Bloom",
      "Midnight Relay",
      "Glass District",
      "Vector Hearts",
      "Slow Voltage",
      "Afterimage",
      "Night Circuit",
      "Blue Frequency",
      "Last Transmission",
      "Parallel Lines",
    ],
  },
  {
    album: "Low Tide Theory",
    artist: "Paper Meridian",
    genre: "Ambient",
    year: 2023,
    titles: [
      "Slow Orbit",
      "Salt Air",
      "Tidal Glass",
      "Driftwood",
      "Low Tide Theory",
      "Soft Current",
      "Harbor Lights",
      "Undertow",
      "Pale Horizon",
      "Estuary",
      "Weather Report",
      "Still Water",
    ],
  },
  {
    album: "Room Tone",
    artist: "Vale & Ash",
    genre: "Indie Folk",
    year: 2022,
    titles: [
      "Room Tone",
      "Paper Lanterns",
      "Winter Kitchen",
      "Two Rivers",
      "Porch Light",
      "Ash & Ember",
      "Quiet Company",
      "The Long Way Home",
      "Small Hours",
      "Cinnamon Sky",
      "Old Maps",
      "Come Morning",
    ],
  },
  {
    album: "Signal Garden",
    artist: "Juniper Static",
    genre: "Dream Pop",
    year: 2025,
    titles: [
      "Signal Garden",
      "Violet Hour",
      "Hologram",
      "Honey Static",
      "Glasshouse",
      "Soft Focus",
      "Satellite Hearts",
      "Bloom in Reverse",
      "Night Garden",
      "Echo Chamber",
      "Lavender Noise",
      "First Light",
    ],
  },
  {
    album: "Copper Skies",
    artist: "Miro Vale",
    genre: "Jazz",
    year: 2021,
    titles: [
      "Copper Skies",
      "Blue Note Avenue",
      "Late Set",
      "Smoke & Brass",
      "Corner Table",
      "Autumn Standard",
      "Quiet Swing",
      "Fifth Street",
      "Night Train Home",
      "Paper Moon",
      "Warm Signal",
      "Last Call",
    ],
  },
];

export const DEMO_TRACKS: Track[] = ALBUMS.flatMap((album, albumIndex) =>
  album.titles.map((title, trackIndex) => ({
    id: `demo-${albumIndex + 1}-${trackIndex + 1}`,
    title,
    artist: album.artist,
    album: album.album,
    genre: album.genre,
    year: album.year,
    // Deterministic, 2:30ΓÇô5:19, so the list and the dock show realistic times.
    duration: 150 + ((albumIndex * 37 + trackIndex * 23) % 170),
    path: "",
    demo: true,
  }))
);

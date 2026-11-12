import { EqBand, EqPresetName, Playlist, Track } from '../types/music';

const ART_MIDNIGHT = '/src/assets/images/album_midnight_drive_1794330721105.jpg';
const ART_FOCUS = '/src/assets/images/album_focus_flow_1794330722025.jpg';
const ART_ACOUSTIC = '/src/assets/images/album_morning_acoustic_1794330721716.jpg';
const ART_SYNTH = '/src/assets/images/album_synth_horizon_1794330721835.jpg';
const ART_SOUL = '/src/assets/images/album_velvet_soul_1794330723965.jpg';
const ART_NORDIC = '/src/assets/images/album_nordic_ambient_1794330723137.jpg';

export const DEFAULT_ARTWORKS = [
  ART_MIDNIGHT,
  ART_FOCUS,
  ART_ACOUSTIC,
  ART_SYNTH,
  ART_SOUL,
  ART_NORDIC,
];

export const INITIAL_TRACKS: Track[] = [
  {
    id: 'trk-01',
    title: 'Neon Rain on Shinjuku Glass',
    artist: 'Kaito Takahashi',
    album: 'Midnight Commute',
    duration: 214,
    artwork: ART_MIDNIGHT,
    mood: 'Late Night',
    genre: 'Lo-Fi Electronic',
    year: 2025,
    plays: '18.4M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Wipers sweep the sodium glow across the windshield pane' },
      { time: 14, text: 'Every red tail-light dissolves into silver city rain' },
      { time: 28, text: 'Midnight train above the overpass, low hum beneath the street' },
      { time: 44, text: 'Tape reel spinning slowly to a calm electric beat' },
      { time: 62, text: 'Leave the noise behind the tunnel, let the warm chords breathe' },
      { time: 80, text: 'Shadows drift along the asphalt, nowhere left to leave' },
      { time: 100, text: 'Neon reflections ripple through the quiet avenue' },
      { time: 125, text: 'Hold the signal steady till the morning breaks into view' },
    ],
    synth: {
      bpm: 84,
      rootHz: 220,
      chords: [
        [0, 3, 7, 10],
        [-4, 0, 3, 7],
        [-7, -4, 0, 3],
        [-5, -2, 2, 5],
      ],
      bassPattern: [0, 0, -4, -7],
      style: 'lofi',
    },
  },
  {
    id: 'trk-02',
    title: 'Concrete Sunbeams',
    artist: 'Sora & The Studio Quartet',
    album: 'Brutalist Afternoon',
    duration: 242,
    artwork: ART_FOCUS,
    mood: 'Focus',
    genre: 'Minimalist Instrumental',
    year: 2026,
    plays: '9.2M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Instrumental piece — clean Rhodes & soft felt piano motif' },
      { time: 20, text: 'Warm afternoon sunlight crosses the concrete hall' },
      { time: 52, text: 'Steady pulse for deep reading, coding, and studio flow' },
      { time: 95, text: 'Harmonic bridge rises gently with filtered tape reverb' },
      { time: 145, text: 'Gradual fade back into calm architectural stillness' },
    ],
    synth: {
      bpm: 76,
      rootHz: 261.63,
      chords: [
        [0, 4, 7, 11],
        [-3, 0, 4, 7],
        [5, 9, 12, 16],
        [7, 11, 14, 17],
      ],
      bassPattern: [0, -3, 5, 7],
      style: 'ambient',
    },
  },
  {
    id: 'trk-03',
    title: 'Cedar & Frosted Panes',
    artist: 'Clara Lindqvist',
    album: 'October Sketches',
    duration: 196,
    artwork: ART_ACOUSTIC,
    mood: 'Chill',
    genre: 'Indie Folk',
    year: 2025,
    plays: '14.1M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Kettle steaming by the doorway while the orchard wakes' },
      { time: 16, text: 'Dust motes turning slow above the old oak floorboards' },
      { time: 34, text: 'Six nylon strings still hold the warmth of yesterday' },
      { time: 54, text: 'Paper notebook open to an unwritten second verse' },
      { time: 78, text: 'Quiet autumn morning slows the rush of everything' },
      { time: 105, text: 'Let the winter wait outside the windowpane a while' },
    ],
    synth: {
      bpm: 92,
      rootHz: 196,
      chords: [
        [0, 4, 7, 12],
        [5, 9, 12, 17],
        [-5, -1, 2, 7],
        [0, 4, 7, 11],
      ],
      bassPattern: [0, 5, -5, 0],
      style: 'acoustic',
    },
  },
  {
    id: 'trk-04',
    title: 'Dusk Over Mojave',
    artist: 'Vespera Analog',
    album: 'Horizon Line',
    duration: 228,
    artwork: ART_SYNTH,
    mood: 'Energize',
    genre: 'Melodic Synthwave',
    year: 2026,
    plays: '24.8M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Heat waves fading from the ridge as indigo takes hold' },
      { time: 18, text: 'Analog arpeggio climbing up the canyon wall' },
      { time: 38, text: 'Highway markers flashing past at eighty miles an hour' },
      { time: 60, text: 'Terracotta skyline burning bright before the dark' },
      { time: 86, text: 'Open throttle down the straightaway toward the stars' },
      { time: 118, text: 'Keep the signal burning clear across the desert floor' },
    ],
    synth: {
      bpm: 118,
      rootHz: 146.83,
      chords: [
        [0, 3, 7, 10],
        [-2, 2, 5, 10],
        [-4, 0, 3, 7],
        [-5, -2, 2, 5],
      ],
      bassPattern: [0, 0, -2, -4],
      style: 'synthwave',
    },
  },
  {
    id: 'trk-05',
    title: '33 RPM Tungsten',
    artist: 'Marcus Vance',
    album: 'Tube Amp Sessions',
    duration: 205,
    artwork: ART_SOUL,
    mood: 'Chill',
    genre: 'Neo-Soul',
    year: 2024,
    plays: '31.6M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Needle drops softly in the warm groove of side A' },
      { time: 15, text: 'Vacuum tubes glowing amber on the cedar shelf' },
      { time: 32, text: 'Pocket drum groove sitting right behind the beat' },
      { time: 50, text: 'Velvet electric piano answering the horn line' },
      { time: 72, text: 'No rush tonight, let the whole record spin through' },
      { time: 98, text: 'Warm vinyl crackle under midnight conversation' },
    ],
    synth: {
      bpm: 88,
      rootHz: 174.61,
      chords: [
        [0, 4, 7, 11],
        [-3, 0, 4, 7],
        [2, 5, 9, 12],
        [-5, -1, 2, 5],
      ],
      bassPattern: [0, -3, 2, -5],
      style: 'soul',
    },
  },
  {
    id: 'trk-06',
    title: 'Basalt & Mist',
    artist: 'Henrik Solberg',
    album: 'Fjord Dawn',
    duration: 268,
    artwork: ART_NORDIC,
    mood: 'Focus',
    genre: 'Nordic Ambient',
    year: 2025,
    plays: '11.5M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Glacial stillness — slow evolving pads and sub-harmonic shimmer' },
      { time: 35, text: 'Low mist drifts across dark volcanic stones at first light' },
      { time: 80, text: 'Minimal piano intervals echo across open water' },
      { time: 140, text: 'Deep concentration soundscape for uninterrupted work' },
    ],
    synth: {
      bpm: 64,
      rootHz: 130.81,
      chords: [
        [0, 7, 12, 15],
        [-4, 3, 7, 12],
        [-5, 2, 7, 10],
        [0, 7, 12, 14],
      ],
      bassPattern: [0, -4, -5, 0],
      style: 'ambient',
    },
  },
  {
    id: 'trk-07',
    title: 'Afterhours Express',
    artist: 'Yuki Morita',
    album: 'Platform 4',
    duration: 189,
    artwork: ART_MIDNIGHT,
    mood: 'Workout',
    genre: 'Deep House',
    year: 2026,
    plays: '16.9M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Four-on-the-floor pulse beneath the station canopy' },
      { time: 20, text: 'Crisp hi-hats driving forward through the cold night air' },
      { time: 45, text: 'Bassline locks tight into the midnight rhythm' },
      { time: 75, text: 'Keep moving forward, never break the cadence' },
      { time: 110, text: 'City lights blur past the train windows at full speed' },
    ],
    synth: {
      bpm: 124,
      rootHz: 164.81,
      chords: [
        [0, 3, 7, 10],
        [5, 8, 12, 15],
        [3, 7, 10, 14],
        [-2, 2, 5, 9],
      ],
      bassPattern: [0, 5, 3, -2],
      style: 'house',
    },
  },
  {
    id: 'trk-08',
    title: 'Geometry of Quiet',
    artist: 'Studio Kengo',
    album: 'Paper & Light',
    duration: 210,
    artwork: ART_FOCUS,
    mood: 'Focus',
    genre: 'Modern Classical',
    year: 2025,
    plays: '7.8M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Crisp architectural lines cast across pale stone' },
      { time: 30, text: 'Measured rhythmic arpeggios keep time like a pendulum' },
      { time: 75, text: 'Gentle warmth enters on the second repeat' },
      { time: 130, text: 'Clean cadence resolves into calm silence' },
    ],
    synth: {
      bpm: 80,
      rootHz: 246.94,
      chords: [
        [0, 4, 7, 11],
        [2, 5, 9, 12],
        [-3, 0, 4, 7],
        [0, 4, 7, 12],
      ],
      bassPattern: [0, 2, -3, 0],
      style: 'ambient',
    },
  },
  {
    id: 'trk-09',
    title: 'Copper Kettle Waltz',
    artist: 'The Timberline Trio',
    album: 'Window Light',
    duration: 178,
    artwork: ART_ACOUSTIC,
    mood: 'Chill',
    genre: 'Acoustic Folk',
    year: 2024,
    plays: '12.3M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Soft fingerpicked chords drifting across the kitchen table' },
      { time: 22, text: 'Morning rain taps lightly against the cedar eaves' },
      { time: 48, text: 'Three-quarter sway keeps the day unhurried' },
      { time: 84, text: 'Golden afternoon light fills the empty room' },
    ],
    synth: {
      bpm: 96,
      rootHz: 220,
      chords: [
        [0, 4, 7, 12],
        [7, 11, 14, 19],
        [5, 9, 12, 17],
        [0, 4, 7, 11],
      ],
      bassPattern: [0, 7, 5, 0],
      style: 'acoustic',
    },
  },
  {
    id: 'trk-10',
    title: 'Pulse of the Ridge',
    artist: 'Vespera Analog',
    album: 'Horizon Line',
    duration: 202,
    artwork: ART_SYNTH,
    mood: 'Workout',
    genre: 'Electronic Drive',
    year: 2026,
    plays: '21.0M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Driving synth bass locks in from measure one' },
      { time: 24, text: 'Climbing high over the canyon ridge before dawn' },
      { time: 56, text: 'Bright lead synth cuts clean across the horizon' },
      { time: 92, text: 'Second wind kicks in for the final climb' },
    ],
    synth: {
      bpm: 128,
      rootHz: 138.59,
      chords: [
        [0, 3, 7, 12],
        [-4, 0, 3, 7],
        [5, 8, 12, 15],
        [-2, 2, 5, 10],
      ],
      bassPattern: [0, -4, 5, -2],
      style: 'house',
    },
  },
  {
    id: 'trk-11',
    title: 'Warm Bias',
    artist: 'Marcus Vance',
    album: 'Tube Amp Sessions',
    duration: 218,
    artwork: ART_SOUL,
    mood: 'Late Night',
    genre: 'Lo-Fi Jazz',
    year: 2025,
    plays: '19.7M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Brushed snare and upright bass in a dimly lit room' },
      { time: 26, text: 'Extended seventh chords linger past midnight' },
      { time: 58, text: 'Analog tape saturation softens every edge' },
      { time: 96, text: 'Last track on the platter before turning in' },
    ],
    synth: {
      bpm: 82,
      rootHz: 196,
      chords: [
        [0, 3, 7, 10],
        [5, 9, 12, 15],
        [-2, 2, 5, 9],
        [-5, -1, 2, 5],
      ],
      bassPattern: [0, 5, -2, -5],
      style: 'soul',
    },
  },
  {
    id: 'trk-12',
    title: 'Silver Tide, North Shore',
    artist: 'Henrik Solberg',
    album: 'Fjord Dawn',
    duration: 245,
    artwork: ART_NORDIC,
    mood: 'Energize',
    genre: 'Atmospheric Electronic',
    year: 2026,
    plays: '8.6M',
    source: 'synthesized',
    lyrics: [
      { time: 0, text: 'Cold crisp air off the northern water wakes the mind' },
      { time: 28, text: 'Pulsing arpeggio builds momentum under silver skies' },
      { time: 65, text: 'Wide stereo swell opens across the open sound' },
      { time: 112, text: 'Clear focus and forward motion all morning long' },
    ],
    synth: {
      bpm: 114,
      rootHz: 164.81,
      chords: [
        [0, 4, 7, 11],
        [-5, 0, 4, 7],
        [2, 5, 9, 14],
        [-3, 0, 4, 9],
      ],
      bassPattern: [0, -5, 2, -3],
      style: 'synthwave',
    },
  },
];

export const LEGACY_DEFAULT_PLAYLIST_IDS = new Set([
  'pl-focus',
  'pl-midnight',
  'pl-studio',
  'pl-morning',
]);

export const INITIAL_PLAYLISTS: Playlist[] = [];

export const EQ_PRESETS: Record<EqPresetName, number[]> = {
  Flat: [0, 0, 0, 0, 0],
  'Bass Boost': [11, 7, -1, 2, 4],
  Vocal: [-4, 0, 7, 8, 4],
  Electronic: [9, 5, -2, 5, 8],
  Studio: [3, 2, 0, 3, 5],
};

export const INITIAL_EQ_BANDS: EqBand[] = [
  { frequency: 80, label: '80Hz', gain: 0, type: 'lowshelf' },
  { frequency: 250, label: '250Hz', gain: 0, type: 'peaking' },
  { frequency: 1000, label: '1kHz', gain: 0, type: 'peaking' },
  { frequency: 4000, label: '4kHz', gain: 0, type: 'peaking' },
  { frequency: 12000, label: '12kHz', gain: 0, type: 'highshelf' },
];

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const patterns = [
    /(?:youtube\.com\/watch\?v=|music\.youtube\.com\/watch\?v=)([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const regex of patterns) {
    const match = trimmed.match(regex);
    if (match && match[1]) return match[1];
  }
  return null;
}

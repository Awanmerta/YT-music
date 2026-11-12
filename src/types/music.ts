export type MoodCategory = 'All' | 'Focus' | 'Late Night' | 'Energize' | 'Chill' | 'Workout';

export type ClientView = 'home' | 'explore' | 'library' | 'playlist' | 'search';

export type NowPlayingTab = 'up-next' | 'lyrics' | 'related';

export type RepeatMode = 'off' | 'all' | 'one';

export type TrackSource = 'synthesized' | 'local' | 'youtube';

export interface LyricLine {
  time: number; // seconds
  text: string;
}

export interface SynthProfile {
  bpm: number;
  rootHz: number;
  chords: number[][]; // midi note offsets
  bassPattern: number[];
  style: 'lofi' | 'ambient' | 'synthwave' | 'acoustic' | 'house' | 'soul';
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds
  artwork: string;
  mood: Exclude<MoodCategory, 'All'>;
  genre: string;
  year: number;
  plays: string;
  source: TrackSource;
  audioUrl?: string; // ObjectURL for local audio
  youtubeId?: string; // YouTube video ID if added via URL
  lyrics: LyricLine[];
  synth: SynthProfile;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  artwork: string;
  trackIds: string[];
  isCustom?: boolean;
  createdAt: number;
}

export interface EqBand {
  frequency: number;
  label: string;
  gain: number; // -12 to +12 dB
  type: BiquadFilterType;
}

export type EqPresetName = 'Flat' | 'Bass Boost' | 'Vocal' | 'Electronic' | 'Studio';

export type TasteFeedbackType = 'not_interested' | 'more_like_this';

export interface TasteFeedbackEntry {
  trackId: string;
  feedback: TasteFeedbackType;
  title: string;
  artist: string;
  mood: Exclude<MoodCategory, 'All'>;
  genre: string;
  youtubeId?: string;
  updatedAt: number;
}


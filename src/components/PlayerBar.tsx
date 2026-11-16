import { useEffect, useRef, useState } from 'react';
import {
  Captions,
  ChevronDown,
  ChevronUp,
  Heart,
  Lock,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatTime } from '../data/catalog';
import { EqBand, EqPresetName, RepeatMode, Track } from '../types/music';
import { AlbumArtwork } from './AlbumArtwork';
import { EqualizerPopover } from './EqualizerPopover';
import { Tooltip } from './Tooltip';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isLiked: boolean;
  isNowPlayingOpen: boolean;
  isLyricsOverlayOpen: boolean;
  isLyricsOverlayLocked: boolean;
  eqBands: EqBand[];
  eqPreset: EqPresetName | 'Custom';
  crossfadeSeconds: number;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (trackId: string) => void;
  onToggleNowPlaying: () => void;
  onToggleLyricsOverlay: () => void;
  onToggleLyricsOverlayLock: () => void;
  onToggleMiniPlayer: () => void;
  onEqBandChange: (index: number, gain: number) => void;
  onEqPresetSelect: (preset: EqPresetName) => void;
  onCrossfadeChange: (seconds: number) => void;
}

export function PlayerBar({
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  shuffle,
  repeatMode,
  isLiked,
  isNowPlayingOpen,
  isLyricsOverlayOpen,
  isLyricsOverlayLocked,
  eqBands,
  eqPreset,
  crossfadeSeconds,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onToggleNowPlaying,
  onToggleLyricsOverlay,
  onToggleLyricsOverlayLock,
  onToggleMiniPlayer,
  onEqBandChange,
  onEqPresetSelect,
  onCrossfadeChange,
}: PlayerBarProps) {
  const [eqOpen, setEqOpen] = useState(false);
  const eqRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!eqOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (eqRef.current && !eqRef.current.contains(e.target as Node)) {
        setEqOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [eqOpen]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <footer className="relative h-[80px] shrink-0 bg-transparent px-4 flex items-center justify-between gap-4 select-none z-30">
      {/* Left: Track Info */}
      <div className="flex items-center gap-3 min-w-0 w-[28%]">
        {currentTrack ? (
          <>
            <Tooltip content={isNowPlayingOpen ? 'Minimize Artwork' : 'Expand Artwork'}>
              <button
                type="button"
                onClick={onToggleNowPlaying}
                aria-label={isNowPlayingOpen ? 'Minimize Now Playing' : 'Expand Now Playing'}
                className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-black/10 dark:border-white/10 group focus-visible:outline-2 focus-visible:outline-rose-500 active:scale-95 transition-transform"
              >
                <AlbumArtwork
                  src={currentTrack.artwork}
                  alt={currentTrack.album}
                  size="sm"
                  className="w-full h-full"
                />
                <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                  {isNowPlayingOpen ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                </span>
              </button>
            </Tooltip>

            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={onToggleNowPlaying}
                className="text-left text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100 truncate block w-full hover:underline"
              >
                {currentTrack.title}
              </button>
              <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                <span className="truncate">{currentTrack.artist}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{currentTrack.album}</span>
              </div>
            </div>

            <Tooltip content={isLiked ? 'Remove from Liked' : 'Save to Liked Songs'}>
              <button
                type="button"
                onClick={() => onToggleLike(currentTrack.id)}
                aria-label={isLiked ? 'Remove from liked songs' : 'Like song'}
                className={`w-8 h-8 flex items-center justify-center rounded-lg transition-all duration-150 active:scale-95 shrink-0 ${
                  isLiked
                    ? 'text-rose-600 dark:text-rose-500 hover:bg-rose-500/10'
                    : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
              </button>
            </Tooltip>
          </>
        ) : (
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Select a track to start listening
          </div>
        )}
      </div>

      {/* Center: Spotify-Styled Transport Controls + Seek Bar */}
      <div className="flex-1 max-w-[640px] flex flex-col items-center justify-center gap-1.5 px-2">
        {/* Top Controls Row */}
        <div className="flex items-center gap-3">
          <Tooltip content={shuffle ? 'Disable Shuffle' : 'Enable Shuffle'}>
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="Toggle shuffle"
              className={`relative w-8 h-8 flex flex-col items-center justify-center rounded-lg transition-all duration-150 active:scale-95 ${
                shuffle
                  ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
                  : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <Shuffle size={16} />
              {shuffle && (
                <span className="w-1 h-1 rounded-full bg-rose-600 dark:bg-rose-400 absolute bottom-1" />
              )}
            </button>
          </Tooltip>

          <Tooltip content="Previous (P)">
            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Previous track"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 active:scale-95 transition-all duration-150"
            >
              <SkipBack size={18} fill="currentColor" />
            </button>
          </Tooltip>

          <Tooltip content={isPlaying ? 'Pause (Space)' : 'Play (Space)'}>
            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:scale-105 active:scale-95 disabled:opacity-40 transition-transform shadow-md"
            >
              {isPlaying ? (
                <Pause size={18} fill="currentColor" />
              ) : (
                <Play size={18} fill="currentColor" className="ml-0.5" />
              )}
            </button>
          </Tooltip>

          <Tooltip content="Next (N)">
            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="Next track"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 active:scale-95 transition-all duration-150"
            >
              <SkipForward size={18} fill="currentColor" />
            </button>
          </Tooltip>

          <Tooltip content={`Repeat: ${repeatMode}`}>
            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Cycle repeat mode, currently ${repeatMode}`}
              className={`relative w-8 h-8 flex flex-col items-center justify-center rounded-lg transition-all duration-150 active:scale-95 ${
                repeatMode !== 'off'
                  ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
                  : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              {repeatMode === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
              {repeatMode !== 'off' && (
                <span className="w-1 h-1 rounded-full bg-rose-600 dark:bg-rose-400 absolute bottom-1" />
              )}
            </button>
          </Tooltip>
        </div>

        {/* Bottom Spotify-Styled Slider: [0:00] ──────o────── [3:52] */}
        <div className="w-full flex items-center gap-2.5">
          <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-400 min-w-[36px] text-right select-none">
            {formatTime(currentTime)}
          </span>

          <div className="relative flex-1 h-3.5 flex items-center group cursor-pointer">
            {/* Background subtle track */}
            <div className="w-full h-1 group-hover:h-1.5 rounded-full bg-black/15 dark:bg-white/20 transition-all relative overflow-hidden">
              {/* Active fill */}
              <div
                className="h-full rounded-full bg-zinc-900 dark:bg-white group-hover:bg-rose-600 dark:group-hover:bg-rose-500 transition-colors"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Hover white knob (Spotify thumb) */}
            <div
              className="w-3 h-3 rounded-full bg-white shadow-md absolute top-1/2 -translate-y-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
              style={{ left: `${progressPct}%` }}
            />

            {/* Native range input overlay */}
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.25}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => onSeek(Number(e.target.value))}
              disabled={!currentTrack}
              aria-label="Seek track position"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-400 min-w-[36px] text-left select-none">
            {formatTime(duration)}
          </span>
        </div>
      </div>

      {/* Right: Volume + Equalizer + Mini Player + Now Playing Drawer */}
      <div className="flex items-center justify-end gap-1.5 w-[28%]">
        {/* Volume controls */}
        <div className="hidden md:flex items-center gap-1.5 mr-1">
          <Tooltip content={muted ? 'Unmute (M)' : 'Mute (M)'}>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all duration-150"
            >
              {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
          </Tooltip>

          {/* Spotify-styled Volume Slider */}
          <div className="relative w-24 h-3.5 flex items-center group cursor-pointer">
            <div className="w-full h-1 group-hover:h-1.5 rounded-full bg-black/15 dark:bg-white/20 transition-all relative overflow-hidden">
              <div
                className="h-full rounded-full bg-zinc-900 dark:bg-white group-hover:bg-rose-600 dark:group-hover:bg-rose-500 transition-colors"
                style={{ width: `${(muted ? 0 : volume) * 100}%` }}
              />
            </div>
            <div
              className="w-2.5 h-2.5 rounded-full bg-white shadow-md absolute top-1/2 -translate-y-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
              style={{ left: `${(muted ? 0 : volume) * 100}%` }}
            />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Master volume"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>
        </div>

        {/* Equalizer Popover */}
        <div className="relative" ref={eqRef}>
          <Tooltip content="Equalizer & Crossfade">
            <button
              type="button"
              onClick={() => setEqOpen((prev) => !prev)}
              aria-label="Open equalizer and crossfade"
              className={`w-8 h-8 flex items-center justify-center rounded-lg transition-all duration-150 active:scale-95 ${
                eqOpen || eqPreset !== 'Flat' || crossfadeSeconds > 0
                  ? 'text-rose-600 dark:text-rose-400 bg-rose-500/15'
                  : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <SlidersHorizontal size={15} />
            </button>
          </Tooltip>

          {eqOpen && (
            <div className="absolute right-0 bottom-full mb-3 z-50">
              <EqualizerPopover
                bands={eqBands}
                activePreset={eqPreset}
                crossfadeSeconds={crossfadeSeconds}
                onBandChange={onEqBandChange}
                onSelectPreset={onEqPresetSelect}
                onCrossfadeChange={onCrossfadeChange}
                onClose={() => setEqOpen(false)}
              />
            </div>
          )}
        </div>

        {/* Floating Transparent Lyrics Window */}
        <Tooltip content={isLyricsOverlayOpen ? 'Close Floating Lyrics' : 'Floating Lyrics Window'}>
          <button
            type="button"
            onClick={onToggleLyricsOverlay}
            aria-label={isLyricsOverlayOpen ? 'Close Floating Lyrics Window' : 'Open Floating Lyrics Window'}
            className={`w-8 h-8 flex items-center justify-center rounded-lg transition-all duration-150 active:scale-95 ${
              isLyricsOverlayOpen
                ? 'text-rose-600 dark:text-rose-400 bg-rose-500/15'
                : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <Captions size={16} />
          </button>
        </Tooltip>

        {isLyricsOverlayOpen && isLyricsOverlayLocked && (
          <Tooltip content="Unlock Floating Lyrics">
            <button
              type="button"
              onClick={onToggleLyricsOverlayLock}
              aria-label="Unlock Floating Lyrics"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-rose-600 dark:text-rose-400 bg-rose-500/15 hover:bg-rose-500/25 active:scale-95 transition-all duration-150"
            >
              <Lock size={14} />
            </button>
          </Tooltip>
        )}

        {/* Mini Player */}
        <Tooltip content="Mini-Player Widget">
          <button
            type="button"
            onClick={onToggleMiniPlayer}
            aria-label="Switch to Mini-Player Widget"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all duration-150"
          >
            <PictureInPicture2 size={15} />
          </button>
        </Tooltip>

        {/* Queue & Lyrics Drawer */}
        <Tooltip content={isNowPlayingOpen ? 'Close View' : 'Queue & Lyrics'}>
          <button
            type="button"
            onClick={onToggleNowPlaying}
            aria-label={isNowPlayingOpen ? 'Close Now Playing view' : 'Open Queue and Lyrics'}
            className={`h-8 px-2.5 flex items-center gap-1.5 rounded-lg text-xs font-medium transition-all duration-150 active:scale-95 whitespace-nowrap ${
              isNowPlayingOpen
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <span>{isNowPlayingOpen ? 'Close' : 'Queue & Lyrics'}</span>
            {isNowPlayingOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </Tooltip>
      </div>
    </footer>
  );
}

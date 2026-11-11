import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Heart,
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
    <footer className="relative h-[84px] shrink-0 border-t border-black/10 dark:border-white/[0.08] bg-white/85 dark:bg-[#19191c]/90 backdrop-blur-2xl px-4 flex items-center justify-between gap-4 select-none z-30">
      {/* Top Interactive Seek Track */}
      <div className="absolute left-0 right-0 -top-1.5 h-3 flex items-center group cursor-pointer px-0">
        <div className="relative w-full h-[3px] group-hover:h-[5px] bg-black/10 dark:bg-white/10 transition-all">
          <div
            className="h-full bg-rose-600 transition-[width] duration-100"
            style={{ width: `${progressPct}%` }}
          />
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.5}
            value={Math.min(currentTime, duration || 100)}
            onChange={(e) => onSeek(Number(e.target.value))}
            disabled={!currentTrack}
            aria-label="Seek track position"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>
      </div>

      {/* Left: Track Info */}
      <div className="flex items-center gap-3 min-w-0 w-[30%]">
        {currentTrack ? (
          <>
            <button
              type="button"
              onClick={onToggleNowPlaying}
              title={isNowPlayingOpen ? 'Minimize Now Playing' : 'Expand Now Playing'}
              className="relative w-12 h-12 rounded-md overflow-hidden shrink-0 border border-black/10 dark:border-white/10 group focus-visible:outline-2 focus-visible:outline-rose-500"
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

            <button
              type="button"
              onClick={() => onToggleLike(currentTrack.id)}
              aria-label={isLiked ? 'Remove from liked songs' : 'Like song'}
              className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors shrink-0 ${
                isLiked
                  ? 'text-rose-600 dark:text-rose-500'
                  : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
            </button>
          </>
        ) : (
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Select a track to start listening
          </div>
        )}
      </div>

      {/* Center: Transport Controls + Elapsed / Total Time */}
      <div className="flex flex-col items-center gap-1.5 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleShuffle}
            title={shuffle ? 'Shuffle on' : 'Shuffle off'}
            aria-label="Toggle shuffle"
            className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${
              shuffle
                ? 'text-rose-600 dark:text-rose-500 bg-rose-500/10'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.06]'
            }`}
          >
            <Shuffle size={15} />
          </button>

          <button
            type="button"
            onClick={onPrev}
            disabled={!currentTrack}
            title="Previous (P)"
            aria-label="Previous track"
            className="w-9 h-9 flex items-center justify-center rounded-md text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] disabled:opacity-35 transition-colors"
          >
            <SkipBack size={18} fill="currentColor" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!currentTrack}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="w-10 h-10 flex items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:scale-105 active:scale-95 disabled:opacity-40 transition-transform shadow-sm"
          >
            {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={!currentTrack}
            title="Next (N)"
            aria-label="Next track"
            className="w-9 h-9 flex items-center justify-center rounded-md text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] disabled:opacity-35 transition-colors"
          >
            <SkipForward size={18} fill="currentColor" />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            title={`Repeat: ${repeatMode}`}
            aria-label={`Cycle repeat mode, currently ${repeatMode}`}
            className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${
              repeatMode !== 'off'
                ? 'text-rose-600 dark:text-rose-500 bg-rose-500/10'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.06]'
            }`}
          >
            {repeatMode === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
          <span>{formatTime(currentTime)}</span>
          <span aria-hidden="true">/</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      {/* Right: Volume + Equalizer + Now Playing Drawer + Mini Player */}
      <div className="flex items-center justify-end gap-1.5 w-[30%]">
        <div className="hidden md:flex items-center gap-1.5 mr-1">
          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
          >
            {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={muted ? 0 : volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            aria-label="Master volume"
            className="w-20 accent-zinc-800 dark:accent-white cursor-pointer"
          />
        </div>

        <div className="relative" ref={eqRef}>
          <button
            type="button"
            onClick={() => setEqOpen((prev) => !prev)}
            title="Equalizer & Crossfade"
            aria-label="Open equalizer and crossfade"
            className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${
              eqOpen || eqPreset !== 'Flat' || crossfadeSeconds > 0
                ? 'text-rose-600 dark:text-rose-400 bg-rose-500/10'
                : 'text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
            }`}
          >
            <SlidersHorizontal size={15} />
          </button>

          {eqOpen && (
            <div className="absolute right-0 bottom-full mb-3">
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

        <button
          type="button"
          onClick={onToggleMiniPlayer}
          title="Mini-Player Widget"
          aria-label="Switch to Mini-Player Widget"
          className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
        >
          <PictureInPicture2 size={15} />
        </button>

        <button
          type="button"
          onClick={onToggleNowPlaying}
          title={isNowPlayingOpen ? 'Close Now Playing view' : 'Open Queue & Lyrics'}
          aria-label={isNowPlayingOpen ? 'Close Now Playing view' : 'Open Queue and Lyrics'}
          className={`h-8 px-2.5 flex items-center gap-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
            isNowPlayingOpen
              ? 'bg-rose-600 text-white'
              : 'text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
          }`}
        >
          <span>{isNowPlayingOpen ? 'Close' : 'Queue & Lyrics'}</span>
          {isNowPlayingOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </div>
    </footer>
  );
}

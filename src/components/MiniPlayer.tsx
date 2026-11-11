import {
  Heart,
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatTime } from '../data/catalog';
import { Track } from '../types/music';
import { AlbumArtwork } from './AlbumArtwork';

interface MiniPlayerProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  isLiked: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleLike: (trackId: string) => void;
  onRestoreWindow: () => void;
}

export function MiniPlayer({
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  isLiked,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleLike,
  onRestoreWindow,
}: MiniPlayerProps) {
  return (
    <div className="min-h-screen w-full flex items-center justify-center p-6 bg-zinc-200/80 dark:bg-[#0c0c0e]">
      <div className="w-[380px] rounded-xl border border-black/10 dark:border-white/[0.12] bg-white/90 dark:bg-[#1d1d21]/95 backdrop-blur-2xl shadow-2xl overflow-hidden">
        {/* Mini Window Titlebar */}
        <div className="h-10 px-3 flex items-center justify-between border-b border-black/[0.08] dark:border-white/[0.08]">
          <span className="font-display text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            YT Music · Mini Player
          </span>
          <button
            type="button"
            onClick={onRestoreWindow}
            title="Restore full window"
            aria-label="Restore full window"
            className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
          >
            <Maximize2 size={12} />
            <span>Expand</span>
          </button>
        </div>

        <div className="p-5">
          {currentTrack ? (
            <>
              <div className="aspect-square w-full rounded-lg overflow-hidden border border-black/10 dark:border-white/10 shadow-md mb-4">
                <AlbumArtwork
                  src={currentTrack.artwork}
                  alt={currentTrack.album}
                  size="xl"
                  className="w-full h-full"
                />
              </div>

              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-base font-bold text-zinc-900 dark:text-white truncate">
                    {currentTrack.title}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                    {currentTrack.artist} · {currentTrack.album}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleLike(currentTrack.id)}
                  aria-label={isLiked ? 'Unlike song' : 'Like song'}
                  className={`w-8 h-8 flex items-center justify-center rounded-md shrink-0 ${
                    isLiked ? 'text-rose-600 dark:text-rose-500' : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                  }`}
                >
                  <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
                </button>
              </div>

              {/* Scrubber */}
              <div className="space-y-1.5 mb-4">
                <input
                  type="range"
                  min={0}
                  max={duration || 100}
                  step={0.5}
                  value={Math.min(currentTime, duration || 100)}
                  onChange={(e) => onSeek(Number(e.target.value))}
                  aria-label="Seek track"
                  className="w-full accent-rose-600 cursor-pointer"
                />
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              {/* Controls */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
                  >
                    {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={muted ? 0 : volume}
                    onChange={(e) => onVolumeChange(Number(e.target.value))}
                    aria-label="Volume"
                    className="w-16 accent-zinc-800 dark:accent-white cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onPrev}
                    aria-label="Previous track"
                    className="w-9 h-9 flex items-center justify-center rounded-md text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
                  >
                    <SkipBack size={17} fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="w-10 h-10 flex items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-500 transition-colors"
                  >
                    {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    aria-label="Next track"
                    className="w-9 h-9 flex items-center justify-center rounded-md text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
                  >
                    <SkipForward size={17} fill="currentColor" />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
              No track selected. Expand window to pick a song.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

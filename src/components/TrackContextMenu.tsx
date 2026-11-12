import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  Heart,
  ListPlus,
  Pause,
  Play,
  Plus,
  Sparkles,
  ThumbsDown,
  Trash2,
} from 'lucide-react';
import { Playlist, TasteFeedbackType, Track } from '../types/music';
import { AlbumArtwork } from './AlbumArtwork';

export interface TrackContextMenuState {
  track: Track;
  x: number;
  y: number;
  onRemoveFromPlaylist?: (trackId: string) => void;
}

interface TrackContextMenuProps {
  menu: TrackContextMenuState | null;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  feedback?: TasteFeedbackType;
  playlists: Playlist[];
  onClose: () => void;
  onPlayToggle: (track: Track) => void;
  onToggleLike: (trackId: string) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onShowMoreLikeThis: (track: Track) => void;
  onNotInterested: (track: Track) => void;
  onClearFeedback: (trackId: string) => void;
}

export function TrackContextMenu({
  menu,
  isCurrent,
  isPlaying,
  isLiked,
  feedback,
  playlists,
  onClose,
  onPlayToggle,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onShowMoreLikeThis,
  onNotInterested,
  onClearFeedback,
}: TrackContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const width = el?.offsetWidth || 256;
    const height = el?.offsetHeight || 340;
    const pad = 10;
    const left = Math.min(Math.max(pad, menu.x), window.innerWidth - width - pad);
    const top = Math.min(Math.max(pad, menu.y), window.innerHeight - height - pad);
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleScroll = () => onClose();

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const { track, onRemoveFromPlaylist } = menu;
  const isMoreLikeThis = feedback === 'more_like_this';
  const isNotInterested = feedback === 'not_interested';

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Actions for ${track.title}`}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      className="fixed z-50 w-64 rounded-xl border border-black/10 dark:border-white/12 bg-white dark:bg-[#232328] shadow-2xl py-1.5 select-none animate-in fade-in duration-100"
    >
      {/* Compact Track Header */}
      <div className="flex items-center gap-2.5 px-3 py-2 border-b border-black/[0.07] dark:border-white/[0.08] mb-1">
        <AlbumArtwork
          src={track.artwork}
          alt={track.album}
          size="xs"
          className="w-8 h-8 rounded border border-black/10 dark:border-white/10 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
            {track.title}
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
            {track.artist}
          </p>
        </div>
      </div>

      {/* Primary Playback & Library Actions */}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onPlayToggle(track);
          onClose();
        }}
        className="w-full flex items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
      >
        {isCurrent && isPlaying ? <Pause size={14} /> : <Play size={14} />}
        <span>{isCurrent && isPlaying ? 'Pause' : 'Play'}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onAddToQueue(track);
          onClose();
        }}
        className="w-full flex items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
      >
        <ListPlus size={14} />
        <span>Add to queue</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onToggleLike(track.id);
          onClose();
        }}
        className="w-full flex items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
      >
        <Heart
          size={14}
          className={isLiked ? 'text-rose-500' : undefined}
          fill={isLiked ? 'currentColor' : 'none'}
        />
        <span>{isLiked ? 'Remove from Liked songs' : 'Add to Liked songs'}</span>
      </button>

      <div className="my-1 border-t border-black/[0.07] dark:border-white/[0.08]" />

      {/* Taste Tuning Actions */}
      <button
        type="button"
        role="menuitem"
        aria-pressed={isMoreLikeThis}
        onClick={() => {
          if (isMoreLikeThis) {
            onClearFeedback(track.id);
          } else {
            onShowMoreLikeThis(track);
          }
          onClose();
        }}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
          isMoreLikeThis
            ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/18'
            : 'text-zinc-800 dark:text-zinc-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Sparkles
            size={14}
            className={`mt-0.5 shrink-0 ${
              isMoreLikeThis ? 'text-emerald-500 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400'
            }`}
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold leading-tight">
              Show more songs like this
            </p>
            <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 leading-tight mt-0.5">
              {isMoreLikeThis ? 'Active · Click again to turn off' : 'Recommend more similar tracks'}
            </p>
          </div>
        </div>
        {isMoreLikeThis && <Check size={13} className="shrink-0" />}
      </button>

      <button
        type="button"
        role="menuitem"
        aria-pressed={isNotInterested}
        onClick={() => {
          if (isNotInterested) {
            onClearFeedback(track.id);
          } else {
            onNotInterested(track);
          }
          onClose();
        }}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
          isNotInterested
            ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400 hover:bg-amber-500/18'
            : 'text-zinc-800 dark:text-zinc-100 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <ThumbsDown size={14} className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-semibold leading-tight">
              Not interested
            </p>
            <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 leading-tight mt-0.5">
              {isNotInterested ? 'Active · Click again to turn off' : 'Show fewer songs like this'}
            </p>
          </div>
        </div>
        {isNotInterested && <Check size={13} className="shrink-0" />}
      </button>

      {/* Playlists Section */}
      {playlists.length > 0 && (
        <>
          <div className="my-1 border-t border-black/[0.07] dark:border-white/[0.08]" />
          <div className="px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            Add to playlist
          </div>
          <div className="max-h-32 overflow-y-auto">
            {playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  onAddToPlaylist(track.id, pl.id);
                  onClose();
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] truncate"
              >
                <Plus size={13} className="shrink-0 text-zinc-400" />
                <span className="truncate">{pl.name}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {onRemoveFromPlaylist && (
        <>
          <div className="my-1 border-t border-black/[0.07] dark:border-white/[0.08]" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onRemoveFromPlaylist(track.id);
              onClose();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
          >
            <Trash2 size={14} />
            <span>Remove from playlist</span>
          </button>
        </>
      )}
    </div>
  );
}

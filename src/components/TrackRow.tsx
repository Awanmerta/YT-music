import { useEffect, useRef, useState } from 'react';
import {
  Heart,
  ListPlus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { formatTime } from '../data/catalog';
import { Playlist, Track } from '../types/music';
import { AlbumArtwork } from './AlbumArtwork';

interface TrackRowProps {
  track: Track;
  index?: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  playlists: Playlist[];
  onPlayToggle: (track: Track) => void;
  onToggleLike: (trackId: string) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onRemoveFromPlaylist?: (trackId: string) => void;
}

export function TrackRow({
  track,
  index,
  isCurrent,
  isPlaying,
  isLiked,
  playlists,
  onPlayToggle,
  onToggleLike,
  onAddToQueue,
  onAddToPlaylist,
  onRemoveFromPlaylist,
}: TrackRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  return (
    <div
      className={`group flex items-center gap-3 px-2.5 py-2 rounded-lg transition-colors ${
        isCurrent
          ? 'bg-rose-500/[0.08] dark:bg-rose-500/[0.12]'
          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
      }`}
    >
      {typeof index === 'number' && (
        <span className="w-6 text-center text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500 shrink-0">
          {index + 1}
        </span>
      )}

      {/* Artwork + Hover Play Button */}
      <button
        type="button"
        onClick={() => onPlayToggle(track)}
        aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
        className="relative w-11 h-11 rounded-md overflow-hidden shrink-0 border border-black/10 dark:border-white/10 focus-visible:outline-2 focus-visible:outline-rose-500"
      >
        <AlbumArtwork src={track.artwork} alt={`${track.album} cover`} size="sm" className="w-full h-full" />
        <span
          className={`absolute inset-0 flex items-center justify-center bg-black/50 text-white transition-opacity ${
            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isCurrent && isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </span>
      </button>

      {/* Track Title + Unboxed Metadata */}
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onPlayToggle(track)}
          className={`text-left text-[14px] font-medium truncate block w-full hover:underline ${
            isCurrent ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'
          }`}
        >
          {track.title}
        </button>
        <div className="flex items-center gap-1.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 truncate">
          <span className="truncate">{track.artist}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{track.album}</span>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => onToggleLike(track.id)}
          aria-label={isLiked ? `Remove ${track.title} from liked songs` : `Like ${track.title}`}
          className={`w-8 h-8 flex items-center justify-center rounded-md transition-colors ${
            isLiked
              ? 'text-rose-600 dark:text-rose-500 opacity-100'
              : 'text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-zinc-800 dark:hover:text-zinc-200'
          }`}
        >
          <Heart size={15} fill={isLiked ? 'currentColor' : 'none'} />
        </button>

        <span className="w-11 text-right text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
          {formatTime(track.duration)}
        </span>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={`More actions for ${track.title}`}
            className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-500 dark:text-zinc-400 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-zinc-900 dark:hover:text-white transition-colors"
          >
            <MoreHorizontal size={16} />
          </button>

          {menuOpen && (
            <div className="absolute right-0 bottom-full mb-1 w-52 rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-[#26262a] shadow-xl py-1.5 z-40">
              <button
                type="button"
                onClick={() => {
                  onAddToQueue(track);
                  setMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
              >
                <ListPlus size={14} />
                <span>Add to queue</span>
              </button>

              <div className="my-1 border-t border-black/[0.07] dark:border-white/[0.08]" />
              <div className="px-3 py-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                Add to playlist
              </div>
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    onAddToPlaylist(track.id, pl.id);
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] truncate"
                >
                  <Plus size={13} className="shrink-0 text-zinc-400" />
                  <span className="truncate">{pl.name}</span>
                </button>
              ))}

              {onRemoveFromPlaylist && (
                <>
                  <div className="my-1 border-t border-black/[0.07] dark:border-white/[0.08]" />
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveFromPlaylist(track.id);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 size={14} />
                    <span>Remove from playlist</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { ChangeEvent, useRef } from 'react';
import {
  Compass,
  FolderPlus,
  Heart,
  Home,
  Library,
  ListMusic,
  Plus,
  RefreshCw,
  Upload,
  Youtube,
} from 'lucide-react';
import { type YouTubeSyncedPlaylist } from '../services/youtubeSync';
import { ClientView, Playlist } from '../types/music';

interface SidebarProps {
  activeView: ClientView;
  activePlaylistId: string | null;
  playlists: Playlist[];
  ytPlaylists: YouTubeSyncedPlaylist[];
  likedCount: number;
  ytLikedCount?: number;
  onSelectView: (view: ClientView) => void;
  onSelectPlaylist: (playlistId: string) => void;
  onSelectYtPlaylist: (playlist: YouTubeSyncedPlaylist) => void;
  onOpenYouTubeSync: () => void;
  onOpenNewPlaylist: () => void;
  onImportLocalFiles: (files: FileList) => void;
}

export function Sidebar({
  activeView,
  activePlaylistId,
  playlists,
  ytPlaylists,
  likedCount,
  ytLikedCount = 0,
  onSelectView,
  onSelectPlaylist,
  onSelectYtPlaylist,
  onOpenYouTubeSync,
  onOpenNewPlaylist,
  onImportLocalFiles,
}: SidebarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onImportLocalFiles(e.target.files);
      e.target.value = '';
    }
  };

  const navItems: Array<{ id: ClientView; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'library', label: 'Library', icon: Library },
  ];

  return (
    <aside className="corruption-panel w-[228px] lg:w-[244px] shrink-0 rounded-xl border border-black/[0.06] dark:border-white/[0.04] bg-white dark:bg-[#121212] flex flex-col justify-between select-none overflow-hidden">
      <div className="p-3 space-y-5 overflow-y-auto flex-1">
        {/* Primary Navigation */}
        <nav aria-label="Primary navigation" className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`relative w-full flex items-center gap-3 px-3 h-10 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-black/[0.07] dark:bg-white/[0.09] text-zinc-950 dark:text-white'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-rose-600"
                    aria-hidden="true"
                  />
                )}
                <Icon size={17} className={isActive ? 'text-rose-600 dark:text-rose-500' : ''} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-black/[0.07] dark:border-white/[0.07] pt-4">
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Playlists
            </span>
            <button
              type="button"
              onClick={onOpenNewPlaylist}
              title="Create new playlist"
              aria-label="Create new playlist"
              className="w-7 h-7 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-zinc-900 dark:hover:text-white transition-colors"
            >
              <Plus size={15} />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenNewPlaylist}
            className="w-full flex items-center gap-2.5 px-3 h-9 mb-2 rounded-lg border border-black/10 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/[0.08] text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors whitespace-nowrap"
          >
            <FolderPlus size={14} className="text-rose-600 dark:text-rose-500 shrink-0" />
            <span>New playlist</span>
          </button>

          <div className="space-y-0.5">
            {/* Quick Liked Songs Entry */}
            <button
              type="button"
              onClick={() => onSelectPlaylist('__liked__')}
              className={`w-full flex items-center justify-between px-3 h-9 rounded-lg text-[13px] transition-colors ${
                activeView === 'playlist' && activePlaylistId === '__liked__'
                  ? 'bg-black/[0.07] dark:bg-white/[0.09] text-zinc-950 dark:text-white font-medium'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Heart size={14} className="text-rose-500 shrink-0" />
                <span className="truncate">Liked music</span>
              </span>
              <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 tabular-nums shrink-0 ml-2">
                {likedCount}
              </span>
            </button>

            {ytLikedCount > 0 && (
              <button
                type="button"
                onClick={() => onSelectPlaylist('__yt_liked__')}
                className={`w-full flex items-center justify-between px-3 h-9 rounded-lg text-[13px] transition-colors ${
                  activeView === 'playlist' && activePlaylistId === '__yt_liked__'
                    ? 'bg-black/[0.07] dark:bg-white/[0.09] text-zinc-950 dark:text-white font-medium'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Youtube size={14} className="text-rose-500 shrink-0" />
                  <span className="truncate">YT Liked Music</span>
                </span>
                <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 tabular-nums shrink-0 ml-2">
                  {ytLikedCount}
                </span>
              </button>
            )}

            {/* Synced YT Music Playlists */}
            {ytPlaylists.map((pl) => {
              const isSelected = activeView === 'playlist' && activePlaylistId === pl.id;
              return (
                <button
                  key={`yt-${pl.id}`}
                  type="button"
                  onClick={() => onSelectYtPlaylist(pl)}
                  title={pl.title}
                  className={`w-full flex items-center justify-between px-3 h-9 rounded-lg text-[13px] transition-colors ${
                    isSelected
                      ? 'bg-black/[0.07] dark:bg-white/[0.09] text-zinc-950 dark:text-white font-medium'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {pl.artwork ? (
                      <img
                        src={pl.artwork}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-4 h-4 rounded-[3px] object-cover shrink-0 border border-black/10 dark:border-white/10"
                      />
                    ) : (
                      <ListMusic size={14} className="shrink-0 text-rose-500/80" />
                    )}
                    <span className="truncate">{pl.title}</span>
                  </span>
                  {pl.itemCount > 0 && (
                    <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 tabular-nums shrink-0 ml-2">
                      {pl.itemCount}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Custom User Playlists */}
            {playlists.map((pl) => {
              const isSelected = activeView === 'playlist' && activePlaylistId === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onSelectPlaylist(pl.id)}
                  className={`w-full flex items-center justify-between px-3 h-9 rounded-lg text-[13px] transition-colors ${
                    isSelected
                      ? 'bg-black/[0.07] dark:bg-white/[0.09] text-zinc-950 dark:text-white font-medium'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <ListMusic size={14} className="shrink-0 opacity-75" />
                    <span className="truncate">{pl.name}</span>
                  </span>
                  <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 tabular-nums shrink-0 ml-2">
                    {pl.trackIds.length}
                  </span>
                </button>
              );
            })}

            {ytPlaylists.length === 0 && playlists.length === 0 && (
              <button
                type="button"
                onClick={onOpenYouTubeSync}
                className="w-full flex items-center gap-2.5 px-3 py-2 mt-1 rounded-lg text-[12px] text-zinc-500 dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors text-left"
              >
                <RefreshCw size={13} className="shrink-0 text-rose-500" />
                <span className="truncate">Sync YT Music playlists</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Local Windows 11 Audio Import */}
      <div className="p-3 border-t border-black/[0.07] dark:border-white/[0.07]">
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*"
          multiple
          onChange={handleFileChange}
          className="hidden"
          aria-label="Import local audio files"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 h-9 px-3 rounded-lg bg-black/[0.04] dark:bg-white/[0.05] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors whitespace-nowrap"
        >
          <Upload size={14} />
          <span>Open Local Audio</span>
        </button>
      </div>
    </aside>
  );
}

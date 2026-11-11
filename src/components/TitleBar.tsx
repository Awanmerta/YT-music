import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Keyboard,
  Loader2,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  PictureInPicture2,
  RefreshCw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { downloadProjectZip } from '../utils/downloadZip';

interface TitleBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onToggleMiniPlayer: () => void;
  onOpenShortcuts: () => void;
  isNowPlayingOpen: boolean;
  onCloseNowPlaying: () => void;
  user: User | null;
  authReady: boolean;
  isAuthBusy: boolean;
  hasYouTubeSync: boolean;
  isSyncingYouTube: boolean;
  ytChannelTitle?: string | null;
  ytChannelHandle?: string | null;
  onSignIn: () => void;
  onSyncYouTube: () => void;
  onSwitchYouTubeChannel: () => void;
  onSignOut: () => void;
}

export function TitleBar({
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  theme,
  onToggleTheme,
  isMaximized,
  onToggleMaximize,
  onToggleMiniPlayer,
  onOpenShortcuts,
  isNowPlayingOpen,
  onCloseNowPlaying,
  user,
  authReady,
  isAuthBusy,
  hasYouTubeSync,
  isSyncingYouTube,
  ytChannelTitle,
  ytChannelHandle,
  onSignIn,
  onSyncYouTube,
  onSwitchYouTubeChannel,
  onSignOut,
}: TitleBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [zipState, setZipState] = useState<'idle' | 'loading' | 'done'>('idle');
  const accountRef = useRef<HTMLDivElement>(null);

  const handleDownloadZip = async () => {
    if (zipState === 'loading') return;
    setZipState('loading');
    try {
      await downloadProjectZip();
      setZipState('done');
      setTimeout(() => setZipState('idle'), 3000);
    } catch {
      setZipState('idle');
    }
  };

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.photoURL]);

  useEffect(() => {
    if (!accountOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [accountOpen]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((e.ctrlKey && e.key.toLowerCase() === 'k') || (!isInput && e.key === '/')) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const userInitial = (user?.displayName || user?.email || 'U').charAt(0).toUpperCase();

  return (
    <header className="h-12 shrink-0 flex items-center justify-between gap-4 px-3 border-b border-black/10 dark:border-white/[0.08] bg-white/75 dark:bg-[#1b1b1e]/85 backdrop-blur-2xl select-none z-30">
      {/* Left: Windows 11 App Icon + Title + History Navigation */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        <div className="flex items-center gap-2 pl-1">
          <div className="w-6 h-6 rounded-full bg-rose-600 flex items-center justify-center text-white shadow-sm shrink-0">
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current" aria-hidden="true">
              <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2.2" />
              <polygon points="10,8.5 16,12 10,15.5" />
            </svg>
          </div>
          <span className="font-display text-[13px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
            YT Music
          </span>
        </div>

        <div className="flex items-center gap-0.5 ml-2">
          <button
            type="button"
            onClick={isNowPlayingOpen ? onCloseNowPlaying : onBack}
            disabled={!isNowPlayingOpen && !canGoBack}
            title="Back"
            aria-label="Navigate back"
            className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={onForward}
            disabled={!canGoForward}
            title="Forward"
            aria-label="Navigate forward"
            className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] disabled:opacity-30 disabled:pointer-events-none transition-colors"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Center: Fluent Search & YouTube URL Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSearchSubmit(searchQuery);
        }}
        className="flex-1 max-w-xl"
      >
        <div className="relative flex items-center">
          <Search
            size={15}
            className="absolute left-3 text-zinc-400 dark:text-zinc-500 pointer-events-none"
          />
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search YT Music songs, artists, or paste URL (Ctrl+K)"
            aria-label="Search YT Music or paste URL"
            className="w-full h-8 pl-9 pr-8 text-[13px] rounded-md bg-black/[0.05] dark:bg-white/[0.06] border border-black/10 dark:border-white/[0.08] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:border-rose-500/70 focus:bg-white dark:focus:bg-[#252529] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 w-5 h-5 flex items-center justify-center rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </form>

      {/* Right: Account, Desktop Utility & Windows 11 Caption Controls */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={zipState === 'loading'}
          aria-label="Download"
          className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] disabled:opacity-50 transition-colors"
        >
          {zipState === 'loading' ? (
            <Loader2 size={15} className="animate-spin" />
          ) : zipState === 'done' ? (
            <Check size={15} className="text-emerald-500" />
          ) : (
            <Download size={15} />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Keyboard shortcuts"
          aria-label="Keyboard shortcuts"
          className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
        >
          <Keyboard size={15} />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mica' : 'Switch to Dark Mica'}
          aria-label="Toggle Light or Dark Mica theme"
          className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        {/* Account Sign-In / Profile Menu */}
        <div className="relative" ref={accountRef}>
          {!authReady ? (
            <div className="w-8 h-8 rounded-full bg-black/10 dark:bg-white/10 animate-pulse mx-1" />
          ) : user ? (
            <button
              type="button"
              onClick={() => setAccountOpen((prev) => !prev)}
              aria-label="Open account menu"
              className="flex items-center gap-2 h-8 pl-1 pr-2 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
            >
              {user.photoURL && !avatarFailed ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Account avatar'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-6 h-6 rounded-full object-cover border border-black/10 dark:border-white/15"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-rose-600 text-white text-xs font-semibold flex items-center justify-center">
                  {userInitial}
                </span>
              )}
              <span className="hidden lg:inline text-xs font-medium text-zinc-800 dark:text-zinc-200 max-w-[110px] truncate">
                {user.displayName || 'Account'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={isAuthBusy}
              className="flex items-center gap-1.5 h-8 px-3 rounded-md bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 text-xs font-semibold transition-opacity whitespace-nowrap shrink-0 mx-0.5"
            >
              <LogIn size={13} />
              <span>{isAuthBusy ? 'Signing in...' : 'Sign in'}</span>
            </button>
          )}

          {accountOpen && user && (
            <div className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#232328] shadow-2xl p-3.5 z-50">
              <div className="flex items-center gap-3 pb-3 border-b border-black/[0.07] dark:border-white/[0.08]">
                {user.photoURL && !avatarFailed ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Account avatar'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-9 h-9 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="w-9 h-9 rounded-full bg-rose-600 text-white text-sm font-semibold flex items-center justify-center shrink-0">
                    {userInitial}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                    {user.displayName || 'YT Music User'}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    {user.email}
                  </p>
                </div>
              </div>

              <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 py-2.5">
                {ytChannelTitle
                  ? `YouTube Channel: ${ytChannelTitle}${ytChannelHandle ? ` (${ytChannelHandle})` : ''}`
                  : hasYouTubeSync
                    ? 'YouTube sync active.'
                    : 'Connect a YouTube Channel / Brand Account to read playlists.'}
              </p>

              <button
                type="button"
                disabled={isSyncingYouTube}
                onClick={() => {
                  setAccountOpen(false);
                  onSyncYouTube();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 mb-1 rounded-lg text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.05] dark:hover:bg-white/[0.06] disabled:opacity-50 transition-colors"
              >
                <RefreshCw size={14} className={isSyncingYouTube ? 'animate-spin' : ''} />
                <span>
                  {isSyncingYouTube
                    ? 'Syncing YouTube...'
                    : hasYouTubeSync
                      ? 'Refresh YouTube Playlists'
                      : 'Connect YouTube Account'}
                </span>
              </button>

              <button
                type="button"
                disabled={isAuthBusy || isSyncingYouTube}
                onClick={() => {
                  setAccountOpen(false);
                  onSwitchYouTubeChannel();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 mb-1 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.06] disabled:opacity-50 transition-colors"
              >
                <LogIn size={14} />
                <span>Switch YouTube Channel</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAccountOpen(false);
                  onSignOut();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                <LogOut size={14} />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>

        <div className="w-px h-4 bg-black/10 dark:bg-white/10 mx-1" aria-hidden="true" />

        {/* Native Windows 11 Window Caption Strip */}
        <button
          type="button"
          onClick={onToggleMiniPlayer}
          title="Switch to Mini Player"
          aria-label="Switch to Mini Player"
          className="w-9 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
        >
          <PictureInPicture2 size={14} />
        </button>
        <button
          type="button"
          onClick={onToggleMaximize}
          title={isMaximized ? 'Restore window frame' : 'Fill viewport'}
          aria-label={isMaximized ? 'Restore window frame' : 'Fill viewport'}
          className="hidden md:flex w-9 h-8 items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
        >
          {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
        </button>
      </div>
    </header>
  );
}

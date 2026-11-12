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
  Palette,
  PictureInPicture2,
  RefreshCw,
  RotateCcw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { ACCENT_PRESETS, DEFAULT_ACCENT_COLOR, normalizeHexColor } from '../utils/accentColor';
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
  onSetTheme: (theme: 'dark' | 'light') => void;
  accentColor: string;
  onAccentColorChange: (hex: string) => void;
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
  ytChannelAvatar?: string | null;
  onSignIn: () => void;
  onSyncYouTube: () => void;
  onSyncPublicChannel: (handleOrUrl: string) => Promise<void>;
  onSwitchYouTubeChannel: () => void;
  onSignOut: () => void;
  discordRpcStatus: 'disabled' | 'needs_client_id' | 'waiting_for_discord' | 'connecting' | 'connected' | 'error';
  onOpenDiscordRpc: () => void;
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
  onSetTheme,
  accentColor,
  onAccentColorChange,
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
  ytChannelAvatar,
  onSignIn,
  onSyncYouTube,
  onSyncPublicChannel,
  onSwitchYouTubeChannel,
  onSignOut,
  discordRpcStatus,
  onOpenDiscordRpc,
}: TitleBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [handleInput, setHandleInput] = useState('');
  const [zipState, setZipState] = useState<'idle' | 'loading' | 'done'>('idle');
  const accountRef = useRef<HTMLDivElement>(null);
  const appearanceRef = useRef<HTMLDivElement>(null);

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
  }, [user?.photoURL, ytChannelAvatar]);

  useEffect(() => {
    if (!accountOpen && !appearanceOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (accountOpen && accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
      if (
        appearanceOpen &&
        appearanceRef.current &&
        !appearanceRef.current.contains(e.target as Node)
      ) {
        setAppearanceOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [accountOpen, appearanceOpen]);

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

  const effectiveName = ytChannelTitle?.trim() || 'Link YouTube';
  const effectiveAvatar = ytChannelAvatar || (ytChannelTitle ? user?.photoURL : null) || null;
  const userInitial = (ytChannelTitle?.trim() || 'YT').charAt(0).toUpperCase();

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
          onClick={onOpenDiscordRpc}
          title="Discord Rich Presence (Amerta's)"
          aria-label="Discord Rich Presence"
          className="relative w-8 h-8 flex items-center justify-center rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
            <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
          </svg>
          {discordRpcStatus !== 'disabled' && (
            <span
              className={`absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${
                discordRpcStatus === 'connected'
                  ? 'bg-emerald-500'
                  : discordRpcStatus === 'error'
                    ? 'bg-rose-500'
                    : 'bg-amber-400'
              }`}
            />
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

        {/* Appearance: Accent Color Picker + Light / Dark Mode Switcher */}
        <div className="relative" ref={appearanceRef}>
          <button
            type="button"
            onClick={() => setAppearanceOpen((prev) => !prev)}
            title="Theme & accent color"
            aria-label="Open theme and accent color selector"
            aria-expanded={appearanceOpen}
            className={`relative w-8 h-8 flex items-center justify-center rounded-md transition-colors ${
              appearanceOpen
                ? 'bg-black/[0.08] dark:bg-white/[0.12] text-zinc-950 dark:text-white'
                : 'text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
            }`}
          >
            <Palette size={15} />
            <span
              className="absolute bottom-1 right-1 w-2 h-2 rounded-full ring-1 ring-white dark:ring-[#1b1b1e]"
              style={{ backgroundColor: accentColor }}
              aria-hidden="true"
            />
          </button>

          {appearanceOpen && (
            <div className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#232328] shadow-2xl p-3.5 z-50 space-y-3.5">
              {/* Light / Dark Mode Switcher */}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
                  Appearance
                </p>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-black/[0.05] dark:bg-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => onSetTheme('dark')}
                    className={`flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-medium transition-colors ${
                      theme === 'dark'
                        ? 'bg-white dark:bg-[#323238] text-zinc-950 dark:text-white shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Moon size={13} />
                    <span>Dark</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTheme('light')}
                    className={`flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-medium transition-colors ${
                      theme === 'light'
                        ? 'bg-white dark:bg-[#323238] text-zinc-950 dark:text-white shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Sun size={13} />
                    <span>Light</span>
                  </button>
                </div>
              </div>

              {/* Accent Color Selector & Custom Color Picker */}
              <div className="pt-2 border-t border-black/[0.07] dark:border-white/[0.08]">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Accent Color
                  </p>
                  {normalizeHexColor(accentColor) !== DEFAULT_ACCENT_COLOR && (
                    <button
                      type="button"
                      onClick={() => onAccentColorChange(DEFAULT_ACCENT_COLOR)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
                    >
                      <RotateCcw size={11} />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-1.5 mb-2.5">
                  {ACCENT_PRESETS.map((preset) => {
                    const active = normalizeHexColor(accentColor) === preset.hex;
                    return (
                      <button
                        key={preset.hex}
                        type="button"
                        title={preset.name}
                        aria-label={`Select ${preset.name} accent color`}
                        onClick={() => onAccentColorChange(preset.hex)}
                        className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform hover:scale-110 ${
                          active
                            ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-white ring-offset-white dark:ring-offset-[#232328]'
                            : 'ring-1 ring-black/15 dark:ring-white/15'
                        }`}
                        style={{ backgroundColor: preset.hex }}
                      >
                        {active && <Check size={12} className="text-white drop-shadow" />}
                      </button>
                    );
                  })}
                </div>

                <label className="flex items-center justify-between gap-2.5 px-2.5 h-9 rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.04] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] cursor-pointer transition-colors">
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="color"
                      value={normalizeHexColor(accentColor)}
                      onChange={(e) => onAccentColorChange(e.target.value)}
                      aria-label="Pick custom accent color"
                      className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      Custom picker
                    </span>
                  </span>
                  <span className="text-[11px] font-mono uppercase text-zinc-500 dark:text-zinc-400">
                    {normalizeHexColor(accentColor)}
                  </span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Account Sign-In / Profile Menu */}
        <div className="relative" ref={accountRef}>
          {!authReady ? (
            <div className="w-8 h-8 rounded-full bg-black/10 dark:bg-white/10 animate-pulse mx-1" />
          ) : user || ytChannelTitle ? (
            <button
              type="button"
              onClick={() => setAccountOpen((prev) => !prev)}
              aria-label="Open account menu"
              className="flex items-center gap-2 h-8 pl-1 pr-2 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors"
            >
              {effectiveAvatar && !avatarFailed ? (
                <img
                  src={effectiveAvatar}
                  alt={effectiveName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-6 h-6 rounded-full object-cover border border-black/10 dark:border-white/15"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-rose-600 text-white text-xs font-semibold flex items-center justify-center">
                  {userInitial}
                </span>
              )}
              <span className="hidden lg:inline text-xs font-medium text-zinc-800 dark:text-zinc-200 max-w-[130px] truncate">
                {effectiveName}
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

          {accountOpen && (user || ytChannelTitle) && (
            <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#232328] shadow-2xl p-3.5 z-50">
              <div className="flex items-center gap-3 pb-3 border-b border-black/[0.07] dark:border-white/[0.08]">
                {effectiveAvatar && !avatarFailed ? (
                  <img
                    src={effectiveAvatar}
                    alt={effectiveName}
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
                    {ytChannelTitle || 'YouTube Channel Belum Ditautkan'}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    {ytChannelHandle
                      ? ytChannelHandle
                      : ytChannelTitle
                        ? 'Synced with YouTube'
                        : 'Masukkan @handle YouTube di bawah'}
                  </p>
                </div>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!handleInput.trim() || isSyncingYouTube) return;
                  await onSyncPublicChannel(handleInput);
                  setHandleInput('');
                }}
                className="flex items-center gap-1.5 py-2.5 border-b border-black/[0.07] dark:border-white/[0.08]"
              >
                <input
                  type="text"
                  value={handleInput}
                  onChange={(e) => setHandleInput(e.target.value)}
                  placeholder="@handle atau URL channel YT"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-black/[0.03] dark:bg-white/[0.05] text-xs text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
                />
                <button
                  type="submit"
                  disabled={isSyncingYouTube || !handleInput.trim()}
                  className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold shrink-0 transition-colors"
                >
                  Sync
                </button>
              </form>

              <div className="pt-2">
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

                {user ? (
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
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen(false);
                      onSignIn();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.06] transition-colors"
                  >
                    <LogIn size={14} />
                    <span>Sign in to Cloud Sync</span>
                  </button>
                )}
              </div>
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

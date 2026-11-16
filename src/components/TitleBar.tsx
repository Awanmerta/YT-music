import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowUpCircle,
  Cast,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Home,
  Keyboard,
  LayoutGrid,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  Palette,
  PictureInPicture2,
  Pipette,
  RefreshCw,
  RotateCcw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import {
  ACCENT_PRESETS,
  DEFAULT_ACCENT_COLOR,
  isValidHexColor,
  normalizeHexColor,
} from '../utils/accentColor';
import { Tooltip } from './Tooltip';

interface TitleBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  onGoHome?: () => void;
  onOpenBrowse?: () => void;
  isHomeActive?: boolean;
  isExploreActive?: boolean;
  theme: 'dark' | 'light';
  onSetTheme: (theme: 'dark' | 'light', triggerEl?: HTMLElement | null) => void;
  isThemeLocked?: boolean;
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
  onOpenStreamOverlay: () => void;
  hasUpdateAvailable?: boolean;
  onOpenUpdater: () => void;
}

export function TitleBar({
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  onGoHome,
  onOpenBrowse,
  isHomeActive = false,
  isExploreActive = false,
  theme,
  onSetTheme,
  isThemeLocked = false,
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
  onOpenStreamOverlay,
  hasUpdateAvailable = false,
  onOpenUpdater,
}: TitleBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [handleInput, setHandleInput] = useState('');
  const accountRef = useRef<HTMLDivElement>(null);
  const appearanceRef = useRef<HTMLDivElement>(null);
  const colorInputRef = useRef<HTMLInputElement>(null);

  const isElectronDesktop = Boolean(
    typeof window !== 'undefined' && window.ytmDesktop?.isElectron
  );
  const isMacDesktop = Boolean(
    typeof window !== 'undefined' && window.ytmDesktop?.platform === 'darwin'
  );
  const [wcoRightInset, setWcoRightInset] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    const wco = navigator.windowControlsOverlay;
    if (wco?.visible) {
      const rect = wco.getTitlebarAreaRect();
      return Math.max(0, Math.round(window.innerWidth - (rect.x + rect.width)));
    }
    return window.ytmDesktop?.isElectron && window.ytmDesktop.platform !== 'darwin' ? 138 : 0;
  });
  const [wcoVisible, setWcoVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(navigator.windowControlsOverlay?.visible || window.ytmDesktop?.isElectron);
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateWco = () => {
      const wco = navigator.windowControlsOverlay;
      if (wco?.visible) {
        const rect = wco.getTitlebarAreaRect();
        setWcoVisible(true);
        setWcoRightInset(Math.max(0, Math.round(window.innerWidth - (rect.x + rect.width))));
      } else if (window.ytmDesktop?.isElectron) {
        setWcoVisible(true);
        setWcoRightInset(window.ytmDesktop.platform === 'darwin' ? 0 : 138);
      } else {
        setWcoVisible(false);
        setWcoRightInset(0);
      }
    };
    updateWco();
    const wco = navigator.windowControlsOverlay;
    wco?.addEventListener('geometrychange', updateWco);
    window.addEventListener('resize', updateWco);
    return () => {
      wco?.removeEventListener('geometrychange', updateWco);
      window.removeEventListener('resize', updateWco);
    };
  }, []);

  const [hexInput, setHexInput] = useState(() => normalizeHexColor(accentColor).toUpperCase());
  const [hexCopied, setHexCopied] = useState(false);

  useEffect(() => {
    setHexInput(normalizeHexColor(accentColor).toUpperCase());
  }, [accentColor]);

  const handleHexChange = (val: string) => {
    setHexInput(val);
    if (isValidHexColor(val)) {
      onAccentColorChange(normalizeHexColor(val));
    }
  };

  const handleHexBlur = () => {
    if (isValidHexColor(hexInput)) {
      const norm = normalizeHexColor(hexInput).toUpperCase();
      setHexInput(norm);
      onAccentColorChange(norm);
    } else {
      setHexInput(normalizeHexColor(accentColor).toUpperCase());
    }
  };

  const handleCopyHex = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const current = normalizeHexColor(accentColor).toUpperCase();
    try {
      await navigator.clipboard.writeText(current);
      setHexCopied(true);
      setTimeout(() => setHexCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleEyeDropper = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof window !== 'undefined' && 'EyeDropper' in window) {
      try {
        const eyeDropper = new (window as any).EyeDropper();
        const result = await eyeDropper.open();
        if (result?.sRGBHex) {
          const hex = normalizeHexColor(result.sRGBHex).toUpperCase();
          setHexInput(hex);
          onAccentColorChange(hex);
        }
      } catch {
        // user cancelled eyedropper
      }
    } else {
      colorInputRef.current?.click();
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
    <header
      className={`h-[52px] shrink-0 flex items-center justify-between gap-3 bg-transparent select-none z-30 app-drag-region ${
        isMacDesktop ? 'pl-20' : 'pl-3.5'
      }`}
      style={{
        paddingRight: wcoVisible && wcoRightInset > 0 ? `${wcoRightInset + 10}px` : '14px',
      }}
    >
      {/* Left: App Mark + Spotify History Navigation */}
      <div className="flex items-center gap-1.5 min-w-0 shrink-0 app-no-drag">
        <Tooltip content="YT Music Home" side="bottom">
          <button
            type="button"
            onClick={onGoHome}
            aria-label="YT Music Home"
            className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 hover:text-zinc-950 dark:hover:text-white active:scale-95 transition-all shrink-0"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
              <circle cx="12" cy="12" r="10" fill="currentColor" opacity="0.14" />
              <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <polygon points="10,8.5 16,12 10,15.5" fill="currentColor" />
            </svg>
          </button>
        </Tooltip>

        <div className="flex items-center gap-0.5 ml-0.5">
          <Tooltip content="Go back" side="bottom">
            <button
              type="button"
              onClick={isNowPlayingOpen ? onCloseNowPlaying : onBack}
              disabled={!isNowPlayingOpen && !canGoBack}
              aria-label="Navigate back"
              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 hover:text-zinc-950 dark:hover:text-white active:scale-95 disabled:opacity-30 disabled:pointer-events-none transition-all duration-150"
            >
              <ChevronLeft size={19} />
            </button>
          </Tooltip>
          <Tooltip content="Go forward" side="bottom">
            <button
              type="button"
              onClick={onForward}
              disabled={!canGoForward}
              aria-label="Navigate forward"
              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-700 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 hover:text-zinc-950 dark:hover:text-white active:scale-95 disabled:opacity-30 disabled:pointer-events-none transition-all duration-150"
            >
              <ChevronRight size={19} />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Center: Spotify Home Circle + Pill Search Capsule */}
      <div className="flex-1 max-w-[540px] flex items-center justify-center gap-2 min-w-0 app-no-drag">
        <Tooltip content="Home" side="bottom">
          <button
            type="button"
            onClick={onGoHome}
            aria-label="Home"
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all duration-150 hover:scale-105 active:scale-95 ${
              isHomeActive
                ? 'bg-zinc-900 text-white dark:bg-[#282828] dark:text-white shadow-sm'
                : 'bg-white/90 dark:bg-[#1f1f1f] text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-[#2a2a2a] hover:text-zinc-950 dark:hover:text-white border border-black/[0.06] dark:border-transparent'
            }`}
          >
            <Home size={18} />
          </button>
        </Tooltip>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(searchQuery);
          }}
          className="flex-1 min-w-0"
        >
          <div className="relative h-9 rounded-full bg-white/90 dark:bg-[#1f1f1f] hover:bg-white dark:hover:bg-[#262626] focus-within:bg-white dark:focus-within:bg-[#242424] border border-black/[0.08] dark:border-white/[0.06] focus-within:ring-2 focus-within:ring-zinc-900/80 dark:focus-within:ring-white/85 flex items-center pl-3.5 pr-2 gap-2.5 transition-all duration-150 group shadow-xs dark:shadow-none">
            <Search
              size={18}
              className="text-zinc-500 dark:text-zinc-400 group-focus-within:text-zinc-900 dark:group-focus-within:text-white shrink-0 transition-colors pointer-events-none"
            />
            <input
              ref={inputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="What do you want to play? (Ctrl+K)"
              aria-label="What do you want to play?"
              className="w-full min-w-0 bg-transparent text-[13px] font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="w-6 h-6 flex items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
              >
                <X size={14} />
              </button>
            ) : (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="w-px h-5 bg-black/10 dark:bg-white/15" aria-hidden="true" />
                <Tooltip content="Browse & Explore" side="bottom">
                  <button
                    type="button"
                    onClick={onOpenBrowse}
                    aria-label="Browse and Explore"
                    className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors ${
                      isExploreActive
                        ? 'text-rose-600 dark:text-white bg-black/5 dark:bg-white/10'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <LayoutGrid size={16} />
                  </button>
                </Tooltip>
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Right: Utility Actions, Profile Circle & Window Controls */}
      <div className="flex items-center gap-1 shrink-0 app-no-drag">
        <Tooltip
          content={hasUpdateAvailable ? 'Update Available — Click to Install' : 'Desktop Auto-Updater'}
          side="bottom"
        >
          <button
            type="button"
            onClick={onOpenUpdater}
            aria-label="Desktop Auto-Updater"
            className="relative w-8 h-8 flex items-center justify-center rounded-full text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all duration-150"
          >
            <ArrowUpCircle size={15} />
            {hasUpdateAvailable && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-black animate-pulse" />
            )}
          </button>
        </Tooltip>

        <Tooltip content="Discord Rich Presence (Amerta's)" side="bottom">
          <button
            type="button"
            onClick={onOpenDiscordRpc}
            aria-label="Discord Rich Presence"
            className="relative w-8 h-8 flex items-center justify-center rounded-full text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all duration-150"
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
        </Tooltip>

        <Tooltip content="Streamlabs / OBS Browser Source" side="bottom">
          <button
            type="button"
            onClick={onOpenStreamOverlay}
            aria-label="Streamlabs and OBS Browser Source"
            className="w-8 h-8 flex items-center justify-center rounded-full text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all duration-150"
          >
            <Cast size={15} />
          </button>
        </Tooltip>

        <Tooltip content="Keyboard Shortcuts" side="bottom">
          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label="Keyboard shortcuts"
            className="w-8 h-8 flex items-center justify-center rounded-full text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all duration-150"
          >
            <Keyboard size={15} />
          </button>
        </Tooltip>

        {/* Appearance: Accent Color Picker + Light / Dark Mode Switcher */}
        <div className="relative" ref={appearanceRef}>
          <Tooltip content="Theme & Accent Color" side="bottom">
            <button
              type="button"
              onClick={() => setAppearanceOpen((prev) => !prev)}
              aria-label="Open theme and accent color selector"
              aria-expanded={appearanceOpen}
              className={`relative w-8 h-8 flex items-center justify-center rounded-full transition-all duration-150 active:scale-95 ${
                appearanceOpen
                  ? 'bg-black/10 dark:bg-white/15 text-zinc-950 dark:text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <Palette size={15} />
              <span
                className="absolute bottom-1 right-1 w-2 h-2 rounded-full ring-1 ring-white dark:ring-black"
                style={{ backgroundColor: accentColor }}
                aria-hidden="true"
              />
            </button>
          </Tooltip>

          {appearanceOpen && (
            <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#232328] shadow-2xl p-3.5 z-50 space-y-3.5">
              {/* Light / Dark Mode Switcher */}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
                  Appearance
                </p>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-black/[0.05] dark:bg-white/[0.06]">
                  <button
                    type="button"
                    disabled={isThemeLocked}
                    onClick={(e) => onSetTheme('dark', e.currentTarget)}
                    className={`flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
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
                    disabled={isThemeLocked}
                    onClick={(e) => onSetTheme('light', e.currentTarget)}
                    className={`flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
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

                <div className="flex items-center justify-between gap-1.5 mb-3">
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

                {/* Interactive Custom HEX Input & Color Swatch */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span>Custom Picker / HEX</span>
                    {hexCopied ? (
                      <span className="text-[10.5px] font-medium text-emerald-500 flex items-center gap-1">
                        <Check size={11} /> Copied!
                      </span>
                    ) : (
                      <span className="text-[10.5px] text-zinc-400 dark:text-zinc-500">
                        Ketik / copas HEX
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 p-1.5 rounded-lg border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-black/25 focus-within:border-rose-500/70 dark:focus-within:border-white/40 focus-within:ring-1 focus-within:ring-rose-500/50 transition-colors">
                    {/* Swatch & Color Picker Button */}
                    <div
                      className="relative w-7 h-7 shrink-0 rounded-md overflow-hidden border border-black/15 dark:border-white/20 shadow-xs flex items-center justify-center cursor-pointer group"
                      title="Klik untuk buka color picker"
                      onClick={() => colorInputRef.current?.click()}
                    >
                      <div
                        className="w-full h-full"
                        style={{ backgroundColor: normalizeHexColor(accentColor) }}
                      />
                      <input
                        ref={colorInputRef}
                        type="color"
                        value={normalizeHexColor(accentColor)}
                        onChange={(e) => {
                          const hex = e.target.value.toUpperCase();
                          setHexInput(hex);
                          onAccentColorChange(hex);
                        }}
                        style={{ colorScheme: theme }}
                        aria-label="Pick custom accent color"
                        className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                      />
                      <Pipette
                        size={12}
                        className="absolute text-white drop-shadow pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity"
                      />
                    </div>

                    {/* Editable HEX text input */}
                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        value={hexInput}
                        onChange={(e) => handleHexChange(e.target.value)}
                        onBlur={handleHexBlur}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                        placeholder="#RRGGBB"
                        maxLength={9}
                        spellCheck={false}
                        aria-label="Hex color code input"
                        className="w-full bg-transparent font-mono text-xs font-semibold uppercase text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
                      />
                    </div>

                    {/* Screen Eyedropper (if browser supports EyeDropper API) */}
                    {typeof window !== 'undefined' && 'EyeDropper' in window && (
                      <button
                        type="button"
                        onClick={handleEyeDropper}
                        title="Ambil warna dari layar (Eyedropper)"
                        aria-label="Pick color from screen"
                        className="w-6 h-6 flex items-center justify-center rounded text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                      >
                        <Pipette size={13} />
                      </button>
                    )}

                    {/* Copy Button */}
                    <button
                      type="button"
                      onClick={handleCopyHex}
                      title="Copy kode HEX"
                      aria-label="Copy HEX code to clipboard"
                      className="h-6 px-1.5 flex items-center gap-1 rounded text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
                    >
                      {hexCopied ? (
                        <Check size={12} className="text-emerald-500" />
                      ) : (
                        <Copy size={12} />
                      )}
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Account Sign-In / Profile Menu */}
        <div className="relative" ref={accountRef}>
          {!authReady ? (
            <div className="w-8 h-8 rounded-full bg-black/10 dark:bg-white/10 animate-pulse mx-0.5" />
          ) : user || ytChannelTitle ? (
            <Tooltip content={effectiveName} side="bottom">
              <button
                type="button"
                onClick={() => setAccountOpen((prev) => !prev)}
                aria-label="Open account menu"
                className="w-9 h-9 rounded-full bg-white/90 dark:bg-[#1f1f1f] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center hover:scale-105 active:scale-95 transition-all"
              >
                {effectiveAvatar && !avatarFailed ? (
                  <img
                    src={effectiveAvatar}
                    alt={effectiveName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-7 h-7 rounded-full object-cover"
                  />
                ) : (
                  <span className="w-7 h-7 rounded-full bg-rose-600 text-white text-xs font-semibold flex items-center justify-center">
                    {userInitial}
                  </span>
                )}
              </button>
            </Tooltip>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={isAuthBusy}
              className="flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:scale-105 active:scale-95 disabled:opacity-50 text-xs font-semibold transition-all whitespace-nowrap shrink-0 mx-0.5"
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

        <div className="w-px h-4 bg-black/10 dark:bg-white/15 mx-0.5" aria-hidden="true" />

        {/* Integrated Window / Mini-Player Controls */}
        <Tooltip content="Switch to Mini Player" side="bottom">
          <button
            type="button"
            onClick={onToggleMiniPlayer}
            aria-label="Switch to Mini Player"
            className="w-8 h-8 flex items-center justify-center rounded-full text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all duration-150"
          >
            <PictureInPicture2 size={14} />
          </button>
        </Tooltip>
        {!(wcoVisible || isElectronDesktop) && (
          <Tooltip content={isMaximized ? 'Restore window frame' : 'Fill viewport'} side="bottom">
            <button
              type="button"
              onClick={onToggleMaximize}
              aria-label={isMaximized ? 'Restore window frame' : 'Fill viewport'}
              className="hidden md:flex w-8 h-8 items-center justify-center rounded-full text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-all duration-150"
            >
              {isMaximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
          </Tooltip>
        )}
      </div>
    </header>
  );
}

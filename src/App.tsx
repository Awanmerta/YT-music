import { DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Disc3,
  ExternalLink,
  Heart,
  Link2,
  LogIn,
  Play,
  Plus,
  RefreshCw,
  Shuffle,
  Trash2,
  Upload,
  WifiOff,
  X,
  Youtube,
} from 'lucide-react';
import { audioEngine } from './audio/audioEngine';
import { AlbumArtwork } from './components/AlbumArtwork';
import {
  CorruptionTransitionOverlay,
  type CorruptionTransitionRequest,
} from './components/CorruptionTransitionOverlay';
import { NewPlaylistModal, ShortcutsModal, WindowsInstallModal } from './components/Dialogs';
import { DiscordRpcModal, type DiscordRpcStatusInfo } from './components/DiscordRpcModal';
import {
  InAppFloatingLyrics,
  LYRICS_BROADCAST_CHANNEL,
  type LyricsOverlayAction,
  type LyricsSyncPayload,
} from './components/FloatingLyricsWindow';
import { MiniPlayer } from './components/MiniPlayer';
import { NowPlayingView } from './components/NowPlayingView';
import { PlayerBar } from './components/PlayerBar';
import { Sidebar } from './components/Sidebar';
import { StreamOverlayModal } from './components/StreamOverlayModal';
import { TitleBar } from './components/TitleBar';
import { TrackContextMenu, type TrackContextMenuState } from './components/TrackContextMenu';
import { TrackRow } from './components/TrackRow';
import {
  UpdaterModal,
  type UpdateCheckResult,
  type UpdaterConfigResponse,
} from './components/UpdaterModal';
import { YouTubePlayerBridge } from './components/YouTubePlayerBridge';
import {
  DEFAULT_ARTWORKS,
  EQ_PRESETS,
  INITIAL_EQ_BANDS,
  INITIAL_TRACKS,
  LEGACY_DEFAULT_PLAYLIST_IDS,
  extractYouTubeVideoId,
  formatTime,
} from './data/catalog';
import {
  auth,
  clearYouTubeAccessToken,
  createPlaylistInCloud,
  deletePlaylistInCloud,
  getYouTubeAccessToken,
  removeLikedTrackFromCloud,
  removeTasteFeedbackFromCloud,
  saveLikedTrackToCloud,
  saveRecentTrackToCloud,
  saveTasteFeedbackToCloud,
  signInWithGoogle,
  signInWithYouTube,
  signOutAccount,
  subscribeUserCloudLibrary,
  syncUserProfile,
  updatePlaylistInCloud,
} from './firebase';
import {
  YOUTUBE_DATA_API_ENABLE_URL,
  YouTubeAuthExpiredError,
  type YouTubeChannelProfile,
  YouTubeSyncDetailedError,
  type YouTubeSyncedPlaylist,
  extractYouTubePlaylistId,
  fetchUserYouTubeChannel,
  fetchUserYouTubeLikedTracks,
  fetchUserYouTubePlaylists,
  fetchYouTubePlaylistTracks,
  syncPublicYouTubeChannel,
} from './services/youtubeSync';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import {
  DEFAULT_ACCENT_COLOR,
  applyAccentColor,
  normalizeHexColor,
} from './utils/accentColor';
import {
  ClientView,
  EqBand,
  EqPresetName,
  LyricLine,
  MoodCategory,
  NowPlayingTab,
  Playlist,
  RepeatMode,
  TasteFeedbackEntry,
  Track,
} from './types/music';

interface HistoryEntry {
  view: ClientView;
  playlistId: string | null;
}

interface YtmHomeItem {
  type: string;
  id: string;
  playlistId: string | null;
  albumId: string | null;
  videoId: string | null;
  name: string;
  artist: string;
  artwork: string;
}

interface YtmHomeSection {
  title: string;
  contents: YtmHomeItem[];
}

interface YtmSearchPlaylist {
  id: string;
  playlistId: string;
  name: string;
  artist: string;
  artwork: string;
}

const MOOD_TABS: MoodCategory[] = ['All', 'Focus', 'Late Night', 'Energize', 'Chill', 'Workout'];

function getSafeAccountLabel(
  firebaseUser: User | null,
  channel: YouTubeChannelProfile | null
): string {
  if (channel?.title?.trim()) return channel.title.trim();
  const rawName = firebaseUser?.displayName?.trim() || '';
  if (rawName && !rawName.includes('@')) return rawName;
  return 'YT Music Listener';
}

const STORAGE_KEYS = {
  theme: 'ytm_win11_theme',
  accentColor: 'ytm_win11_accent_color',
  liked: 'ytm_win11_liked',
  playlists: 'ytm_win11_playlists',
  recent: 'ytm_win11_recent',
  volume: 'ytm_win11_volume',
  eq: 'ytm_win11_eq',
  crossfade: 'ytm_win11_crossfade',
  tracksCache: 'ytm_win11_tracks_cache',
  tasteFeedback: 'ytm_win11_taste_feedback',
  homeCache: 'ytm_win11_home_cache',
  playbackState: 'ytm_win11_playback_state',
  lastUid: 'ytm_win11_last_uid',
};

interface CachedHomeState {
  quickPicks: Track[];
  recommendedPlaylists: YtmSearchPlaylist[];
  basisLabel: string | null;
  sections: YtmHomeSection[];
  signature: string;
}

interface CachedPlaybackState {
  currentTrack: Track | null;
  currentTrackId: string | null;
  currentTime: number;
  trackDuration: number;
  queueIds: string[];
  contextQueueIds: string[];
  contextLabel: string | null;
  autoplayIds: string[];
  autoplayTracks?: Track[];
  queueTracks?: Track[];
  contextTracks?: Track[];
  activeSimilarityFocus: Track | null;
}

interface StartupCacheBundle {
  lastUid: string | null;
  ytChannel: YouTubeChannelProfile | null;
  ytPlaylists: YouTubeSyncedPlaylist[];
  ytLiked: Track[];
  home: CachedHomeState | null;
  playback: CachedPlaybackState | null;
}

function loadStartupCaches(): StartupCacheBundle {
  let lastUid: string | null = null;
  let ytChannel: YouTubeChannelProfile | null = null;
  let ytPlaylists: YouTubeSyncedPlaylist[] = [];
  let ytLiked: Track[] = [];
  let home: CachedHomeState | null = null;
  let playback: CachedPlaybackState | null = null;

  try {
    lastUid = localStorage.getItem(STORAGE_KEYS.lastUid);
    const ytKey = lastUid ? `ytm_win11_yt_cache_${lastUid}` : 'ytm_win11_yt_public_cache';
    const ytRaw =
      localStorage.getItem(ytKey) ||
      (lastUid ? localStorage.getItem('ytm_win11_yt_public_cache') : null);
    if (ytRaw) {
      const parsed = JSON.parse(ytRaw) as {
        channel?: YouTubeChannelProfile | null;
        playlists?: YouTubeSyncedPlaylist[];
        liked?: Track[];
      };
      if (parsed.channel) ytChannel = parsed.channel;
      if (Array.isArray(parsed.playlists)) ytPlaylists = parsed.playlists;
      if (Array.isArray(parsed.liked)) ytLiked = parsed.liked;
    }
  } catch {
    // ignore cache parse errors
  }

  try {
    const homeRaw = localStorage.getItem(STORAGE_KEYS.homeCache);
    if (homeRaw) {
      const parsed = JSON.parse(homeRaw) as Partial<CachedHomeState>;
      if (parsed && Array.isArray(parsed.quickPicks)) {
        home = {
          quickPicks: parsed.quickPicks,
          recommendedPlaylists: Array.isArray(parsed.recommendedPlaylists)
            ? parsed.recommendedPlaylists
            : [],
          basisLabel: typeof parsed.basisLabel === 'string' ? parsed.basisLabel : null,
          sections: Array.isArray(parsed.sections) ? parsed.sections : [],
          signature: typeof parsed.signature === 'string' ? parsed.signature : '',
        };
      }
    }
  } catch {
    // ignore home cache parse errors
  }

  try {
    const pbRaw = localStorage.getItem(STORAGE_KEYS.playbackState);
    if (pbRaw) {
      const parsed = JSON.parse(pbRaw) as Partial<CachedPlaybackState>;
      if (parsed && typeof parsed === 'object') {
        const safeCurrent =
          parsed.currentTrack && parsed.currentTrack.source !== 'local' ? parsed.currentTrack : null;
        const safeCurrentId =
          safeCurrent?.id ??
          (typeof parsed.currentTrackId === 'string' && !parsed.currentTrackId.startsWith('local-')
            ? parsed.currentTrackId
            : null);
        const rawContextLabel = typeof parsed.contextLabel === 'string' ? parsed.contextLabel : null;
        const isLegacyNonPlaylistContext =
          rawContextLabel === 'Speed dial' ||
          rawContextLabel === 'Quick picks' ||
          rawContextLabel === 'Top songs' ||
          rawContextLabel === 'Recently Played';
        playback = {
          currentTrack: safeCurrent,
          currentTrackId: safeCurrentId,
          currentTime:
            typeof parsed.currentTime === 'number' && Number.isFinite(parsed.currentTime)
              ? Math.max(0, parsed.currentTime)
              : 0,
          trackDuration:
            typeof parsed.trackDuration === 'number' && parsed.trackDuration > 0
              ? parsed.trackDuration
              : safeCurrent?.duration ?? 210,
          queueIds: Array.isArray(parsed.queueIds)
            ? parsed.queueIds.filter((id): id is string => typeof id === 'string' && !id.startsWith('local-'))
            : [],
          contextQueueIds: isLegacyNonPlaylistContext
            ? []
            : Array.isArray(parsed.contextQueueIds)
              ? parsed.contextQueueIds.filter(
                  (id): id is string => typeof id === 'string' && !id.startsWith('local-')
                )
              : [],
          contextLabel: isLegacyNonPlaylistContext ? null : rawContextLabel,
          autoplayIds: Array.isArray(parsed.autoplayIds)
            ? parsed.autoplayIds.filter(
                (id): id is string => typeof id === 'string' && !id.startsWith('local-')
              )
            : [],
          autoplayTracks: Array.isArray(parsed.autoplayTracks)
            ? parsed.autoplayTracks.filter((t) => t && t.source !== 'local')
            : [],
          queueTracks: Array.isArray(parsed.queueTracks)
            ? parsed.queueTracks.filter((t) => t && t.source !== 'local')
            : [],
          contextTracks: isLegacyNonPlaylistContext
            ? []
            : Array.isArray(parsed.contextTracks)
              ? parsed.contextTracks.filter((t) => t && t.source !== 'local')
              : [],
          activeSimilarityFocus:
            parsed.activeSimilarityFocus && parsed.activeSimilarityFocus.source !== 'local'
              ? parsed.activeSimilarityFocus
              : null,
        };
      }
    }
  } catch {
    // ignore playback cache parse errors
  }

  return { lastUid, ytChannel, ytPlaylists, ytLiked, home, playback };
}

function normalizeApiTrack(raw: any): Track {
  return {
    id: raw.id || `yt-${raw.youtubeId}`,
    youtubeId: raw.youtubeId,
    title: raw.title || 'Untitled Track',
    artist: raw.artist || 'YouTube Music',
    album: raw.album || 'YouTube Music',
    duration: Number(raw.duration) || 210,
    artwork: raw.artwork || DEFAULT_ARTWORKS[0],
    mood: raw.mood || 'Late Night',
    genre: raw.genre || 'YouTube Music',
    year: raw.year || new Date().getFullYear(),
    plays: raw.plays || 'YT Music',
    source: 'youtube',
    lyrics: Array.isArray(raw.lyrics) ? raw.lyrics : [],
    synth: INITIAL_TRACKS[0].synth,
  };
}

export default function App() {
  const startupCacheRef = useRef<StartupCacheBundle | null>(null);
  if (!startupCacheRef.current) {
    startupCacheRef.current = loadStartupCaches();
  }
  const startupCache = startupCacheRef.current;
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  // Firebase Auth State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAuthBusy, setIsAuthBusy] = useState(false);

  // Theme & Accent Color (Windows 11 Dark Mica + Rose default)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    return saved === 'light' ? 'light' : 'dark';
  });

  const [accentColor, setAccentColor] = useState<string>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.accentColor);
    return saved ? normalizeHexColor(saved) : DEFAULT_ACCENT_COLOR;
  });

  const appliedThemeRef = useRef<'dark' | 'light' | null>(null);
  const themeSwitchEpochRef = useRef(0);
  const lastThemeSwitchAtRef = useRef(0);
  const themeCooldownTimerRef = useRef<number | null>(null);
  const corruptionSafetyTimerRef = useRef<number | null>(null);
  const [isThemeLocked, setIsThemeLocked] = useState(false);
  const [corruptionTransition, setCorruptionTransition] =
    useState<CorruptionTransitionRequest | null>(null);

  const applyThemeDocument = useCallback((nextTheme: 'dark' | 'light', syncDesktop = true) => {
    const root = document.documentElement;
    if (appliedThemeRef.current !== nextTheme) {
      appliedThemeRef.current = nextTheme;
      if (nextTheme === 'dark') {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
      localStorage.setItem(STORAGE_KEYS.theme, nextTheme);

      const bgHex = nextTheme === 'dark' ? '#000000' : '#eff0f3';
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', bgHex);
      }
    }
    if (syncDesktop) {
      window.ytmDesktop?.setTheme(nextTheme);
    }
  }, []);

  useEffect(() => {
    const isSwitching = document.documentElement.classList.contains('theme-switching');
    applyThemeDocument(theme, !isSwitching);
  }, [theme, applyThemeDocument]);

  useEffect(() => {
    document.documentElement.classList.add('corruption-mist-active');
    return () => {
      document.documentElement.classList.remove('corruption-mist-active');
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('corruption-active', Boolean(corruptionTransition));
    return () => {
      document.documentElement.classList.remove('corruption-active');
    };
  }, [corruptionTransition]);

  useEffect(() => {
    return () => {
      if (themeCooldownTimerRef.current !== null) {
        window.clearTimeout(themeCooldownTimerRef.current);
      }
      if (corruptionSafetyTimerRef.current !== null) {
        window.clearTimeout(corruptionSafetyTimerRef.current);
      }
    };
  }, []);

  const performAtomicThemeSwap = useCallback(
    (nextTheme: 'dark' | 'light', epoch: number) => {
      const root = document.documentElement;
      root.classList.add('theme-switching');
      applyThemeDocument(nextTheme, true);
      flushSync(() => {
        setTheme(nextTheme);
      });
      void root.offsetHeight;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (themeSwitchEpochRef.current === epoch) {
            root.classList.remove('theme-switching');
          }
        });
      });
    },
    [applyThemeDocument]
  );

  const handleCorruptionComplete = useCallback((requestId: number) => {
    if (themeSwitchEpochRef.current !== requestId) return;
    if (corruptionSafetyTimerRef.current !== null) {
      window.clearTimeout(corruptionSafetyTimerRef.current);
      corruptionSafetyTimerRef.current = null;
    }
    document.documentElement.classList.remove('corruption-active');
    setCorruptionTransition((prev) => (prev && prev.id === requestId ? null : prev));
  }, []);

  const handleSetTheme = useCallback(
    (nextTheme: 'dark' | 'light', triggerEl?: HTMLElement | null) => {
      if (nextTheme === theme) return;
      const now = Date.now();
      if (isThemeLocked || now - lastThemeSwitchAtRef.current < 1000) return;

      lastThemeSwitchAtRef.current = now;
      setIsThemeLocked(true);
      if (themeCooldownTimerRef.current !== null) {
        window.clearTimeout(themeCooldownTimerRef.current);
      }
      themeCooldownTimerRef.current = window.setTimeout(() => {
        setIsThemeLocked(false);
        themeCooldownTimerRef.current = null;
      }, 1000);

      const epoch = ++themeSwitchEpochRef.current;
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const hasShellFrame = Boolean(document.getElementById('app-shell-frame'));

      if (prefersReducedMotion || !hasShellFrame) {
        if (corruptionSafetyTimerRef.current !== null) {
          window.clearTimeout(corruptionSafetyTimerRef.current);
          corruptionSafetyTimerRef.current = null;
        }
        document.documentElement.classList.remove('corruption-active');
        setCorruptionTransition(null);
        performAtomicThemeSwap(nextTheme, epoch);
        return;
      }

      const rect = triggerEl?.getBoundingClientRect();
      const originX = rect ? rect.left + rect.width / 2 : window.innerWidth - 160;
      const originY = rect ? rect.top + rect.height / 2 : 96;

      if (corruptionSafetyTimerRef.current !== null) {
        window.clearTimeout(corruptionSafetyTimerRef.current);
      }
      corruptionSafetyTimerRef.current = window.setTimeout(() => {
        if (themeSwitchEpochRef.current === epoch) {
          document.documentElement.classList.remove('theme-switching');
          document.documentElement.classList.remove('corruption-active');
          setCorruptionTransition(null);
          corruptionSafetyTimerRef.current = null;
        }
      }, 1100);

      document.documentElement.classList.add('corruption-active');
      performAtomicThemeSwap(nextTheme, epoch);
      setCorruptionTransition({
        id: epoch,
        targetTheme: nextTheme,
        originX,
        originY,
        accentColor,
      });
    },
    [theme, isThemeLocked, accentColor, performAtomicThemeSwap]
  );

  useEffect(() => {
    const normalized = normalizeHexColor(accentColor);
    applyAccentColor(normalized);
    localStorage.setItem(STORAGE_KEYS.accentColor, normalized);
  }, [accentColor]);

  // Tracks registry (merges initial offline synth tracks + cached YT Music tracks + restored playback tracks)
  const [tracks, setTracks] = useState<Track[]>(() => {
    const map = new Map<string, Track>();
    for (const t of INITIAL_TRACKS) map.set(t.id, t);
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.tracksCache);
      if (saved) {
        const parsed = JSON.parse(saved) as Track[];
        if (Array.isArray(parsed)) {
          for (const t of parsed) {
            if (t && t.source === 'youtube') map.set(t.id, t);
          }
        }
      }
    } catch {
      // ignore
    }
    const extraInitial: Array<Track | null | undefined> = [
      ...(startupCache.home?.quickPicks ?? []),
      ...startupCache.ytLiked,
      startupCache.playback?.currentTrack,
      startupCache.playback?.activeSimilarityFocus,
      ...(startupCache.playback?.autoplayTracks ?? []),
      ...(startupCache.playback?.queueTracks ?? []),
      ...(startupCache.playback?.contextTracks ?? []),
    ];
    for (const t of extraInitial) {
      if (t && t.source !== 'local') {
        const existing = map.get(t.id);
        map.set(t.id, existing && existing.lyrics.length > 0 ? { ...t, lyrics: existing.lyrics } : t);
      }
    }
    return Array.from(map.values());
  });

  const mergeTracks = useCallback((incoming: Track[]) => {
    if (incoming.length === 0) return;
    setTracks((prev) => {
      const map = new Map<string, Track>();
      for (const t of prev) map.set(t.id, t);
      for (const t of incoming) {
        const existing = map.get(t.id);
        map.set(t.id, existing && existing.lyrics.length > 0 ? { ...t, lyrics: existing.lyrics } : t);
      }
      const next = Array.from(map.values());
      try {
        const ytOnly = next.filter((t) => t.source === 'youtube').slice(-120);
        localStorage.setItem(STORAGE_KEYS.tracksCache, JSON.stringify(ytOnly));
      } catch {
        // ignore quota
      }
      return next;
    });
  }, []);

  const [playlists, setPlaylists] = useState<Playlist[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.playlists);
      if (saved) {
        const parsed = JSON.parse(saved) as Playlist[];
        if (Array.isArray(parsed)) {
          return parsed.filter((p) => p && !LEGACY_DEFAULT_PLAYLIST_IDS.has(p.id));
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [likedIds, setLikedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.liked);
      if (saved) return JSON.parse(saved) as string[];
    } catch {
      // ignore
    }
    return [];
  });

  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.recent);
      if (saved) return JSON.parse(saved) as string[];
    } catch {
      // ignore
    }
    return [];
  });

  const [tasteFeedback, setTasteFeedback] = useState<Record<string, TasteFeedbackEntry>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.tasteFeedback);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, TasteFeedbackEntry>;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore
    }
    return {};
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.playlists, JSON.stringify(playlists));
  }, [playlists]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.liked, JSON.stringify(likedIds));
  }, [likedIds]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(recentIds));
  }, [recentIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.tasteFeedback, JSON.stringify(tasteFeedback));
    } catch {
      // ignore quota
    }
  }, [tasteFeedback]);

  // Live YT Music Home, Personalized Recommendations & Search State (hydrated synchronously from homeCache)
  const [ytmHomeSections, setYtmHomeSections] = useState<YtmHomeSection[]>(
    () => startupCache.home?.sections ?? []
  );
  const [ytmHomeQuickPicks, setYtmHomeQuickPicks] = useState<Track[]>(
    () => startupCache.home?.quickPicks ?? []
  );
  const [ytmMoodQuickPicks, setYtmMoodQuickPicks] = useState<Track[]>([]);
  const [ytmRecommendedPlaylists, setYtmRecommendedPlaylists] = useState<YtmSearchPlaylist[]>(
    () => startupCache.home?.recommendedPlaylists ?? []
  );
  const [recommendationBasis, setRecommendationBasis] = useState<string | null>(
    () => startupCache.home?.basisLabel ?? null
  );
  const [activeSimilarityFocus, setActiveSimilarityFocus] = useState<Track | null>(
    () => startupCache.playback?.activeSimilarityFocus ?? null
  );
  const [trackContextMenu, setTrackContextMenu] = useState<TrackContextMenuState | null>(null);
  const [isRefreshingRecommendations, setIsRefreshingRecommendations] = useState(false);
  const [recommendationRefreshNonce, setRecommendationRefreshNonce] = useState(0);
  const [isLoadingHome, setIsLoadingHome] = useState(
    () => !(startupCache.home && startupCache.home.quickPicks.length > 0)
  );

  const [ytmSearchSongs, setYtmSearchSongs] = useState<Track[]>([]);
  const [ytmSearchPlaylists, setYtmSearchPlaylists] = useState<YtmSearchPlaylist[]>([]);
  const [isSearchingYtm, setIsSearchingYtm] = useState(false);

  const [activeRemotePlaylist, setActiveRemotePlaylist] = useState<{
    id: string;
    name: string;
    description: string;
    artwork: string;
    tracks: Track[];
  } | null>(null);
  const [isLoadingPlaylist, setIsLoadingPlaylist] = useState(false);

  // YouTube Account Sync State (hydrated synchronously from last cached profile; OAuth token remains in-memory)
  const [ytChannel, setYtChannel] = useState<YouTubeChannelProfile | null>(
    () => startupCache.ytChannel
  );
  const [ytAccountPlaylists, setYtAccountPlaylists] = useState<YouTubeSyncedPlaylist[]>(
    () => startupCache.ytPlaylists
  );
  const [ytLikedTracks, setYtLikedTracks] = useState<Track[]>(() => startupCache.ytLiked);
  const [isSyncingYouTube, setIsSyncingYouTube] = useState(false);
  const [hasYouTubeToken, setHasYouTubeToken] = useState(false);
  const [ytDataApiConnected, setYtDataApiConnected] = useState(false);
  const [ytSyncError, setYtSyncError] = useState<string | null>(null);
  const [ytSyncErrorReason, setYtSyncErrorReason] = useState<string | null>(null);
  const [ytChannelHandleInput, setYtChannelHandleInput] = useState('');
  const [isSyncingPublicChannel, setIsSyncingPublicChannel] = useState(false);
  const [ytPlaylistUrlInput, setYtPlaylistUrlInput] = useState('');
  const [isImportingYtPlaylist, setIsImportingYtPlaylist] = useState(false);

  // Navigation & Window State
  const [history, setHistory] = useState<HistoryEntry[]>([{ view: 'home', playlistId: null }]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const currentNav = history[historyIdx];
  const [moodFilter, setMoodFilter] = useState<MoodCategory>('All');
  const [libraryTab, setLibraryTab] = useState<'playlists' | 'youtube' | 'liked' | 'local' | 'recent'>('playlists');
  const [searchQuery, setSearchQuery] = useState('');
  const [youtubeInput, setYoutubeInput] = useState('');

  const [isMaximized, setIsMaximized] = useState(true);
  const [isMiniPlayer, setIsMiniPlayer] = useState(false);
  const [isNowPlayingOpen, setIsNowPlayingOpen] = useState(false);
  const [nowPlayingTab, setNowPlayingTab] = useState<NowPlayingTab>('up-next');
  const [showVideoStage, setShowVideoStage] = useState(false);
  const [isLoadingTrackMeta, setIsLoadingTrackMeta] = useState(false);
  const [isLyricsOverlayOpen, setIsLyricsOverlayOpen] = useState(false);
  const [isLyricsOverlayLocked, setIsLyricsOverlayLocked] = useState(false);
  const [lyricsOverlayOpacity, setLyricsOverlayOpacity] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('ytm_win11_lyrics_opacity');
      if (raw !== null) {
        const saved = Number(raw);
        if (Number.isFinite(saved) && saved >= 0 && saved <= 1) return saved;
      }
    } catch {
      // ignore
    }
    return 0.55;
  });

  // Modals & Toast
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [streamOverlayOpen, setStreamOverlayOpen] = useState(false);
  const [updaterOpen, setUpdaterOpen] = useState(false);
  const [updaterConfig, setUpdaterConfig] = useState<UpdaterConfigResponse | null>(null);
  const [updateCheckResult, setUpdateCheckResult] = useState<UpdateCheckResult>({ status: 'idle' });
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false);
  const [updateInstallSuccess, setUpdateInstallSuccess] = useState<{
    filesWritten: number;
    depsChanged: boolean;
  } | null>(null);
  const [discordRpcOpen, setDiscordRpcOpen] = useState(false);
  const [discordRpcStatus, setDiscordRpcStatus] = useState<DiscordRpcStatusInfo>({
    enabled: true,
    clientId: '',
    hasClientId: false,
    status: 'needs_client_id',
    discordUser: null,
    lastError: null,
    activityTitle: "Amerta's",
  });
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<{ label: string; onClick: () => void } | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const showToast = useCallback(
    (msg: string, action?: { label: string; onClick: () => void } | null) => {
      setToastMessage(msg);
      setToastAction(action ?? null);
    },
    []
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        try {
          localStorage.setItem(STORAGE_KEYS.lastUid, firebaseUser.uid);
        } catch {
          // ignore
        }
        void syncUserProfile(firebaseUser, theme).catch(() => {});
      }
      const hydratedForSameUser =
        (firebaseUser && startupCache.lastUid === firebaseUser.uid) ||
        (!firebaseUser && !startupCache.lastUid);
      if (hydratedForSameUser && (ytChannel || ytAccountPlaylists.length > 0 || ytLikedTracks.length > 0)) {
        return;
      }
      const cacheKey = firebaseUser
        ? `ytm_win11_yt_cache_${firebaseUser.uid}`
        : 'ytm_win11_yt_public_cache';
      try {
        const cached =
          localStorage.getItem(cacheKey) ||
          (firebaseUser ? localStorage.getItem('ytm_win11_yt_public_cache') : null);
        if (cached) {
          const parsed = JSON.parse(cached) as {
            channel?: YouTubeChannelProfile | null;
            playlists?: YouTubeSyncedPlaylist[];
            liked?: Track[];
          };
          if (parsed.channel) setYtChannel(parsed.channel);
          if (Array.isArray(parsed.playlists)) setYtAccountPlaylists(parsed.playlists);
          if (Array.isArray(parsed.liked)) {
            setYtLikedTracks(parsed.liked);
            mergeTracks(parsed.liked);
          }
        }
      } catch {
        // ignore cache parse errors
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = subscribeUserCloudLibrary(user.uid, {
      onLikedChange: (cloudTracks, ids) => {
        mergeTracks(cloudTracks);
        setLikedIds((prev) =>
          prev.length === ids.length && prev.every((v, i) => v === ids[i]) ? prev : ids
        );
      },
      onPlaylistsChange: (cloudPlaylists) => {
        const cleaned = cloudPlaylists.filter((cp) => !LEGACY_DEFAULT_PLAYLIST_IDS.has(cp.id));
        setPlaylists((prev) =>
          cleaned.length > 0
            ? cleaned
            : prev.filter((p) => !LEGACY_DEFAULT_PLAYLIST_IDS.has(p.id))
        );
      },
      onRecentChange: (cloudTracks, ids) => {
        mergeTracks(cloudTracks);
        if (ids.length > 0) {
          setRecentIds((prev) =>
            prev.length === ids.length && prev.every((v, i) => v === ids[i]) ? prev : ids
          );
        }
      },
      onTasteFeedbackChange: (entries) => {
        if (entries.length === 0) return;
        setTasteFeedback((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const entry of entries) {
            const existing = next[entry.trackId];
            if (!existing || entry.updatedAt > existing.updatedAt) {
              next[entry.trackId] = entry;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
    });
    return () => unsub();
  }, [authReady, user, mergeTracks]);

  const runYouTubeSync = useCallback(
    async (accessToken: string, silent = false, targetUid?: string) => {
      setIsSyncingYouTube(true);
      setYtSyncError(null);
      setYtSyncErrorReason(null);
      try {
        const [channelRes, playlistsRes] = await Promise.all([
          fetchUserYouTubeChannel(accessToken),
          fetchUserYouTubePlaylists(accessToken),
        ]);
        const likedRes = await fetchUserYouTubeLikedTracks(
          accessToken,
          channelRes?.likesPlaylistId
        );

        setYtChannel(channelRes);
        setYtAccountPlaylists((prev) => {
          const imported = prev.filter((p) => p.privacyStatus === 'imported');
          const merged = [...playlistsRes];
          for (const imp of imported) {
            if (!merged.some((m) => m.id === imp.id)) merged.push(imp);
          }
          return merged;
        });
        setYtLikedTracks(likedRes);
        setHasYouTubeToken(true);
        setYtDataApiConnected(true);
        if (likedRes.length > 0) {
          mergeTracks(likedRes);
        }

        const cacheUid = targetUid || auth.currentUser?.uid;
        if (cacheUid) {
          try {
            localStorage.setItem(
              `ytm_win11_yt_cache_${cacheUid}`,
              JSON.stringify({
                channel: channelRes,
                playlists: playlistsRes,
                liked: likedRes.slice(0, 35),
              })
            );
          } catch {
            // ignore quota
          }
        }

        if (!channelRes) {
          setYtSyncError(
            'Akun Google ini belum memiliki Channel YouTube. Klik "Switch YouTube Channel" atau tautkan @handle channel di bawah.'
          );
        } else if (!silent) {
          showToast(
            `Synced ${channelRes.title}: ${playlistsRes.length} playlists & ${likedRes.length} liked tracks`
          );
        }
      } catch (err) {
        setYtDataApiConnected(false);
        if (err instanceof YouTubeAuthExpiredError) {
          clearYouTubeAccessToken();
          setHasYouTubeToken(false);
          setYtSyncError('Sesi izin YouTube berakhir. Klik Sync atau Switch YouTube Channel.');
          setYtSyncErrorReason('expired');
        } else {
          const reason = err instanceof YouTubeSyncDetailedError ? err.reason : 'unknown';
          const msg = err instanceof Error ? err.message : 'Failed to sync YouTube account';
          setYtSyncError(msg);
          setYtSyncErrorReason(reason);

          // If Data API v3 is not enabled yet, refresh public channel playlists if a handle was linked
          if (reason === 'accessNotConfigured' && (ytChannel?.customUrl || ytChannel?.id)) {
            try {
              const pub = await syncPublicYouTubeChannel(ytChannel.customUrl || ytChannel.id);
              setYtChannel(pub.channel);
              setYtAccountPlaylists((prev) => {
                const imported = prev.filter((p) => p.privacyStatus === 'imported');
                const merged = [...pub.playlists];
                for (const imp of imported) {
                  if (!merged.some((m) => m.id === imp.id)) merged.push(imp);
                }
                const cacheUid = targetUid || auth.currentUser?.uid;
                const cacheKey = cacheUid
                  ? `ytm_win11_yt_cache_${cacheUid}`
                  : 'ytm_win11_yt_public_cache';
                try {
                  localStorage.setItem(
                    cacheKey,
                    JSON.stringify({
                      channel: pub.channel,
                      playlists: merged,
                      liked: ytLikedTracks.slice(0, 35),
                    })
                  );
                } catch {
                  // ignore
                }
                return merged;
              });
            } catch {
              // ignore silent fallback failure
            }
          }

          if (!silent) {
            if (reason === 'accessNotConfigured') {
              if (!ytChannel) {
                setLibraryTab('youtube');
                setHistory((prev) => [...prev.slice(0, historyIdx + 1), { view: 'library', playlistId: null }]);
                setHistoryIdx((idx) => idx + 1);
              }
              showToast('YouTube Data API v3 belum aktif di project gen-lang-client-0934503417');
            } else {
              showToast('Could not read YouTube playlists — see details in Library → YouTube Account');
            }
          }
        }
      } finally {
        setIsSyncingYouTube(false);
      }
    },
    [historyIdx, mergeTracks, showToast, ytChannel, ytLikedTracks]
  );

  const handleAuthPopup = useCallback(
    async (useYouTubePrompt: boolean) => {
      setIsAuthBusy(true);
      const startedAt = Date.now();
      try {
        const { user: signedInUser, accessToken } = useYouTubePrompt
          ? await signInWithYouTube()
          : await signInWithGoogle();
        await syncUserProfile(signedInUser, theme);
        if (accessToken) {
          setHasYouTubeToken(true);
          void runYouTubeSync(accessToken, false, signedInUser.uid);
        } else {
          showToast(`Signed in as ${getSafeAccountLabel(signedInUser, ytChannel)}`);
        }
      } catch (err) {
        console.error('Sign-In error:', err);
        const code = (err as { code?: string })?.code || '';
        const message = err instanceof Error ? err.message : 'Sign-in cancelled';
        const elapsed = Date.now() - startedAt;

        if (code === 'auth/unauthorized-domain' || message.includes('unauthorized-domain')) {
          showToast(
            `Add "${window.location.hostname}" to Firebase Console → Authentication → Settings → Authorized domains`
          );
        } else if (code === 'auth/popup-closed-by-user' || message.includes('popup-closed-by-user')) {
          if (elapsed < 1800) {
            showToast('Sign-in popup closed automatically. Try updating Electron or open in Edge/Chrome.');
          }
        } else if (code === 'auth/popup-blocked' || message.includes('popup-blocked')) {
          showToast('Popup blocked — please allow popups to sign in');
        } else {
          showToast(`Sign-In failed${code ? ` (${code})` : ''}`);
        }
      } finally {
        setIsAuthBusy(false);
      }
    },
    [theme, showToast, runYouTubeSync, ytChannel]
  );

  const handleSignIn = useCallback(() => handleAuthPopup(false), [handleAuthPopup]);
  const handleSwitchYouTubeChannel = useCallback(() => handleAuthPopup(true), [handleAuthPopup]);

  const handleSyncYouTube = useCallback(async () => {
    const existingToken = getYouTubeAccessToken();
    if (existingToken) {
      await runYouTubeSync(existingToken, false);
      return;
    }
    if (ytChannel?.customUrl || ytChannel?.id) {
      setIsSyncingPublicChannel(true);
      setYtSyncError(null);
      setYtSyncErrorReason(null);
      try {
        const pub = await syncPublicYouTubeChannel(ytChannel.customUrl || ytChannel.id);
        setYtChannel(pub.channel);
        setYtAccountPlaylists((prev) => {
          const imported = prev.filter((p) => p.privacyStatus === 'imported');
          const merged = [...pub.playlists];
          for (const imp of imported) {
            if (!merged.some((m) => m.id === imp.id)) merged.push(imp);
          }
          const cacheKey = user ? `ytm_win11_yt_cache_${user.uid}` : 'ytm_win11_yt_public_cache';
          try {
            localStorage.setItem(
              cacheKey,
              JSON.stringify({
                channel: pub.channel,
                playlists: merged,
                liked: ytLikedTracks.slice(0, 35),
              })
            );
          } catch {
            // ignore
          }
          return merged;
        });
        showToast(`Synced ${pub.channel.title} (${pub.playlists.length} public playlists)`);
        return;
      } catch {
        // fall through to OAuth prompt
      } finally {
        setIsSyncingPublicChannel(false);
      }
    }
    await handleAuthPopup(true);
  }, [runYouTubeSync, handleAuthPopup, ytChannel, user, ytLikedTracks, showToast]);

  const handleSyncPublicChannel = useCallback(
    async (rawQuery: string) => {
      const cleaned = rawQuery.trim();
      if (!cleaned) {
        showToast('Masukkan @handle atau link channel YouTube Anda');
        return;
      }
      setIsSyncingPublicChannel(true);
      setYtSyncError(null);
      setYtSyncErrorReason(null);
      try {
        const { channel, playlists: publicPlaylists } = await syncPublicYouTubeChannel(cleaned);
        setYtChannel(channel);
        setYtAccountPlaylists((prev) => {
          const imported = prev.filter((p) => p.privacyStatus === 'imported');
          const merged = [...publicPlaylists];
          for (const imp of imported) {
            if (!merged.some((m) => m.id === imp.id)) merged.push(imp);
          }
          const cacheKey = user ? `ytm_win11_yt_cache_${user.uid}` : 'ytm_win11_yt_public_cache';
          try {
            localStorage.setItem(
              cacheKey,
              JSON.stringify({
                channel,
                playlists: merged,
                liked: ytLikedTracks.slice(0, 35),
              })
            );
          } catch {
            // ignore
          }
          return merged;
        });
        setYtChannelHandleInput('');
        showToast(
          `Channel synced: ${channel.title} (${publicPlaylists.length} public playlists)`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Channel YouTube tidak ditemukan';
        setYtSyncError(msg);
        showToast(msg);
      } finally {
        setIsSyncingPublicChannel(false);
      }
    },
    [showToast, user, ytLikedTracks]
  );

  const handleImportYouTubePlaylist = useCallback(
    async (rawInput: string) => {
      const playlistId = extractYouTubePlaylistId(rawInput);
      if (!playlistId) {
        showToast('Paste a valid YouTube / YT Music playlist URL or ID (e.g. ?list=PL...)');
        return;
      }
      setIsImportingYtPlaylist(true);
      try {
        const res = await fetch(`/api/ytm/playlist/${encodeURIComponent(playlistId)}`);
        if (!res.ok) throw new Error('Playlist fetch failed');
        const data = await res.json();
        const importedTracks: Track[] = Array.isArray(data.tracks)
          ? data.tracks.map(normalizeApiTrack)
          : [];
        if (importedTracks.length === 0) {
          showToast('Playlist is empty or private (switch channel to sync private playlists)');
          return;
        }
        mergeTracks(importedTracks);
        const importedPl: YouTubeSyncedPlaylist = {
          id: playlistId,
          title: data.name || 'Imported YT Music Playlist',
          description: data.description || 'Imported via YouTube Music URL',
          artwork: data.artwork || importedTracks[0]?.artwork || DEFAULT_ARTWORKS[0],
          itemCount: importedTracks.length,
          privacyStatus: 'imported',
        };
        setYtAccountPlaylists((prev) => {
          const next = [importedPl, ...prev.filter((p) => p.id !== playlistId)];
          const cacheKey = user ? `ytm_win11_yt_cache_${user.uid}` : 'ytm_win11_yt_public_cache';
          try {
            localStorage.setItem(
              cacheKey,
              JSON.stringify({
                channel: ytChannel,
                playlists: next,
                liked: ytLikedTracks.slice(0, 35),
              })
            );
          } catch {
            // ignore
          }
          return next;
        });
        setYtPlaylistUrlInput('');
        showToast(`Imported "${importedPl.title}" (${importedTracks.length} tracks)`);
      } catch {
        showToast('Could not import playlist — make sure the playlist is public or unlisted');
      } finally {
        setIsImportingYtPlaylist(false);
      }
    },
    [mergeTracks, showToast, user, ytChannel, ytLikedTracks]
  );

  const handleSignOut = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    try {
      await signOutAccount();
      if (uid) {
        localStorage.removeItem(`ytm_win11_yt_cache_${uid}`);
      }
      localStorage.removeItem('ytm_win11_yt_public_cache');
      localStorage.removeItem(STORAGE_KEYS.lastUid);
      localStorage.removeItem(STORAGE_KEYS.homeCache);
      setHasYouTubeToken(false);
      setYtDataApiConnected(false);
      setYtChannel(null);
      setYtAccountPlaylists([]);
      setYtLikedTracks([]);
      setYtSyncError(null);
      setYtSyncErrorReason(null);
      showToast('Signed out');
    } catch {
      showToast('Could not sign out');
    }
  }, [showToast]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => {
      setToastMessage(null);
      setToastAction(null);
    }, toastAction ? 4500 : 2800);
    return () => clearTimeout(t);
  }, [toastMessage, toastAction]);

  // Audio Playback State (restored synchronously across app restarts)
  const initialResumeTimeRef = useRef<number>(startupCache.playback?.currentTime ?? 0);
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(
    () => startupCache.playback?.currentTrackId ?? null
  );
  const [queueIds, setQueueIds] = useState<string[]>(
    () => startupCache.playback?.queueIds ?? []
  );
  const [contextQueueIds, setContextQueueIds] = useState<string[]>(
    () => startupCache.playback?.contextQueueIds ?? []
  );
  const [contextLabel, setContextLabel] = useState<string | null>(
    () => startupCache.playback?.contextLabel ?? null
  );
  const [autoplayIds, setAutoplayIds] = useState<string[]>(
    () => startupCache.playback?.autoplayIds ?? []
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(
    () => startupCache.playback?.currentTime ?? 0
  );
  const [trackDuration, setTrackDuration] = useState<number>(
    () => startupCache.playback?.trackDuration ?? 210
  );
  const [seekTarget, setSeekTarget] = useState<{ time: number; nonce: number } | null>(null);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');

  const [volume, setVolume] = useState<number>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.volume);
    return saved ? Number(saved) : 0.78;
  });
  const [muted, setMuted] = useState(false);

  // Equalizer State
  const [eqBands, setEqBands] = useState<EqBand[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.eq);
      if (saved) return JSON.parse(saved) as EqBand[];
    } catch {
      // ignore
    }
    return INITIAL_EQ_BANDS;
  });
  const [eqPreset, setEqPreset] = useState<EqPresetName | 'Custom'>('Flat');
  const [crossfadeSeconds, setCrossfadeSeconds] = useState<number>(() => {
    const saved = Number(localStorage.getItem(STORAGE_KEYS.crossfade));
    return [0, 3, 5, 8, 10].includes(saved) ? saved : 0;
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.crossfade, String(crossfadeSeconds));
  }, [crossfadeSeconds]);

  useEffect(() => {
    audioEngine.setVolume(volume, muted);
    localStorage.setItem(STORAGE_KEYS.volume, String(volume));
  }, [volume, muted]);

  useEffect(() => {
    audioEngine.setEqualizer(eqBands);
    localStorage.setItem(STORAGE_KEYS.eq, JSON.stringify(eqBands));
  }, [eqBands]);

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? null,
    [tracks, currentTrackId]
  );

  // Persist playback snapshot so closing & reopening restores exact track, timestamp, queue & autoplay
  const playbackSnapshotRef = useRef<CachedPlaybackState | null>(null);
  const lastPlaybackTimeSaveRef = useRef<number>(0);

  const writePlaybackSnapshot = useCallback((snapshot: CachedPlaybackState | null) => {
    if (!snapshot) return;
    try {
      localStorage.setItem(STORAGE_KEYS.playbackState, JSON.stringify(snapshot));
    } catch {
      // ignore quota
    }
  }, []);

  useEffect(() => {
    const trackMap = new Map(tracks.map((t) => [t.id, t]));
    const resolveNonLocal = (ids: string[], limit: number) =>
      ids
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t && t.source !== 'local'))
        .slice(0, limit);

    const safeCurrent = currentTrack && currentTrack.source !== 'local' ? currentTrack : null;
    const snapshot: CachedPlaybackState = {
      currentTrack: safeCurrent,
      currentTrackId: safeCurrent?.id ?? null,
      currentTime: safeCurrent ? currentTime : 0,
      trackDuration: safeCurrent ? trackDuration : 210,
      queueIds: queueIds.filter((id) => !id.startsWith('local-')),
      contextQueueIds: contextQueueIds.filter((id) => !id.startsWith('local-')),
      contextLabel,
      autoplayIds: autoplayIds.filter((id) => !id.startsWith('local-')),
      autoplayTracks: resolveNonLocal(autoplayIds, 25),
      queueTracks: resolveNonLocal(queueIds, 25),
      contextTracks: resolveNonLocal(contextQueueIds, 40),
      activeSimilarityFocus:
        activeSimilarityFocus && activeSimilarityFocus.source !== 'local'
          ? activeSimilarityFocus
          : null,
    };
    playbackSnapshotRef.current = snapshot;
    writePlaybackSnapshot(snapshot);
  }, [
    tracks,
    currentTrack,
    trackDuration,
    queueIds,
    contextQueueIds,
    contextLabel,
    autoplayIds,
    activeSimilarityFocus,
    isPlaying,
    writePlaybackSnapshot,
  ]);

  useEffect(() => {
    if (!playbackSnapshotRef.current) return;
    playbackSnapshotRef.current = {
      ...playbackSnapshotRef.current,
      currentTime,
      trackDuration,
    };
    const now = Date.now();
    if (now - lastPlaybackTimeSaveRef.current >= 2000) {
      lastPlaybackTimeSaveRef.current = now;
      writePlaybackSnapshot(playbackSnapshotRef.current);
    }
  }, [currentTime, trackDuration, writePlaybackSnapshot]);

  useEffect(() => {
    const flushPlayback = () => {
      if (playbackSnapshotRef.current) {
        writePlaybackSnapshot(playbackSnapshotRef.current);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushPlayback();
    };
    window.addEventListener('beforeunload', flushPlayback);
    window.addEventListener('pagehide', flushPlayback);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flushPlayback);
      window.removeEventListener('pagehide', flushPlayback);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [writePlaybackSnapshot]);

  // Discord Rich Presence ("Awan's Yt Music") sync & config
  const lastDiscordSyncRef = useRef<{
    trackId: string | null;
    isPlaying: boolean;
    sentAt: number;
    timeAtSend: number;
  }>({ trackId: null, isPlaying: false, sentAt: 0, timeAtSend: 0 });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const savedRaw = localStorage.getItem('ytm_win11_discord_rpc');
        if (savedRaw) {
          const saved = JSON.parse(savedRaw) as {
            enabled?: boolean;
            clientId?: string;
            smallImage?: string;
          };
          const res = await fetch('/api/discord-rpc/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              enabled: typeof saved.enabled === 'boolean' ? saved.enabled : true,
              clientId: typeof saved.clientId === 'string' ? saved.clientId : '',
              ...(typeof saved.smallImage === 'string' ? { smallImage: saved.smallImage } : {}),
            }),
          });
          if (res.ok && !cancelled) {
            setDiscordRpcStatus(await res.json());
            return;
          }
        }
        const statusRes = await fetch('/api/discord-rpc/status');
        if (statusRes.ok && !cancelled) {
          setDiscordRpcStatus(await statusRes.json());
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!discordRpcOpen) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch('/api/discord-rpc/status');
        if (res.ok && !cancelled) {
          setDiscordRpcStatus(await res.json());
        }
      } catch {
        // ignore
      }
    };
    void poll();
    const timer = window.setInterval(poll, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [discordRpcOpen]);

  useEffect(() => {
    const prev = lastDiscordSyncRef.current;
    const nextTrackId = currentTrack?.id ?? null;
    const trackChanged = prev.trackId !== nextTrackId;
    const playStateChanged = prev.isPlaying !== isPlaying;
    const elapsedSinceSend = (Date.now() - prev.sentAt) / 1000;
    const expectedTime = prev.isPlaying ? prev.timeAtSend + elapsedSinceSend : prev.timeAtSend;
    const seekJumped = Boolean(currentTrack) && Math.abs(currentTime - expectedTime) > 3.5;
    // Periodic sync every 12 seconds while playing to keep (02:31 / 03:00) counter accurate
    const periodicSync = isPlaying && Boolean(currentTrack) && elapsedSinceSend >= 12;

    if (!trackChanged && !playStateChanged && !seekJumped && !periodicSync) return;

    lastDiscordSyncRef.current = {
      trackId: nextTrackId,
      isPlaying,
      sentAt: Date.now(),
      timeAtSend: currentTime,
    };

    const payload = currentTrack
      ? {
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album,
          artwork: currentTrack.artwork,
          duration: trackDuration || currentTrack.duration,
          currentTime,
          isPlaying,
          youtubeId: currentTrack.youtubeId,
        }
      : null;

    void fetch('/api/discord-rpc/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ track: payload }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setDiscordRpcStatus(data);
      })
      .catch(() => {});
  }, [currentTrack, isPlaying, currentTime, trackDuration]);

  // Live Streamlabs / OBS Browser Source state sync
  const lastStreamSyncRef = useRef<{
    trackId: string | null;
    title: string;
    artwork: string;
    isPlaying: boolean;
    accentColor: string;
    theme: 'dark' | 'light';
    lyricsCount: number;
    sentAt: number;
    timeAtSend: number;
    duration: number;
  }>({
    trackId: null,
    title: '',
    artwork: '',
    isPlaying: false,
    accentColor: '#e11d48',
    theme: 'dark' as 'dark' | 'light',
    lyricsCount: 0,
    sentAt: 0,
    timeAtSend: 0,
    duration: 0,
  });

  useEffect(() => {
    const prev = lastStreamSyncRef.current;
    const nextTrackId = currentTrack?.id ?? null;
    const nextTitle = currentTrack?.title ?? '';
    const nextArtwork = currentTrack?.artwork ?? '';
    const nextLyrics = currentTrack?.lyrics ?? [];
    const nextDuration = trackDuration || currentTrack?.duration || 0;
    const trackChanged =
      prev.trackId !== nextTrackId ||
      prev.title !== nextTitle ||
      prev.artwork !== nextArtwork ||
      prev.lyricsCount !== nextLyrics.length ||
      Math.abs(prev.duration - nextDuration) > 1;
    const playStateChanged = prev.isPlaying !== isPlaying;
    const accentChanged = prev.accentColor !== accentColor;
    const themeChanged = prev.theme !== theme;
    const elapsedSinceSend = (Date.now() - prev.sentAt) / 1000;
    const expectedTime = prev.isPlaying ? prev.timeAtSend + elapsedSinceSend : prev.timeAtSend;
    const seekJumped = Boolean(currentTrack) && Math.abs(currentTime - expectedTime) > 1.5;
    const periodicSync = isPlaying && Boolean(currentTrack) && elapsedSinceSend >= 4;

    if (
      !trackChanged &&
      !playStateChanged &&
      !accentChanged &&
      !themeChanged &&
      !seekJumped &&
      !periodicSync
    ) {
      return;
    }

    lastStreamSyncRef.current = {
      trackId: nextTrackId,
      title: nextTitle,
      artwork: nextArtwork,
      isPlaying,
      accentColor,
      theme,
      lyricsCount: nextLyrics.length,
      sentAt: Date.now(),
      timeAtSend: currentTime,
      duration: nextDuration,
    };

    void fetch('/api/stream-overlay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackId: nextTrackId,
        title: nextTitle,
        artist: currentTrack?.artist ?? '',
        album: currentTrack?.album ?? '',
        artwork: nextArtwork,
        isPlaying,
        currentTime,
        duration: nextDuration,
        accentColor,
        theme,
        lyrics: nextLyrics,
      }),
    }).catch(() => {});
  }, [currentTrack, isPlaying, currentTime, trackDuration, accentColor, theme]);

  const handleSaveDiscordConfig = useCallback(
    async (enabled: boolean, clientId: string, smallImage: string) => {
      try {
        localStorage.setItem(
          'ytm_win11_discord_rpc',
          JSON.stringify({ enabled, clientId, smallImage })
        );
      } catch {
        // ignore
      }
      try {
        const res = await fetch('/api/discord-rpc/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled, clientId, smallImage }),
        });
        if (res.ok) {
          const updated = (await res.json()) as DiscordRpcStatusInfo;
          setDiscordRpcStatus(updated);
          if (!enabled) {
            showToast('Discord Rich Presence disabled');
          } else if (updated.status === 'connected') {
            showToast(`Discord RPC connected ("Amerta's")`);
          } else if (updated.status === 'waiting_for_discord') {
            showToast('Config saved — menunggu Discord Desktop aktif');
          } else {
            showToast('Discord Application ID saved');
          }
        }
      } catch {
        showToast('Failed to update Discord RPC config');
      }
    },
    [showToast]
  );

  const handleClearDiscordActivity = useCallback(async () => {
    try {
      const res = await fetch('/api/discord-rpc/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track: null }),
      });
      if (res.ok) {
        setDiscordRpcStatus(await res.json());
        showToast('Discord status cleared');
      }
    } catch {
      // ignore
    }
  }, [showToast]);

  const parseGitHubSource = useCallback((rawUrl: string) => {
    const trimmed = rawUrl.trim();
    const shortMatch = trimmed.match(
      /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:#([A-Za-z0-9_./-]+))?$/
    );
    if (shortMatch) {
      return { owner: shortMatch[1], repo: shortMatch[2], branch: shortMatch[3] };
    }
    try {
      const u = new URL(trimmed);
      if (!/^(www\.)?github\.com$/i.test(u.hostname)) return null;
      const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
      if (parts.length < 2) return null;
      const owner = parts[0];
      const repo = parts[1].replace(/\.git$/i, '');
      let branch: string | undefined;
      if (parts[2] === 'tree' && parts[3]) {
        branch = parts.slice(3).join('/');
      }
      return { owner, repo, branch };
    } catch {
      return null;
    }
  }, []);

  const readFallbackBuildInfo = useCallback(() => {
    const version = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
    const buildHash = typeof __APP_BUILD_HASH__ !== 'undefined' ? __APP_BUILD_HASH__ : 'dev';
    const fileCount = typeof __APP_FILE_COUNT__ !== 'undefined' ? __APP_FILE_COUNT__ : 0;
    return {
      version,
      buildHash,
      dependenciesHash: '',
      fileCount,
      generatedAt: Date.now(),
    };
  }, []);

  const safeParseJsonResponse = useCallback(async <T,>(res: Response): Promise<T | null> => {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith('<')) return null;
    if (!ct.includes('application/json') && !trimmed.startsWith('{') && !trimmed.startsWith('[')) {
      return null;
    }
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return null;
    }
  }, []);

  const clientGithubTokenRef = useRef<string>('');
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('ytm_win11_gh_token') || '';
      if (saved) clientGithubTokenRef.current = saved;
    } catch {
      // ignore
    }
  }, []);

  const checkForUpdates = useCallback(
    async (overrideSourceUrl?: string, explicitConfig?: UpdaterConfigResponse | null) => {
      const activeConfig = explicitConfig ?? updaterConfig;
      let savedLocalSource = '';
      try {
        const raw = localStorage.getItem('ytm_win11_updater_config');
        if (raw) savedLocalSource = String(JSON.parse(raw)?.sourceUrl || '');
      } catch {
        // ignore
      }
      const targetSource = (
        overrideSourceUrl ??
        activeConfig?.sourceUrl ??
        savedLocalSource ??
        ''
      ).trim();
      const fallbackLocal = activeConfig?.local ?? readFallbackBuildInfo();

      setUpdateCheckResult((prev) => ({ ...prev, status: 'checking', error: undefined }));
      try {
        const query = targetSource ? `?sourceUrl=${encodeURIComponent(targetSource)}` : '';
        const res = await fetch(`/api/app-update/check${query}`);
        const data = res.ok ? await safeParseJsonResponse<UpdateCheckResult>(res) : null;

        if (data) {
          if (
            data.status === 'auth-required' &&
            targetSource &&
            window.ytmDesktop?.isElectron &&
            typeof window.ytmDesktop.checkRemoteUpdate === 'function'
          ) {
            const elecRes = await window.ytmDesktop.checkRemoteUpdate(targetSource);
            if (elecRes.status === 'ok' && elecRes.manifest) {
              const localHash = data.local?.buildHash || fallbackLocal.buildHash;
              const updateAvailable = Boolean(
                elecRes.manifest.buildHash &&
                  localHash &&
                  elecRes.manifest.buildHash !== localHash
              );
              const result: UpdateCheckResult = {
                status: updateAvailable ? 'update-available' : 'up-to-date',
                sourceType: 'server',
                local: data.local ?? fallbackLocal,
                installedHash: data.installedHash ?? localHash,
                remote: elecRes.manifest,
              };
              setUpdateCheckResult(result);
              return result;
            }
            if (elecRes.status === 'error') {
              const errRes: UpdateCheckResult = { status: 'error', error: elecRes.error };
              setUpdateCheckResult(errRes);
              return errRes;
            }
          }

          setUpdateCheckResult(data);
          return data;
        }

        // Fallback when backend /api/app-update/check returned HTML (static preview or stale port-3000 process)
        const gh = targetSource ? parseGitHubSource(targetSource) : null;
        if (gh) {
          const ghHeaders: Record<string, string> = {
            Accept: 'application/vnd.github+json',
          };
          const localToken = clientGithubTokenRef.current;
          if (localToken) {
            ghHeaders.Authorization = `Bearer ${localToken}`;
          }

          let branch = gh.branch || 'HEAD';
          let ghRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/commits/${encodeURIComponent(branch)}`,
            { headers: ghHeaders }
          );

          if ((ghRes.status === 404 || ghRes.status === 422) && !gh.branch) {
            const repoRes = await fetch(
              `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}`,
              { headers: ghHeaders }
            );
            if (repoRes.ok) {
              const repoJson = (await repoRes.json()) as { default_branch?: string };
              if (repoJson.default_branch) {
                branch = repoJson.default_branch;
                ghRes = await fetch(
                  `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/commits/${encodeURIComponent(branch)}`,
                  { headers: ghHeaders }
                );
              }
              if (ghRes.status === 404 || ghRes.status === 409) {
                const emptyRes: UpdateCheckResult = {
                  status: 'error',
                  error: `Repository "${gh.owner}/${gh.repo}" has no commits on "${branch}" yet — push your files to GitHub first.`,
                };
                setUpdateCheckResult(emptyRes);
                return emptyRes;
              }
            }
          }

          if (!ghRes.ok) {
            const errRes: UpdateCheckResult = {
              status: 'error',
              error: localToken
                ? `GitHub returned HTTP ${ghRes.status}. Verify your token has "Contents: Read-only" access to "${gh.owner}/${gh.repo}" (Fine-grained tokens must select this repo under Repository access).`
                : `GitHub returned HTTP ${ghRes.status}. If "${gh.owner}/${gh.repo}" is private, paste a Personal Access Token (Contents: Read-only) below and click Save.`,
            };
            setUpdateCheckResult(errRes);
            return errRes;
          }
          const commitJson = (await ghRes.json()) as {
            sha?: string;
            commit?: { message?: string; author?: { date?: string } };
          };
          const remoteHash = (commitJson.sha || '').slice(0, 12);
          if (!remoteHash) {
            const errRes: UpdateCheckResult = {
              status: 'error',
              error: 'GitHub commit response missing SHA.',
            };
            setUpdateCheckResult(errRes);
            return errRes;
          }
          const localHash = activeConfig?.installedHash || fallbackLocal.buildHash;
          const result: UpdateCheckResult = {
            status: remoteHash !== localHash ? 'update-available' : 'up-to-date',
            sourceType: 'github',
            local: fallbackLocal,
            installedHash: localHash,
            remote: {
              version: commitJson.commit?.message?.split('\n')[0] || 'Latest Commit',
              buildHash: remoteHash,
              generatedAt: commitJson.commit?.author?.date
                ? Date.parse(commitJson.commit.author.date)
                : Date.now(),
            },
          };
          setUpdateCheckResult(result);
          return result;
        }

        if (
          targetSource &&
          window.ytmDesktop?.isElectron &&
          typeof window.ytmDesktop.checkRemoteUpdate === 'function'
        ) {
          const elecRes = await window.ytmDesktop.checkRemoteUpdate(targetSource);
          if (elecRes.status === 'ok' && elecRes.manifest) {
            const result: UpdateCheckResult = {
              status:
                elecRes.manifest.buildHash !== fallbackLocal.buildHash
                  ? 'update-available'
                  : 'up-to-date',
              sourceType: 'server',
              local: fallbackLocal,
              installedHash: fallbackLocal.buildHash,
              remote: elecRes.manifest,
            };
            setUpdateCheckResult(result);
            return result;
          }
        }

        if (!targetSource) {
          const errRes: UpdateCheckResult = {
            status: 'error',
            error: 'Enter a GitHub repo (owner/repo or URL) or hosted app URL and click Save.',
          };
          setUpdateCheckResult(errRes);
          return errRes;
        }

        const errRes: UpdateCheckResult = {
          status: 'error',
          error:
            'Local updater backend is not reachable on this server instance. Try a GitHub repo URL above, or restart your local desktop server.',
        };
        setUpdateCheckResult(errRes);
        return errRes;
      } catch (err) {
        const errRes: UpdateCheckResult = {
          status: 'error',
          error: err instanceof Error ? err.message : 'Update check failed',
        };
        setUpdateCheckResult(errRes);
        return errRes;
      }
    },
    [updaterConfig, parseGitHubSource, readFallbackBuildInfo, safeParseJsonResponse]
  );

  const handleInstallUpdate = useCallback(async () => {
    const sourceUrl = updaterConfig?.sourceUrl || '';
    const remoteHash = updateCheckResult.remote?.buildHash;
    setIsInstallingUpdate(true);
    try {
      const res = await fetch('/api/app-update/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceUrl }),
      });
      if (res.status === 401 && window.ytmDesktop?.downloadAndApplyUpdate && sourceUrl) {
        const elecApply = await window.ytmDesktop.downloadAndApplyUpdate({
          sourceUrl,
          remoteHash,
        });
        if (elecApply.ok) {
          setUpdateInstallSuccess({
            filesWritten: elecApply.filesWritten ?? 0,
            depsChanged: Boolean(elecApply.depsChanged),
          });
          showToast('Update installed — click Restart Now to relaunch');
          return;
        }
        if (elecApply.authRequired) {
          setUpdateCheckResult((prev) => ({ ...prev, status: 'auth-required', authUrl: sourceUrl }));
          return;
        }
        showToast(elecApply.error || 'Failed to install update');
        return;
      }

      const data = await safeParseJsonResponse<{
        ok?: boolean;
        filesWritten?: number;
        depsChanged?: boolean;
        error?: string;
      }>(res);
      if (res.ok && data?.ok) {
        setUpdateInstallSuccess({
          filesWritten: data.filesWritten ?? 0,
          depsChanged: Boolean(data.depsChanged),
        });
        showToast('Update installed — restart to apply');
      } else {
        showToast(
          data?.error ||
            'Your background port-3000 server needs a full restart before it can patch files. Close any running Node/YT Music process and reopen the app.'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setIsInstallingUpdate(false);
    }
  }, [updaterConfig, updateCheckResult.remote, showToast, safeParseJsonResponse]);

  const handleSaveUpdaterConfig = useCallback(
    async (next: {
      sourceUrl: string;
      autoCheck: boolean;
      autoInstall: boolean;
      githubToken?: string;
      clearToken?: boolean;
    }) => {
      const cleanSource = next.sourceUrl.trim().replace(/\/+$/, '');
      if (next.clearToken) {
        clientGithubTokenRef.current = '';
        try {
          sessionStorage.removeItem('ytm_win11_gh_token');
        } catch {
          // ignore
        }
      } else if (next.githubToken?.trim()) {
        clientGithubTokenRef.current = next.githubToken.trim();
        try {
          sessionStorage.setItem('ytm_win11_gh_token', next.githubToken.trim());
        } catch {
          // ignore
        }
      }

      try {
        localStorage.setItem(
          'ytm_win11_updater_config',
          JSON.stringify({
            sourceUrl: cleanSource,
            autoCheck: next.autoCheck,
            autoInstall: next.autoInstall,
          })
        );
      } catch {
        // ignore
      }

      const localInfo = updaterConfig?.local ?? readFallbackBuildInfo();
      setUpdaterConfig((prev) => ({
        sourceUrl: cleanSource,
        hasGithubToken: next.clearToken
          ? false
          : Boolean(next.githubToken || clientGithubTokenRef.current || prev?.hasGithubToken),
        autoCheck: next.autoCheck,
        autoInstall: next.autoInstall,
        installedHash: prev?.installedHash || localInfo.buildHash,
        lastCheckedAt: prev?.lastCheckedAt ?? null,
        local: localInfo,
        isLocalhost: prev?.isLocalhost ?? false,
        isHostedPreview: prev?.isHostedPreview ?? true,
      }));

      try {
        const res = await fetch('/api/app-update/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...next, sourceUrl: cleanSource }),
        });
        const postJson = res.ok ? await safeParseJsonResponse<{ ok?: boolean }>(res) : null;
        if (postJson?.ok) {
          const cfgRes = await fetch('/api/app-update/config');
          const cfgJson = cfgRes.ok
            ? await safeParseJsonResponse<UpdaterConfigResponse>(cfgRes)
            : null;
          if (cfgJson) {
            setUpdaterConfig(cfgJson);
          }
          showToast('Updater settings saved');
          return;
        }
      } catch {
        // fallback below
      }

      showToast('Update source saved');
    },
    [updaterConfig, readFallbackBuildInfo, safeParseJsonResponse, showToast]
  );

  const handleAuthUpdateSource = useCallback(async () => {
    const sourceUrl = updateCheckResult.authUrl || updaterConfig?.sourceUrl || '';
    if (!sourceUrl || !window.ytmDesktop?.openUpdateAuth) return;
    await window.ytmDesktop.openUpdateAuth(sourceUrl);
    await checkForUpdates(sourceUrl);
  }, [updateCheckResult.authUrl, updaterConfig, checkForUpdates]);

  const handleApplyLocalZip = useCallback(
    async (file: File) => {
      setIsInstallingUpdate(true);
      try {
        const buf = await file.arrayBuffer();
        const res = await fetch('/api/app-update/apply-zip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/zip' },
          body: buf,
        });
        const data = await safeParseJsonResponse<{
          ok?: boolean;
          filesWritten?: number;
          depsChanged?: boolean;
          error?: string;
        }>(res);
        if (res.ok && data?.ok) {
          setUpdateInstallSuccess({
            filesWritten: data.filesWritten ?? 0,
            depsChanged: Boolean(data.depsChanged),
          });
          showToast(`Patched ${data.filesWritten ?? 0} files — restart to apply`);
        } else {
          showToast(
            data?.error ||
              'Failed to apply .zip update — close any older Node/YT Music process on port 3000 and relaunch.'
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to apply .zip update');
      } finally {
        setIsInstallingUpdate(false);
      }
    },
    [showToast, safeParseJsonResponse]
  );

  const handleRestartAfterUpdate = useCallback(async () => {
    if (typeof window.ytmDesktop?.relaunchApp === 'function') {
      window.ytmDesktop.relaunchApp();
      setTimeout(() => {
        try {
          window.close();
        } catch {
          // ignore
        }
      }, 2000);
      return;
    }
    if (window.ytmDesktop?.isElectron) {
      showToast('Update applied — closing window. Reopen YT Music to launch the new version.');
      setTimeout(() => {
        try {
          window.close();
        } catch {
          // ignore
        }
      }, 400);
      return;
    }
    try {
      await fetch('/api/app-update/restart', { method: 'POST' });
    } catch {
      // expected as process exits
    }
    // Poll /api/health until the restarted server is back up before reloading (prevents blank page)
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const check = await fetch('/api/health', { cache: 'no-store' });
        if (check.ok) {
          window.location.reload();
          return;
        }
      } catch {
        // still restarting
      }
    }
    window.location.reload();
  }, [showToast]);

  const startupUpdateCheckedRef = useRef(false);
  useEffect(() => {
    if (startupUpdateCheckedRef.current) return;
    startupUpdateCheckedRef.current = true;

    const loadClientFallbackConfig = (): UpdaterConfigResponse => {
      const localInfo = readFallbackBuildInfo();
      let stored: { sourceUrl?: string; autoCheck?: boolean; autoInstall?: boolean } = {};
      try {
        const raw = localStorage.getItem('ytm_win11_updater_config');
        if (raw) stored = JSON.parse(raw);
      } catch {
        // ignore
      }
      const isLocal =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' ||
          window.location.hostname === '127.0.0.1');
      return {
        sourceUrl: stored.sourceUrl || 'https://github.com/Awaaninajaawang/YT-music',
        hasGithubToken: Boolean(clientGithubTokenRef.current),
        autoCheck: stored.autoCheck ?? true,
        autoInstall: stored.autoInstall ?? false,
        installedHash: localInfo.buildHash,
        lastCheckedAt: null,
        local: localInfo,
        isLocalhost: isLocal,
        isHostedPreview:
          typeof window !== 'undefined' &&
          window.location.hostname !== 'localhost' &&
          window.location.hostname !== '127.0.0.1',
        backendNeedsRestart: isLocal,
      };
    };

    fetch('/api/app-update/config')
      .then(async (r) => (r.ok ? await safeParseJsonResponse<UpdaterConfigResponse>(r) : null))
      .then(async (cfg) => {
        const effectiveCfg = cfg ?? loadClientFallbackConfig();
        setUpdaterConfig(effectiveCfg);
        if (cfg && cfg.isLocalhost && !cfg.isHostedPreview && cfg.autoCheck) {
          const check = await checkForUpdates(cfg.sourceUrl, cfg);
          if (check?.status === 'update-available') {
            if (cfg.autoInstall) {
              setIsInstallingUpdate(true);
              try {
                let installed: { ok?: boolean; filesWritten?: number; depsChanged?: boolean } | null = null;
                const res = await fetch('/api/app-update/install', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ sourceUrl: cfg.sourceUrl }),
                });
                if (res.ok) {
                  installed = await safeParseJsonResponse<{
                    ok?: boolean;
                    filesWritten?: number;
                    depsChanged?: boolean;
                  }>(res);
                } else if (
                  res.status === 401 &&
                  window.ytmDesktop?.downloadAndApplyUpdate &&
                  cfg.sourceUrl
                ) {
                  installed = await window.ytmDesktop.downloadAndApplyUpdate({
                    sourceUrl: cfg.sourceUrl,
                    remoteHash: check.remote?.buildHash,
                  });
                }
                if (installed?.ok) {
                  setUpdateInstallSuccess({
                    filesWritten: installed.filesWritten ?? 0,
                    depsChanged: Boolean(installed.depsChanged),
                  });
                  showToast('Update installed! Restart app to apply.', {
                    label: 'Restart',
                    onClick: () => void handleRestartAfterUpdate(),
                  });
                } else {
                  showToast('Desktop update available!', {
                    label: 'Update',
                    onClick: () => setUpdaterOpen(true),
                  });
                }
              } finally {
                setIsInstallingUpdate(false);
              }
            } else {
              showToast('Desktop update available!', {
                label: 'Update',
                onClick: () => setUpdaterOpen(true),
              });
            }
          }
        }
      })
      .catch(() => {
        setUpdaterConfig(loadClientFallbackConfig());
      });
  }, [checkForUpdates, handleRestartAfterUpdate, readFallbackBuildInfo, safeParseJsonResponse, showToast]);

  const queueTracks = useMemo(
    () =>
      queueIds
        .filter((id) => id !== currentTrackId)
        .map((id) => tracks.find((t) => t.id === id))
        .filter((t): t is Track => Boolean(t)),
    [queueIds, currentTrackId, tracks]
  );

  const contextQueueTracks = useMemo(
    () =>
      contextQueueIds
        .map((id) => tracks.find((t) => t.id === id))
        .filter((t): t is Track => Boolean(t)),
    [contextQueueIds, tracks]
  );

  const nextFromContextTracks = useMemo(() => {
    if (contextQueueTracks.length === 0) return [];
    const idx = contextQueueTracks.findIndex((t) => t.id === currentTrackId);
    if (idx >= 0) {
      return contextQueueTracks.slice(idx + 1);
    }
    return contextQueueTracks.filter((t) => t.id !== currentTrackId);
  }, [contextQueueTracks, currentTrackId]);

  const autoplayTracksRef = useRef<Track[]>([]);

  // Fetch Live YT Music Home Feed on mount (only fills empty state so restored track & personalized home never blink)
  useEffect(() => {
    let cancelled = false;
    if (ytmHomeQuickPicks.length === 0) {
      setIsLoadingHome(true);
    }
    fetch('/api/ytm/home')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Home fetch failed'))))
      .then((data) => {
        if (cancelled) return;
        const quick: Track[] = Array.isArray(data.quickPicks) ? data.quickPicks.map(normalizeApiTrack) : [];
        if (quick.length > 0) {
          mergeTracks(quick);
          setYtmHomeQuickPicks((prev) => (prev.length > 0 ? prev : quick));
          setCurrentTrackId((prev) => prev ?? quick[0].id);
          setTrackDuration((prev) => (prev && prev > 0 ? prev : quick[0].duration));
          setAutoplayIds((prev) => (prev.length > 0 ? prev : quick.slice(1, 9).map((t) => t.id)));
        } else {
          setCurrentTrackId((prev) => prev ?? INITIAL_TRACKS[0].id);
          setAutoplayIds((prev) =>
            prev.length > 0 ? prev : INITIAL_TRACKS.slice(1, 7).map((t) => t.id)
          );
        }
        if (Array.isArray(data.sections) && data.sections.length > 0) {
          setYtmHomeSections((prev) => (prev.length > 0 ? prev : data.sections));
        }
      })
      .catch(() => {
        if (cancelled) return;
        setCurrentTrackId((prev) => prev ?? INITIAL_TRACKS[0].id);
        setAutoplayIds((prev) =>
          prev.length > 0 ? prev : INITIAL_TRACKS.slice(1, 7).map((t) => t.id)
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoadingHome(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mergeTracks]);

  // Mood Filter -> Fetch matching YT Music songs when selecting a specific mood
  useEffect(() => {
    if (moodFilter === 'All') {
      setYtmMoodQuickPicks([]);
      return;
    }
    const moodQueries: Record<Exclude<MoodCategory, 'All'>, string> = {
      Focus: 'deep focus ambient instrumental beats',
      'Late Night': 'late night lofi chill r&b',
      Energize: 'upbeat pop electronic dance hits',
      Chill: 'chill indie acoustic acoustic vibes',
      Workout: 'workout phonk gym electronic motivation',
    };
    let cancelled = false;
    fetch(`/api/ytm/search?q=${encodeURIComponent(moodQueries[moodFilter])}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.songs)) return;
        const moodSongs = data.songs.map((s: any) => ({
          ...normalizeApiTrack(s),
          mood: moodFilter,
        }));
        if (moodSongs.length > 0) {
          mergeTracks(moodSongs);
          setYtmMoodQuickPicks(moodSongs);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [moodFilter, mergeTracks]);

  // Taste-adaptive recommendations based on listening history, liked tracks, synced playlists, and user feedback
  const tasteSummary = useMemo(() => {
    const notInterestedIdSet = new Set<string>();
    const dislikedVideoIds: string[] = [];
    const dislikedArtistWeights = new Map<string, { label: string; count: number }>();
    const dislikedMoodCounts = new Map<string, number>();
    const likedMoreVideoIds: string[] = [];
    const likedMoreArtists: Array<{ label: string; updatedAt: number }> = [];

    const entries = Object.values(tasteFeedback).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const entry of entries) {
      if (entry.feedback === 'not_interested') {
        notInterestedIdSet.add(entry.trackId);
        if (entry.youtubeId) {
          notInterestedIdSet.add(entry.youtubeId);
          notInterestedIdSet.add(`yt-${entry.youtubeId}`);
          dislikedVideoIds.push(entry.youtubeId);
        }
        const artistLower = entry.artist?.trim().toLowerCase();
        if (artistLower && artistLower !== 'youtube music' && artistLower !== 'unknown artist') {
          const prev = dislikedArtistWeights.get(artistLower);
          dislikedArtistWeights.set(artistLower, {
            label: prev?.label || entry.artist.trim(),
            count: (prev?.count || 0) + 1,
          });
        }
        if (entry.mood) {
          dislikedMoodCounts.set(entry.mood, (dislikedMoodCounts.get(entry.mood) || 0) + 1);
        }
      } else if (entry.feedback === 'more_like_this') {
        if (entry.youtubeId && !likedMoreVideoIds.includes(entry.youtubeId)) {
          likedMoreVideoIds.push(entry.youtubeId);
        }
        const artistTrim = entry.artist?.trim();
        if (artistTrim) {
          likedMoreArtists.push({ label: artistTrim, updatedAt: entry.updatedAt });
        }
      }
    }

    return {
      notInterestedIdSet,
      dislikedVideoIds,
      dislikedArtists: Array.from(dislikedArtistWeights.values()).map((a) => a.label),
      dislikedArtistLowerSet: new Set(dislikedArtistWeights.keys()),
      dislikedMoodCounts,
      likedMoreVideoIds,
      likedMoreArtists: Array.from(new Set(likedMoreArtists.map((a) => a.label))),
    };
  }, [tasteFeedback]);

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const currentTrackIdRef = useRef(currentTrackId);
  currentTrackIdRef.current = currentTrackId;
  const recentIdsRef = useRef(recentIds);
  recentIdsRef.current = recentIds;
  const likedIdsRef = useRef(likedIds);
  likedIdsRef.current = likedIds;
  const activeRemotePlaylistRef = useRef(activeRemotePlaylist);
  activeRemotePlaylistRef.current = activeRemotePlaylist;
  const ytmHomeQuickPicksRef = useRef(ytmHomeQuickPicks);
  ytmHomeQuickPicksRef.current = ytmHomeQuickPicks;
  const ytmHomeSectionsRef = useRef(ytmHomeSections);
  ytmHomeSectionsRef.current = ytmHomeSections;
  const ytmRecommendedPlaylistsRef = useRef(ytmRecommendedPlaylists);
  ytmRecommendedPlaylistsRef.current = ytmRecommendedPlaylists;
  const recommendationBasisRef = useRef(recommendationBasis);
  recommendationBasisRef.current = recommendationBasis;

  const buildTasteProfile = useCallback(() => {
    const ignoredArtists = new Set([
      'youtube music',
      'youtube artist',
      'yt music',
      'yt music artist',
      'local windows file',
      'unknown artist',
      'various artists',
    ]);
    const ignoredPlaylistTitles = new Set([
      'untitled playlist',
      'youtube liked music',
      'liked music',
      'favorites',
    ]);

    const currentTracks = tracksRef.current;
    const currentId = currentTrackIdRef.current;
    const currentRecentIds = recentIdsRef.current;
    const currentLikedIds = likedIdsRef.current;
    const currentRemotePl = activeRemotePlaylistRef.current;

    const artistWeights = new Map<string, { label: string; score: number }>();
    const seedVideoIds: string[] = [];
    const seenVids = new Set<string>();

    const addTrackSignal = (track: Track | null | undefined, weight: number, allowVideoSeed: boolean) => {
      if (!track || track.source !== 'youtube') return;
      if (
        tasteSummary.notInterestedIdSet.has(track.id) ||
        (track.youtubeId && tasteSummary.notInterestedIdSet.has(track.youtubeId))
      ) {
        return;
      }
      if (allowVideoSeed && track.youtubeId && !seenVids.has(track.youtubeId)) {
        seenVids.add(track.youtubeId);
        seedVideoIds.push(track.youtubeId);
      }
      const rawArtist = track.artist?.trim();
      if (rawArtist && !ignoredArtists.has(rawArtist.toLowerCase())) {
        const key = rawArtist.toLowerCase();
        if (tasteSummary.dislikedArtistLowerSet.has(key)) return;
        const prev = artistWeights.get(key);
        artistWeights.set(key, {
          label: prev?.label || rawArtist,
          score: (prev?.score || 0) + weight,
        });
      }
    };

    if (activeSimilarityFocus) {
      addTrackSignal(activeSimilarityFocus, 10, true);
    }

    for (const entry of Object.values(tasteFeedback)) {
      if (entry.feedback !== 'more_like_this') continue;
      if (entry.youtubeId && !seenVids.has(entry.youtubeId)) {
        seenVids.add(entry.youtubeId);
        seedVideoIds.push(entry.youtubeId);
      }
      const rawArtist = entry.artist?.trim();
      if (
        rawArtist &&
        !ignoredArtists.has(rawArtist.toLowerCase()) &&
        !tasteSummary.dislikedArtistLowerSet.has(rawArtist.toLowerCase())
      ) {
        const key = rawArtist.toLowerCase();
        const prev = artistWeights.get(key);
        artistWeights.set(key, {
          label: prev?.label || rawArtist,
          score: (prev?.score || 0) + 8,
        });
      }
    }

    const currentTrackObj = currentTracks.find((t) => t.id === currentId) ?? null;
    addTrackSignal(currentTrackObj, 5, true);

    for (const id of currentRecentIds.slice(0, 10)) {
      addTrackSignal(currentTracks.find((t) => t.id === id), 3, true);
    }
    for (const id of currentLikedIds.slice(0, 12)) {
      addTrackSignal(currentTracks.find((t) => t.id === id), 2.5, true);
    }
    for (const tr of ytLikedTracks.slice(0, 12)) {
      addTrackSignal(tr, 2, true);
    }
    if (currentRemotePl && ytAccountPlaylists.some((p) => p.id === currentRemotePl.id)) {
      for (const tr of currentRemotePl.tracks.slice(0, 10)) {
        addTrackSignal(tr, 1.5, seedVideoIds.length < 3);
      }
    }

    const seedArtists = Array.from(artistWeights.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map((a) => a.label);

    const seedPlaylistTitles: string[] = [];
    const seenPlTitles = new Set<string>();
    for (const pl of [...ytAccountPlaylists, ...playlists.map((p) => ({ title: p.name }))]) {
      const t = pl.title?.trim();
      const lower = t?.toLowerCase();
      if (!t || !lower || ignoredPlaylistTitles.has(lower) || seenPlTitles.has(lower)) continue;
      seenPlTitles.add(lower);
      seedPlaylistTitles.push(t);
      if (seedPlaylistTitles.length >= 3) break;
    }

    const excludeVideoIds = Array.from(
      new Set(
        [
          currentTrackObj?.youtubeId,
          ...currentRecentIds.slice(0, 10).map((id) => currentTracks.find((t) => t.id === id)?.youtubeId),
          ...tasteSummary.dislikedVideoIds,
        ].filter((v): v is string => Boolean(v))
      )
    );

    const excludePlaylistIds = ytAccountPlaylists.map((p) => p.id);

    return {
      seedVideoIds: seedVideoIds.slice(0, 4),
      seedArtists,
      seedPlaylistTitles,
      excludeVideoIds,
      excludePlaylistIds,
      dislikedVideoIds: tasteSummary.dislikedVideoIds,
      dislikedArtists: tasteSummary.dislikedArtists,
      likedMoreVideoIds: tasteSummary.likedMoreVideoIds,
      likedMoreArtists: tasteSummary.likedMoreArtists,
      focusTrack: activeSimilarityFocus
        ? {
            youtubeId: activeSimilarityFocus.youtubeId,
            title: activeSimilarityFocus.title,
            artist: activeSimilarityFocus.artist,
            genre: activeSimilarityFocus.genre,
          }
        : undefined,
    };
  }, [
    ytLikedTracks,
    ytAccountPlaylists,
    playlists,
    tasteFeedback,
    tasteSummary,
    activeSimilarityFocus,
  ]);

  // Only deliberate taste/library/focus changes auto-refresh Home — NEVER track playback or recent history
  const recommendationTriggerKey = useMemo(() => {
    const ytLikedKey = ytLikedTracks
      .slice(0, 12)
      .map((t) => t.youtubeId || t.id)
      .join(',');
    const playlistKey = [...ytAccountPlaylists.map((p) => p.title), ...playlists.map((p) => p.name)]
      .map((t) => t?.trim())
      .filter(Boolean)
      .slice(0, 6)
      .join(',');
    const feedbackKey = `${tasteSummary.dislikedVideoIds.join(',')}|${tasteSummary.dislikedArtists.join(',')}|${tasteSummary.likedMoreVideoIds.join(',')}|${tasteSummary.likedMoreArtists.join(',')}`;
    const focusKey = activeSimilarityFocus
      ? `${activeSimilarityFocus.id}:${activeSimilarityFocus.title}`
      : '';
    return `${ytLikedKey}|${playlistKey}|${feedbackKey}|${focusKey}`;
  }, [ytLikedTracks, ytAccountPlaylists, playlists, tasteSummary, activeSimilarityFocus]);

  const lastRecSignatureRef = useRef<string>(
    startupCache.home?.quickPicks?.length
      ? `${startupCache.home.signature || recommendationTriggerKey}#0`
      : ''
  );

  const persistHomeCache = useCallback((next: Partial<CachedHomeState>) => {
    try {
      const existingRaw = localStorage.getItem(STORAGE_KEYS.homeCache);
      const existing = existingRaw ? (JSON.parse(existingRaw) as Partial<CachedHomeState>) : {};
      const merged: CachedHomeState = {
        quickPicks: next.quickPicks ?? existing.quickPicks ?? ytmHomeQuickPicksRef.current,
        recommendedPlaylists:
          next.recommendedPlaylists ?? existing.recommendedPlaylists ?? ytmRecommendedPlaylistsRef.current,
        basisLabel:
          next.basisLabel !== undefined
            ? next.basisLabel
            : existing.basisLabel ?? recommendationBasisRef.current,
        sections: next.sections ?? existing.sections ?? ytmHomeSectionsRef.current,
        signature: next.signature ?? existing.signature ?? '',
      };
      localStorage.setItem(STORAGE_KEYS.homeCache, JSON.stringify(merged));
    } catch {
      // ignore quota
    }
  }, []);

  useEffect(() => {
    const profile = buildTasteProfile();
    const hasSignals =
      profile.seedVideoIds.length > 0 ||
      profile.seedArtists.length > 0 ||
      profile.seedPlaylistTitles.length > 0 ||
      Boolean(profile.focusTrack);

    const fullSig = `${recommendationTriggerKey}#${recommendationRefreshNonce}`;
    if (lastRecSignatureRef.current === fullSig) return;

    if (!hasSignals) {
      if (lastRecSignatureRef.current !== '' || recommendationRefreshNonce > 0) {
        lastRecSignatureRef.current = fullSig;
        setRecommendationBasis(null);
        setYtmRecommendedPlaylists([]);
        let cancelled = false;
        setIsRefreshingRecommendations(true);
        void fetch('/api/ytm/home')
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data || cancelled) return;
            const quick: Track[] = Array.isArray(data.quickPicks)
              ? data.quickPicks.map(normalizeApiTrack)
              : [];
            if (quick.length > 0) {
              mergeTracks(quick);
              setYtmHomeQuickPicks(quick);
              persistHomeCache({
                quickPicks: quick,
                recommendedPlaylists: [],
                basisLabel: null,
                sections: Array.isArray(data.sections) ? data.sections : ytmHomeSectionsRef.current,
                signature: recommendationTriggerKey,
              });
            }
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setIsRefreshingRecommendations(false);
          });
        return () => {
          cancelled = true;
        };
      }
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsRefreshingRecommendations(true);
      try {
        const freshProfile = buildTasteProfile();
        const res = await fetch('/api/ytm/recommendations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seedVideoIds: freshProfile.seedVideoIds,
            seedArtists: freshProfile.seedArtists,
            seedPlaylistTitles: freshProfile.seedPlaylistTitles,
            excludeVideoIds: freshProfile.excludeVideoIds,
            excludePlaylistIds: freshProfile.excludePlaylistIds,
            dislikedVideoIds: freshProfile.dislikedVideoIds,
            dislikedArtists: freshProfile.dislikedArtists,
            likedMoreVideoIds: freshProfile.likedMoreVideoIds,
            likedMoreArtists: freshProfile.likedMoreArtists,
            focusTrack: freshProfile.focusTrack,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        lastRecSignatureRef.current = fullSig;

        const quick: Track[] = Array.isArray(data.quickPicks)
          ? data.quickPicks.map(normalizeApiTrack)
          : [];
        const nextPlaylists: YtmSearchPlaylist[] = Array.isArray(data.recommendedPlaylists)
          ? data.recommendedPlaylists
          : ytmRecommendedPlaylistsRef.current;
        const nextBasis =
          typeof data.basisLabel === 'string' && data.basisLabel.trim()
            ? data.basisLabel.trim()
            : recommendationBasisRef.current;

        if (quick.length > 0) {
          mergeTracks(quick);
          setYtmHomeQuickPicks(quick);
        }
        if (Array.isArray(data.recommendedPlaylists)) {
          setYtmRecommendedPlaylists(nextPlaylists);
        }
        if (nextBasis) {
          setRecommendationBasis(nextBasis);
        }
        if (quick.length > 0) {
          persistHomeCache({
            quickPicks: quick,
            recommendedPlaylists: nextPlaylists,
            basisLabel: nextBasis,
            sections: ytmHomeSectionsRef.current,
            signature: recommendationTriggerKey,
          });
        }
      } catch {
        // keep current home feed on transient error
      } finally {
        if (!cancelled) setIsRefreshingRecommendations(false);
      }
    }, recommendationRefreshNonce > 0 || activeSimilarityFocus ? 100 : 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    buildTasteProfile,
    recommendationTriggerKey,
    recommendationRefreshNonce,
    activeSimilarityFocus,
    mergeTracks,
    persistHomeCache,
  ]);

  // Live YT Music Search (debounced 350ms)
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || extractYouTubeVideoId(q)) {
      setYtmSearchSongs([]);
      setYtmSearchPlaylists([]);
      setIsSearchingYtm(false);
      return;
    }

    setIsSearchingYtm(true);
    const timer = window.setTimeout(() => {
      fetch(`/api/ytm/search?q=${encodeURIComponent(q)}`)
        .then((res) => (res.ok ? res.json() : Promise.reject()))
        .then((data) => {
          const songs = Array.isArray(data.songs) ? data.songs.map(normalizeApiTrack) : [];
          mergeTracks(songs);
          setYtmSearchSongs(songs);
          setYtmSearchPlaylists(Array.isArray(data.playlists) ? data.playlists : []);
        })
        .catch(() => {
          setYtmSearchSongs([]);
          setYtmSearchPlaylists([]);
        })
        .finally(() => {
          setIsSearchingYtm(false);
        });
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, mergeTracks]);

  // Navigation helpers
  const navigateTo = useCallback(
    (view: ClientView, playlistId: string | null = null) => {
      setIsNowPlayingOpen(false);
      setHistory((prev) => {
        const current = prev[historyIdx];
        if (current && current.view === view && current.playlistId === playlistId) return prev;
        const sliced = prev.slice(0, historyIdx + 1);
        const next = [...sliced, { view, playlistId }];
        setHistoryIdx(next.length - 1);
        return next;
      });
    },
    [historyIdx]
  );

  const openRemotePlaylist = useCallback(
    async (playlistId: string, fallbackMeta?: { name: string; artist: string; artwork: string }) => {
      navigateTo('playlist', playlistId);

      if (playlistId === '__yt_liked__') {
        setActiveRemotePlaylist({
          id: '__yt_liked__',
          name: 'YouTube Liked Music',
          description: 'Videos and songs liked on your connected YouTube account.',
          artwork: ytLikedTracks[0]?.artwork || DEFAULT_ARTWORKS[4],
          tracks: ytLikedTracks,
        });
        setIsLoadingPlaylist(false);
        return;
      }

      setIsLoadingPlaylist(true);
      setActiveRemotePlaylist({
        id: playlistId,
        name: fallbackMeta?.name || 'YT Music Playlist',
        description: fallbackMeta?.artist ? `By ${fallbackMeta.artist}` : 'Loading playlist from YouTube Music...',
        artwork: fallbackMeta?.artwork || DEFAULT_ARTWORKS[0],
        tracks: [],
      });

      try {
        const token = getYouTubeAccessToken();
        if (token) {
          try {
            const oauthTracks = await fetchYouTubePlaylistTracks(
              playlistId,
              token,
              fallbackMeta?.name || 'YouTube Playlist'
            );
            mergeTracks(oauthTracks);
            setActiveRemotePlaylist({
              id: playlistId,
              name: fallbackMeta?.name || 'YouTube Playlist',
              description: fallbackMeta?.artist
                ? `Synced from ${fallbackMeta.artist}`
                : 'Synced from your YouTube account',
              artwork: fallbackMeta?.artwork || oauthTracks[0]?.artwork || DEFAULT_ARTWORKS[0],
              tracks: oauthTracks,
            });
            if (oauthTracks.length > 0) {
              setYtAccountPlaylists((prev) =>
                prev.map((p) => (p.id === playlistId ? { ...p, itemCount: oauthTracks.length } : p))
              );
            }
            setIsLoadingPlaylist(false);
            return;
          } catch (err) {
            if (err instanceof YouTubeAuthExpiredError) {
              clearYouTubeAccessToken();
              setHasYouTubeToken(false);
            }
          }
        }

        const res = await fetch(`/api/ytm/playlist/${encodeURIComponent(playlistId)}`);
        if (!res.ok) throw new Error('Failed');
        const data = await res.json();
        const loadedTracks = Array.isArray(data.tracks) ? data.tracks.map(normalizeApiTrack) : [];
        mergeTracks(loadedTracks);
        setActiveRemotePlaylist({
          id: playlistId,
          name: data.name || fallbackMeta?.name || 'YT Music Playlist',
          description: data.description || 'Fetched from YouTube Music',
          artwork: data.artwork || fallbackMeta?.artwork || loadedTracks[0]?.artwork || DEFAULT_ARTWORKS[0],
          tracks: loadedTracks,
        });
        if (loadedTracks.length > 0) {
          setYtAccountPlaylists((prev) =>
            prev.map((p) => (p.id === playlistId ? { ...p, itemCount: loadedTracks.length } : p))
          );
        }
      } catch {
        showToast('Could not load playlist from YT Music');
      } finally {
        setIsLoadingPlaylist(false);
      }
    },
    [navigateTo, mergeTracks, showToast, ytLikedTracks]
  );

  const goBack = useCallback(() => {
    if (historyIdx > 0) {
      setIsNowPlayingOpen(false);
      setHistoryIdx((i) => i - 1);
    }
  }, [historyIdx]);

  const goForward = useCallback(() => {
    if (historyIdx < history.length - 1) {
      setIsNowPlayingOpen(false);
      setHistoryIdx((i) => i + 1);
    }
  }, [historyIdx, history.length]);

  const recordRecent = useCallback(
    (trackId: string, trackSnapshot?: Track) => {
      setRecentIds((prev) => [trackId, ...prev.filter((id) => id !== trackId)].slice(0, 24));
      if (user) {
        const trackObj = trackSnapshot ?? tracksRef.current.find((t) => t.id === trackId);
        if (trackObj && trackObj.source !== 'local') {
          void saveRecentTrackToCloud(user.uid, trackObj).catch(() => {});
        }
      }
    },
    [user]
  );

  // Fetch real YT Music / LRCLIB Lyrics & Up Next Queue when playing tracks
  const fetchedMetaIdsRef = useRef<Set<string>>(new Set());
  const [lyricsRetryNonce, setLyricsRetryNonce] = useState(0);

  const handleRetryLyrics = useCallback(() => {
    if (!currentTrack) return;
    const key = `${currentTrack.id}:${currentTrack.title}`;
    fetchedMetaIdsRef.current.delete(key);
    setLyricsRetryNonce((n) => n + 1);
  }, [currentTrack]);

  const currentTrackMetaId = currentTrack?.id ?? null;
  const currentTrackMetaTitle = currentTrack?.title ?? '';
  const currentTrackMetaArtist = currentTrack?.artist ?? '';
  const currentTrackMetaDuration = currentTrack?.duration ?? 210;
  const currentTrackMetaSource = currentTrack?.source ?? null;
  const currentTrackMetaYoutubeId = currentTrack?.youtubeId ?? null;
  const currentTrackHasLyrics = (currentTrack?.lyrics.length ?? 0) > 0;

  useEffect(() => {
    if (!currentTrackMetaId || !currentTrackMetaSource) {
      setIsLoadingTrackMeta(false);
      return;
    }
    if (currentTrackMetaSource === 'synthesized') {
      setIsLoadingTrackMeta(false);
      return;
    }
    if (currentTrackMetaSource === 'local' && currentTrackHasLyrics) {
      setIsLoadingTrackMeta(false);
      return;
    }

    const metaKey = `${currentTrackMetaId}:${currentTrackMetaTitle}`;
    if (fetchedMetaIdsRef.current.has(metaKey)) {
      setIsLoadingTrackMeta(false);
      return;
    }

    let cancelled = false;
    setIsLoadingTrackMeta(true);

    const params = new URLSearchParams({
      title: currentTrackMetaTitle,
      artist: currentTrackMetaArtist,
      duration: String(Math.round(currentTrackMetaDuration || 210)),
    });

    const endpoint =
      currentTrackMetaSource === 'youtube' && currentTrackMetaYoutubeId
        ? `/api/ytm/track/${encodeURIComponent(currentTrackMetaYoutubeId)}?${params.toString()}`
        : `/api/ytm/lyrics?${params.toString()}`;

    fetch(endpoint)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        fetchedMetaIdsRef.current.add(metaKey);

        const lyrics: LyricLine[] = Array.isArray(data.lyrics) ? data.lyrics : [];
        const upNext: Track[] = Array.isArray(data.upNext) ? data.upNext.map(normalizeApiTrack) : [];
        const trackMeta = data.trackMeta as
          | { title?: string; artist?: string; duration?: number; artwork?: string }
          | null
          | undefined;

        if (lyrics.length > 0 || trackMeta) {
          setTracks((prev) =>
            prev.map((t) =>
              t.id === currentTrackMetaId
                ? {
                    ...t,
                    ...(trackMeta?.title ? { title: trackMeta.title } : {}),
                    ...(trackMeta?.artist ? { artist: trackMeta.artist } : {}),
                    ...(trackMeta?.duration ? { duration: trackMeta.duration } : {}),
                    ...(trackMeta?.artwork ? { artwork: trackMeta.artwork } : {}),
                    ...(lyrics.length > 0 ? { lyrics } : {}),
                  }
                : t
            )
          );
        }
        if (upNext.length > 0) {
          mergeTracks(upNext);
          setAutoplayIds(
            upNext
              .filter((item) => item.id !== currentTrackMetaId)
              .map((item) => item.id)
              .slice(0, 25)
          );
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingTrackMeta(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    currentTrackMetaId,
    currentTrackMetaTitle,
    currentTrackMetaArtist,
    currentTrackMetaDuration,
    currentTrackMetaSource,
    currentTrackMetaYoutubeId,
    currentTrackHasLyrics,
    mergeTracks,
    lyricsRetryNonce,
  ]);

  // Next / Play / Prev / Seek
  const handleNextRef = useRef<() => void>(() => {});
  const playbackHistoryRef = useRef<{ items: Track[]; index: number }>({
    items: startupCache.playback?.currentTrack ? [startupCache.playback.currentTrack] : [],
    index: startupCache.playback?.currentTrack ? 0 : -1,
  });

  const startTrackAudio = useCallback(
    (track: Track, useCrossfade: boolean, historyMode: 'push' | 'navigate' = 'push') => {
      const prevSource = currentTrack?.source;
      if (historyMode === 'push') {
        const { items, index } = playbackHistoryRef.current;
        const head = index >= 0 ? items.slice(0, index + 1) : [];
        if (head[head.length - 1]?.id !== track.id) {
          const nextItems = [...head, track].slice(-50);
          playbackHistoryRef.current = {
            items: nextItems,
            index: nextItems.length - 1,
          };
        }
      }
      setCurrentTrackId(track.id);
      setCurrentTime(0);
      setTrackDuration(track.duration);
      setIsPlaying(true);
      recordRecent(track.id, track);

      if (track.source === 'youtube') {
        if (useCrossfade && prevSource && prevSource !== 'youtube') {
          audioEngine.fadeOut(crossfadeSeconds);
        } else {
          audioEngine.stop();
        }
      } else {
        setShowVideoStage(false);
        audioEngine.startTrack(
          track,
          0,
          (time, dur) => {
            setCurrentTime(time);
            setTrackDuration(dur);
          },
          () => handleNextRef.current(),
          useCrossfade ? crossfadeSeconds : 0
        );
      }
    },
    [currentTrack?.source, crossfadeSeconds, recordRecent]
  );

  const handleNext = useCallback(() => {
    if (repeatMode === 'one' && currentTrack) {
      setCurrentTime(0);
      if (currentTrack.source === 'youtube') {
        setSeekTarget({ time: 0, nonce: Date.now() });
      } else {
        audioEngine.seek(currentTrack, 0);
        audioEngine.startTrack(
          currentTrack,
          0,
          (time, dur) => {
            setCurrentTime(time);
            setTrackDuration(dur);
          },
          () => handleNextRef.current()
        );
      }
      setIsPlaying(true);
      return;
    }

    // 1. Explicitly queued songs ("Next in queue") always play immediately after the current track
    if (queueTracks.length > 0) {
      const nextQueued = queueTracks[0];
      setQueueIds((prev) => prev.filter((id) => id !== nextQueued.id));
      startTrackAudio(nextQueued, crossfadeSeconds > 0, 'push');
      return;
    }

    // 2. Active playlist / collection context ("Next from ...")
    if (contextQueueTracks.length > 0) {
      const currentIdx = contextQueueTracks.findIndex((t) => t.id === currentTrackId);
      let nextTrack: Track | null = null;

      if (shuffle && contextQueueTracks.length > 1) {
        let nextIdx = 0;
        do {
          nextIdx = Math.floor(Math.random() * contextQueueTracks.length);
        } while (nextIdx === currentIdx);
        nextTrack = contextQueueTracks[nextIdx] ?? null;
      } else if (currentIdx >= 0 && currentIdx < contextQueueTracks.length - 1) {
        nextTrack = contextQueueTracks[currentIdx + 1] ?? null;
      } else if (currentIdx < 0) {
        nextTrack = contextQueueTracks[0] ?? null;
      } else if (repeatMode === 'all') {
        nextTrack = contextQueueTracks[0] ?? null;
      }

      if (nextTrack) {
        startTrackAudio(nextTrack, crossfadeSeconds > 0, 'push');
        return;
      }
    }

    // 3. Forward step through playback history if user backed up with Previous outside a playlist
    if (contextQueueTracks.length === 0) {
      const hist = playbackHistoryRef.current;
      if (hist.index >= 0 && hist.index < hist.items.length - 1) {
        const nextIdx = hist.index + 1;
        const nextHistTrack = hist.items[nextIdx];
        if (nextHistTrack) {
          playbackHistoryRef.current = { items: hist.items, index: nextIdx };
          startTrackAudio(nextHistTrack, crossfadeSeconds > 0, 'navigate');
          return;
        }
      }
    }

    // 4. Autoplay (separate from user queue)
    const availableAutoplay = autoplayTracksRef.current;
    if (availableAutoplay.length > 0) {
      const pickIdx =
        shuffle && availableAutoplay.length > 1
          ? Math.floor(Math.random() * availableAutoplay.length)
          : 0;
      const nextAuto = availableAutoplay[pickIdx] ?? availableAutoplay[0];
      if (nextAuto) {
        setAutoplayIds((prev) => prev.filter((id) => id !== nextAuto.id));
        startTrackAudio(nextAuto, crossfadeSeconds > 0, 'push');
        return;
      }
    }

    if (repeatMode === 'all' && currentTrack) {
      startTrackAudio(currentTrack, false, 'navigate');
      return;
    }

    setIsPlaying(false);
    audioEngine.pause();
  }, [
    repeatMode,
    currentTrack,
    queueTracks,
    contextQueueTracks,
    currentTrackId,
    shuffle,
    crossfadeSeconds,
    startTrackAudio,
  ]);

  handleNextRef.current = handleNext;

  const playTrack = useCallback(
    (track: Track, customQueue?: Track[], customContextLabel?: string) => {
      if (customQueue && customQueue.length > 0) {
        setContextQueueIds(customQueue.map((t) => t.id));
        setContextLabel(customContextLabel || null);
      } else if (currentTrackId !== track.id) {
        setContextQueueIds([]);
        setContextLabel(null);
      }
      setQueueIds((prev) => prev.filter((id) => id !== track.id));
      setAutoplayIds((prev) => prev.filter((id) => id !== track.id));

      if (currentTrackId === track.id) {
        if (isPlaying) {
          setIsPlaying(false);
          audioEngine.pause();
        } else {
          setIsPlaying(true);
          if (track.source !== 'youtube') {
            audioEngine.resume(
              track,
              currentTime,
              (time, dur) => {
                setCurrentTime(time);
                setTrackDuration(dur);
              },
              () => handleNextRef.current()
            );
          }
        }
        return;
      }

      startTrackAudio(track, isPlaying && crossfadeSeconds > 0, 'push');
    },
    [currentTrackId, isPlaying, currentTime, crossfadeSeconds, startTrackAudio]
  );

  const playFromQueue = useCallback(
    (track: Track) => {
      setQueueIds((prev) => prev.filter((id) => id !== track.id));
      startTrackAudio(track, isPlaying && crossfadeSeconds > 0, 'push');
    },
    [isPlaying, crossfadeSeconds, startTrackAudio]
  );

  const playFromContext = useCallback(
    (track: Track) => {
      setQueueIds((prev) => prev.filter((id) => id !== track.id));
      startTrackAudio(track, isPlaying && crossfadeSeconds > 0, 'push');
    },
    [isPlaying, crossfadeSeconds, startTrackAudio]
  );

  const playFromAutoplay = useCallback(
    (track: Track) => {
      setAutoplayIds((prev) => prev.filter((id) => id !== track.id));
      setContextQueueIds([]);
      setContextLabel(null);
      startTrackAudio(track, isPlaying && crossfadeSeconds > 0, 'push');
    },
    [isPlaying, crossfadeSeconds, startTrackAudio]
  );

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack) return;
    if (isPlaying) {
      setIsPlaying(false);
      audioEngine.pause();
    } else {
      if (playbackHistoryRef.current.items.length === 0) {
        playbackHistoryRef.current = { items: [currentTrack], index: 0 };
      }
      setIsPlaying(true);
      if (currentTrack.source !== 'youtube') {
        audioEngine.resume(
          currentTrack,
          currentTime,
          (time, dur) => {
            setCurrentTime(time);
            setTrackDuration(dur);
          },
          () => handleNextRef.current()
        );
      }
    }
  }, [currentTrack, isPlaying, currentTime]);

  const handlePrev = useCallback(() => {
    if (!currentTrack) return;
    if (currentTime > 4) {
      setCurrentTime(0);
      if (currentTrack.source === 'youtube') {
        setSeekTarget({ time: 0, nonce: Date.now() });
      } else {
        audioEngine.seek(currentTrack, 0);
      }
      return;
    }

    // Only step backward inside a list when the user is playing inside a playlist/collection
    if (contextQueueTracks.length > 1) {
      const idx = contextQueueTracks.findIndex((t) => t.id === currentTrack.id);
      if (idx >= 0) {
        const prevIdx = idx > 0 ? idx - 1 : contextQueueTracks.length - 1;
        const prevPlaylistTrack = contextQueueTracks[prevIdx];
        if (prevPlaylistTrack) {
          startTrackAudio(prevPlaylistTrack, crossfadeSeconds > 0, 'navigate');
          return;
        }
      }
    }

    // Otherwise, step back to the actual previously played song in sequential playback history
    const hist = playbackHistoryRef.current;
    if (hist.index > 0) {
      const prevIdx = hist.index - 1;
      const prevHistTrack = hist.items[prevIdx];
      if (prevHistTrack) {
        playbackHistoryRef.current = { items: hist.items, index: prevIdx };
        startTrackAudio(prevHistTrack, crossfadeSeconds > 0, 'navigate');
        return;
      }
    }

    // Cold-start fallback if history only contains the current session track
    const prevRecentId = recentIds.find((id) => id !== currentTrack.id);
    const fallbackRecent = prevRecentId ? tracks.find((t) => t.id === prevRecentId) : undefined;
    if (fallbackRecent) {
      const currentItems = hist.items.length > 0 ? hist.items : [currentTrack];
      playbackHistoryRef.current = { items: [fallbackRecent, ...currentItems], index: 0 };
      startTrackAudio(fallbackRecent, crossfadeSeconds > 0, 'navigate');
      return;
    }

    setCurrentTime(0);
    if (currentTrack.source === 'youtube') {
      setSeekTarget({ time: 0, nonce: Date.now() });
    } else {
      audioEngine.seek(currentTrack, 0);
    }
  }, [
    currentTrack,
    currentTime,
    contextQueueTracks,
    recentIds,
    tracks,
    crossfadeSeconds,
    startTrackAudio,
  ]);

  const autoCrossfadeTriggeredForRef = useRef<string | null>(null);
  useEffect(() => {
    autoCrossfadeTriggeredForRef.current = null;
  }, [currentTrackId]);

  const handleSeek = useCallback(
    (time: number) => {
      if (!currentTrack) return;
      if (crossfadeSeconds > 0 && time < trackDuration - crossfadeSeconds - 2) {
        autoCrossfadeTriggeredForRef.current = null;
      }
      setCurrentTime(time);
      if (currentTrack.source === 'youtube') {
        setSeekTarget({ time, nonce: Date.now() });
      } else {
        audioEngine.seek(currentTrack, time);
      }
    },
    [currentTrack, crossfadeSeconds, trackDuration]
  );

  // Automatic Crossfade trigger near end of track
  useEffect(() => {
    if (crossfadeSeconds <= 0 || !isPlaying || !currentTrackId) return;
    if (repeatMode === 'one') return;
    const hasUpcoming =
      queueTracks.length > 0 ||
      nextFromContextTracks.length > 0 ||
      autoplayTracksRef.current.length > 0 ||
      autoplayIds.length > 0;
    if (!hasUpcoming && repeatMode !== 'all') return;
    if (trackDuration <= crossfadeSeconds + 6) return;

    const remaining = trackDuration - currentTime;
    if (
      remaining > 0.25 &&
      remaining <= crossfadeSeconds &&
      autoCrossfadeTriggeredForRef.current !== currentTrackId
    ) {
      autoCrossfadeTriggeredForRef.current = currentTrackId;
      handleNext();
    }
  }, [
    crossfadeSeconds,
    isPlaying,
    currentTrackId,
    currentTime,
    trackDuration,
    repeatMode,
    queueTracks.length,
    nextFromContextTracks.length,
    autoplayIds.length,
    handleNext,
  ]);

  // Playback Timer ONLY for synthesized tracks (local & youtube report real currentTime)
  useEffect(() => {
    if (!isPlaying || !currentTrack || currentTrack.source !== 'synthesized') return;
    const timer = window.setInterval(() => {
      setCurrentTime((prev) => {
        if (prev + 1 >= trackDuration) {
          handleNext();
          return 0;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isPlaying, currentTrack, trackDuration, handleNext]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleNext();
      } else if (e.key.toLowerCase() === 'p') {
        e.preventDefault();
        handlePrev();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'l' && currentTrackId) {
        e.preventDefault();
        setLikedIds((prev) =>
          prev.includes(currentTrackId) ? prev.filter((id) => id !== currentTrackId) : [currentTrackId, ...prev]
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleNext, handlePrev, currentTrackId]);

  // Library / Playlist / Local / YouTube Handlers
  const toggleLike = useCallback(
    (trackId: string) => {
      const exists = likedIds.includes(trackId);
      setLikedIds((prev) => (exists ? prev.filter((id) => id !== trackId) : [trackId, ...prev]));
      showToast(exists ? 'Removed from Liked music' : 'Saved to Liked music');

      if (user) {
        if (exists) {
          void removeLikedTrackFromCloud(user.uid, trackId).catch(() => {});
        } else {
          const trackObj = tracks.find((t) => t.id === trackId);
          if (trackObj) {
            void saveLikedTrackToCloud(user.uid, trackObj).catch(() => {});
          }
        }
      }
    },
    [likedIds, showToast, user, tracks]
  );

  const addToQueue = useCallback(
    (track: Track) => {
      setQueueIds((prev) => (prev.includes(track.id) ? prev : [...prev, track.id]));
      showToast(`Added "${track.title}" to queue`);
    },
    [showToast]
  );

  const openTrackContextMenu = useCallback(
    (
      track: Track,
      x: number,
      y: number,
      onRemoveFromPlaylistCb?: (trackId: string) => void
    ) => {
      setTrackContextMenu({
        track,
        x,
        y,
        onRemoveFromPlaylist: onRemoveFromPlaylistCb,
      });
    },
    []
  );

  const findTasteFeedbackKey = useCallback(
    (track: Pick<Track, 'id' | 'youtubeId'>): string | null => {
      if (tasteFeedback[track.id]) return track.id;
      if (track.youtubeId) {
        const matched = Object.values(tasteFeedback).find(
          (entry) => entry.youtubeId === track.youtubeId
        );
        if (matched) return matched.trackId;
      }
      return null;
    },
    [tasteFeedback]
  );

  const handleClearTasteFeedback = useCallback(
    (trackId: string, toastText = 'Variable Abolished.') => {
      const targetEntry = tasteFeedback[trackId];
      const targetYoutubeId =
        targetEntry?.youtubeId || tracks.find((t) => t.id === trackId)?.youtubeId;
      const keysToDelete: string[] = [trackId];
      if (targetYoutubeId) {
        for (const entry of Object.values(tasteFeedback)) {
          if (entry.youtubeId === targetYoutubeId && !keysToDelete.includes(entry.trackId)) {
            keysToDelete.push(entry.trackId);
          }
        }
      }

      setTasteFeedback((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const k of keysToDelete) {
          if (next[k]) {
            delete next[k];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      if (
        activeSimilarityFocus &&
        (keysToDelete.includes(activeSimilarityFocus.id) ||
          (targetYoutubeId && activeSimilarityFocus.youtubeId === targetYoutubeId))
      ) {
        setActiveSimilarityFocus(null);
      }
      setRecommendationRefreshNonce((n) => n + 1);
      showToast(toastText);
      if (user) {
        for (const k of keysToDelete) {
          void removeTasteFeedbackFromCloud(user.uid, k).catch(() => {});
        }
      }
    },
    [tasteFeedback, tracks, activeSimilarityFocus, showToast, user]
  );

  const handleNotInterested = useCallback(
    (track: Track) => {
      const existingKey = findTasteFeedbackKey(track);
      if (existingKey && tasteFeedback[existingKey]?.feedback === 'not_interested') {
        handleClearTasteFeedback(existingKey);
        return;
      }
      const entry: TasteFeedbackEntry = {
        trackId: track.id,
        feedback: 'not_interested',
        title: track.title,
        artist: track.artist,
        mood: track.mood,
        genre: track.genre,
        youtubeId: track.youtubeId,
        updatedAt: Date.now(),
      };
      setTasteFeedback((prev) => ({ ...prev, [track.id]: entry }));
      if (
        activeSimilarityFocus &&
        (activeSimilarityFocus.id === track.id ||
          (track.youtubeId && activeSimilarityFocus.youtubeId === track.youtubeId))
      ) {
        setActiveSimilarityFocus(null);
      }
      setRecommendationRefreshNonce((n) => n + 1);
      showToast('The Decree is Ordained.', {
        label: 'Undo',
        onClick: () => {
          handleClearTasteFeedback(track.id, 'Restoration of Decree is Completed');
        },
      });

      if (user) {
        void saveTasteFeedbackToCloud(user.uid, entry).catch(() => {});
      }
    },
    [findTasteFeedbackKey, tasteFeedback, handleClearTasteFeedback, activeSimilarityFocus, showToast, user]
  );

  const handleShowMoreLikeThis = useCallback(
    (track: Track) => {
      const existingKey = findTasteFeedbackKey(track);
      if (existingKey && tasteFeedback[existingKey]?.feedback === 'more_like_this') {
        handleClearTasteFeedback(existingKey);
        return;
      }
      const entry: TasteFeedbackEntry = {
        trackId: track.id,
        feedback: 'more_like_this',
        title: track.title,
        artist: track.artist,
        mood: track.mood,
        genre: track.genre,
        youtubeId: track.youtubeId,
        updatedAt: Date.now(),
      };
      setTasteFeedback((prev) => ({ ...prev, [track.id]: entry }));
      setActiveSimilarityFocus(track);
      setMoodFilter('All');
      setRecommendationRefreshNonce((n) => n + 1);

      const isOnHome = !isNowPlayingOpen && currentNav.view === 'home';
      showToast(
        'The Decree is Ordained.',
        isOnHome
          ? {
              label: 'Undo',
              onClick: () => {
                handleClearTasteFeedback(track.id, 'Restoration of Decree is Completed');
              },
            }
          : {
              label: 'View Home',
              onClick: () => {
                setIsNowPlayingOpen(false);
                navigateTo('home');
                setToastMessage(null);
                setToastAction(null);
              },
            }
      );

      if (user) {
        void saveTasteFeedbackToCloud(user.uid, entry).catch(() => {});
      }
    },
    [
      findTasteFeedbackKey,
      tasteFeedback,
      handleClearTasteFeedback,
      isNowPlayingOpen,
      currentNav.view,
      navigateTo,
      showToast,
      user,
    ]
  );

  const addToPlaylist = useCallback(
    (trackId: string, playlistId: string) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return;
      if (target.trackIds.includes(trackId)) {
        showToast(`Already in "${target.name}"`);
        return;
      }
      const updated: Playlist = { ...target, trackIds: [...target.trackIds, trackId] };
      setPlaylists((prev) => prev.map((pl) => (pl.id === playlistId ? updated : pl)));
      showToast(`Added to "${target.name}"`);
      if (user && target.isCustom) {
        void updatePlaylistInCloud(user.uid, updated).catch(() => {});
      }
    },
    [playlists, showToast, user]
  );

  const removeFromPlaylist = useCallback(
    (trackId: string, playlistId: string) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return;
      const updated: Playlist = {
        ...target,
        trackIds: target.trackIds.filter((id) => id !== trackId),
      };
      setPlaylists((prev) => prev.map((pl) => (pl.id === playlistId ? updated : pl)));
      showToast('Removed track from playlist');
      if (user && target.isCustom) {
        void updatePlaylistInCloud(user.uid, updated).catch(() => {});
      }
    },
    [playlists, showToast, user]
  );

  const createPlaylist = useCallback(
    (name: string, description: string) => {
      const id = `pl-${Date.now()}`;
      const artwork = DEFAULT_ARTWORKS[playlists.length % DEFAULT_ARTWORKS.length];
      const newPl: Playlist = {
        id,
        name,
        description,
        artwork,
        trackIds: [],
        isCustom: true,
        createdAt: Date.now(),
      };
      setPlaylists((prev) => [newPl, ...prev]);
      navigateTo('playlist', id);
      showToast(`Created playlist "${name}"`);
      if (user) {
        void createPlaylistInCloud(user.uid, newPl).catch(() => {});
      }
    },
    [playlists.length, navigateTo, showToast, user]
  );

  const deletePlaylist = useCallback(
    (playlistId: string) => {
      setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
      navigateTo('library');
      showToast('Playlist deleted');
      if (user) {
        void deletePlaylistInCloud(user.uid, playlistId).catch(() => {});
      }
    },
    [navigateTo, showToast, user]
  );

  const importLocalFiles = useCallback(
    (fileList: FileList) => {
      const audioFiles = Array.from(fileList).filter(
        (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/i.test(f.name)
      );
      if (audioFiles.length === 0) {
        showToast('Please select valid audio files (.mp3, .wav, .ogg, .m4a, .flac)');
        return;
      }

      const imported: Track[] = audioFiles.map((file, i) => {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        return {
          id: `local-${Date.now()}-${i}`,
          title: cleanName,
          artist: 'Local Windows File',
          album: 'This PC · Music',
          duration: 180,
          artwork: DEFAULT_ARTWORKS[(tracks.length + i) % DEFAULT_ARTWORKS.length],
          mood: 'Chill',
          genre: 'Local Audio',
          year: new Date().getFullYear(),
          plays: 'Local',
          source: 'local',
          audioUrl: URL.createObjectURL(file),
          lyrics: [],
          synth: INITIAL_TRACKS[0].synth,
        };
      });

      setTracks((prev) => [...imported, ...prev]);
      playTrack(imported[0], imported, 'Local Files');
      showToast(`Imported ${imported.length} local audio ${imported.length === 1 ? 'file' : 'files'}`);
    },
    [tracks.length, playTrack, showToast]
  );

  const addYouTubeUrl = useCallback(
    (rawUrl: string) => {
      const videoId = extractYouTubeVideoId(rawUrl);
      if (!videoId) {
        showToast('Could not detect a valid YouTube or YT Music URL');
        return false;
      }
      const existing = tracks.find((t) => t.youtubeId === videoId);
      if (existing) {
        playTrack(existing);
        return true;
      }
      const ytTrack: Track = {
        id: `yt-${videoId}`,
        title: `YouTube Stream (${videoId})`,
        artist: 'YouTube Music',
        album: 'Direct Stream',
        duration: 240,
        artwork: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        mood: 'Late Night',
        genre: 'YouTube Music',
        year: new Date().getFullYear(),
        plays: 'Stream',
        source: 'youtube',
        youtubeId: videoId,
        lyrics: [],
        synth: INITIAL_TRACKS[0].synth,
      };
      mergeTracks([ytTrack]);
      playTrack(ytTrack);
      showToast('Added YouTube stream to player');
      return true;
    },
    [tracks, playTrack, mergeTracks, showToast]
  );

  // Search handling
  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    if (q.trim().length > 0 && currentNav.view !== 'search') {
      navigateTo('search');
    } else if (q.trim().length === 0 && currentNav.view === 'search') {
      navigateTo('home');
    }
  };

  const handleSearchSubmit = (q: string) => {
    const ytId = extractYouTubeVideoId(q);
    if (ytId) {
      addYouTubeUrl(q);
      setSearchQuery('');
      return;
    }
    if (q.trim()) {
      navigateTo('search');
    }
  };

  // Equalizer Handlers
  const handleEqBandChange = (index: number, gain: number) => {
    setEqBands((prev) => prev.map((b, i) => (i === index ? { ...b, gain } : b)));
    setEqPreset('Custom');
  };

  const handleEqPresetSelect = (preset: EqPresetName) => {
    const values = EQ_PRESETS[preset];
    setEqBands((prev) => prev.map((b, i) => ({ ...b, gain: values[i] ?? 0 })));
    setEqPreset(preset);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      importLocalFiles(e.dataTransfer.files);
    }
  };

  // Filtered & taste-ranked collections
  const rankAndFilterTasteTracks = useCallback(
    (sourceList: Track[]): Track[] => {
      const visible = sourceList.filter(
        (t) =>
          !tasteSummary.notInterestedIdSet.has(t.id) &&
          !(t.youtubeId && tasteSummary.notInterestedIdSet.has(t.youtubeId))
      );

      const boostedArtistsLower = new Set(
        tasteSummary.likedMoreArtists.map((a) => a.trim().toLowerCase()).filter(Boolean)
      );

      const preferred: Track[] = [];
      const deprioritized: Track[] = [];

      for (const t of visible) {
        const artistLower = t.artist.trim().toLowerCase();
        const isDislikedArtist = Array.from(tasteSummary.dislikedArtistLowerSet).some(
          (bad) => artistLower === bad || (bad.length >= 3 && artistLower.includes(bad))
        );
        const moodPenalty = tasteSummary.dislikedMoodCounts.get(t.mood) || 0;
        if (isDislikedArtist || moodPenalty >= 2) {
          deprioritized.push(t);
        } else {
          preferred.push(t);
        }
      }

      if (boostedArtistsLower.size > 0 || activeSimilarityFocus) {
        const focusArtistLower = activeSimilarityFocus?.artist.trim().toLowerCase() || '';
        const focusMood = activeSimilarityFocus?.mood;
        preferred.sort((a, b) => {
          const score = (item: Track) => {
            let s = 0;
            const art = item.artist.trim().toLowerCase();
            if (focusArtistLower && (art === focusArtistLower || art.includes(focusArtistLower))) {
              s += 5;
            }
            if (boostedArtistsLower.has(art)) s += 3;
            if (focusMood && item.mood === focusMood) s += 1.5;
            return s;
          };
          return score(b) - score(a);
        });
      }

      return preferred.length >= 6 ? preferred : [...preferred, ...deprioritized];
    },
    [tasteSummary, activeSimilarityFocus]
  );

  const homeDisplayTracks = useMemo(() => {
    const base =
      moodFilter !== 'All'
        ? ytmMoodQuickPicks.length > 0
          ? ytmMoodQuickPicks
          : tracks.filter((t) => t.mood === moodFilter)
        : ytmHomeQuickPicks.length > 0
          ? ytmHomeQuickPicks
          : tracks;
    return rankAndFilterTasteTracks(base);
  }, [moodFilter, ytmMoodQuickPicks, ytmHomeQuickPicks, tracks, rankAndFilterTasteTracks]);

  const localOfflineResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return tracks.filter(
      (t) =>
        t.source !== 'youtube' &&
        (t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q))
    );
  }, [tracks, searchQuery]);

  const likedTracks = useMemo(
    () => likedIds.map((id) => tracks.find((t) => t.id === id)).filter((t): t is Track => Boolean(t)),
    [likedIds, tracks]
  );

  const localTracks = useMemo(() => tracks.filter((t) => t.source === 'local'), [tracks]);

  const recentTracks = useMemo(
    () => recentIds.map((id) => tracks.find((t) => t.id === id)).filter((t): t is Track => Boolean(t)),
    [recentIds, tracks]
  );

  const activePlaylist = useMemo(() => {
    if (currentNav.view !== 'playlist') return null;
    if (currentNav.playlistId === '__liked__') {
      return {
        id: '__liked__',
        name: 'Liked music',
        description: 'Tracks you have liked across your Windows 11 YT Music library.',
        artwork: likedTracks[0]?.artwork ?? DEFAULT_ARTWORKS[4],
        trackIds: likedIds,
        isCustom: false,
        createdAt: 0,
      } satisfies Playlist;
    }
    const localMatch = playlists.find((p) => p.id === currentNav.playlistId);
    if (localMatch) return localMatch;
    if (activeRemotePlaylist && activeRemotePlaylist.id === currentNav.playlistId) {
      return {
        id: activeRemotePlaylist.id,
        name: activeRemotePlaylist.name,
        description: activeRemotePlaylist.description,
        artwork: activeRemotePlaylist.artwork,
        trackIds: activeRemotePlaylist.tracks.map((t) => t.id),
        isCustom: false,
        createdAt: 0,
      } satisfies Playlist;
    }
    return null;
  }, [currentNav, playlists, likedIds, likedTracks, activeRemotePlaylist]);

  const activePlaylistTracks = useMemo(() => {
    if (!activePlaylist) return [];
    if (activeRemotePlaylist && activeRemotePlaylist.id === activePlaylist.id) {
      return activeRemotePlaylist.tracks;
    }
    return activePlaylist.trackIds
      .map((id) => tracks.find((t) => t.id === id))
      .filter((t): t is Track => Boolean(t));
  }, [activePlaylist, activeRemotePlaylist, tracks]);

  const rawAutoplayTracks = useMemo(() => {
    const exclude = new Set<string>([
      ...(currentTrackId ? [currentTrackId] : []),
      ...queueIds,
      ...nextFromContextTracks.map((t) => t.id),
    ]);
    const raw = autoplayIds
      .filter((id) => !exclude.has(id))
      .map((id) => tracks.find((t) => t.id === id))
      .filter((t): t is Track => Boolean(t));
    return rankAndFilterTasteTracks(raw);
  }, [autoplayIds, currentTrackId, queueIds, nextFromContextTracks, tracks, rankAndFilterTasteTracks]);

  const relatedTracks = useMemo(() => {
    if (!currentTrack) return rankAndFilterTasteTracks(tracks).slice(0, 6);
    const seen = new Set<string>([currentTrack.id]);
    const raw: Track[] = [];
    for (const candidate of [...ytmHomeQuickPicks, ...rawAutoplayTracks, ...queueTracks, ...tracks]) {
      if (seen.has(candidate.id)) continue;
      seen.add(candidate.id);
      raw.push(candidate);
    }
    return rankAndFilterTasteTracks(raw).slice(0, 8);
  }, [tracks, queueTracks, rawAutoplayTracks, ytmHomeQuickPicks, currentTrack, rankAndFilterTasteTracks]);

  const autoplayTracks = useMemo(() => {
    if (rawAutoplayTracks.length > 0) return rawAutoplayTracks;
    const exclude = new Set<string>([
      ...(currentTrackId ? [currentTrackId] : []),
      ...queueIds,
      ...nextFromContextTracks.map((t) => t.id),
    ]);
    return relatedTracks.filter((t) => !exclude.has(t.id));
  }, [rawAutoplayTracks, relatedTracks, currentTrackId, queueIds, nextFromContextTracks]);

  autoplayTracksRef.current = autoplayTracks;

  // Persistent YouTube Bridge Element (never unmounts when switching views!)
  const youtubeBridge = (
    <div
      className={
        showVideoStage && currentTrack?.source === 'youtube' && !isMiniPlayer
          ? 'fixed bottom-24 right-6 z-40 w-[340px] aspect-video rounded-xl overflow-hidden border border-white/15 bg-black shadow-2xl'
          : 'fixed -left-[9999px] -top-[9999px] w-[200px] h-[200px] opacity-0 pointer-events-none'
      }
    >
      {showVideoStage && currentTrack?.source === 'youtube' && !isMiniPlayer && (
        <div className="absolute top-2 right-2 z-10">
          <button
            type="button"
            onClick={() => setShowVideoStage(false)}
            aria-label="Hide video window"
            className="w-7 h-7 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black"
          >
            <X size={14} />
          </button>
        </div>
      )}
      <YouTubePlayerBridge
        videoId={currentTrack?.source === 'youtube' ? currentTrack.youtubeId ?? null : null}
        isPlaying={isPlaying}
        volume={volume}
        muted={muted}
        crossfadeSeconds={crossfadeSeconds}
        seekTarget={seekTarget}
        initialResumeTime={initialResumeTimeRef.current}
        visible={showVideoStage && currentTrack?.source === 'youtube' && !isMiniPlayer}
        onTimeUpdate={(time, dur) => {
          setCurrentTime(time);
          if (dur > 0) setTrackDuration(dur);
        }}
        onStateSync={(playing) => setIsPlaying(playing)}
        onEnded={handleNext}
        onError={() => {
          showToast('Video embed blocked by uploader — skipping to next track');
          handleNext();
        }}
      />
    </div>
  );

  const lyricsSyncPayload: LyricsSyncPayload = useMemo(
    () => ({
      trackId: currentTrack?.id ?? null,
      title: currentTrack?.title ?? '',
      artist: currentTrack?.artist ?? '',
      artwork: currentTrack?.artwork ?? '',
      lyrics: currentTrack?.lyrics ?? [],
      currentTime,
      isPlaying,
      isLoadingLyrics: isLoadingTrackMeta,
      theme,
      accentColor,
      opacity: lyricsOverlayOpacity,
      locked: isLyricsOverlayLocked,
    }),
    [
      currentTrack,
      currentTime,
      isPlaying,
      isLoadingTrackMeta,
      theme,
      accentColor,
      lyricsOverlayOpacity,
      isLyricsOverlayLocked,
    ]
  );

  const lyricsPayloadRef = useRef<LyricsSyncPayload>(lyricsSyncPayload);
  lyricsPayloadRef.current = lyricsSyncPayload;
  const lyricsChannelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('ytm_win11_lyrics_opacity', String(lyricsOverlayOpacity));
    } catch {
      // ignore
    }
  }, [lyricsOverlayOpacity]);

  const pushLyricsSync = useCallback((payload: LyricsSyncPayload) => {
    window.ytmDesktop?.sendLyricsState?.(payload);
    try {
      lyricsChannelRef.current?.postMessage({ kind: 'state', payload });
    } catch {
      // ignore
    }
  }, []);

  const handleLyricsOverlayAction = useCallback(
    (action: LyricsOverlayAction) => {
      if (action.type === 'toggle-play') {
        handleTogglePlay();
      } else if (action.type === 'seek') {
        handleSeek(action.time);
      } else if (action.type === 'set-opacity') {
        const clamped = Math.max(0, Math.min(1, action.opacity));
        setLyricsOverlayOpacity(clamped);
      } else if (action.type === 'set-locked') {
        const nextLocked = Boolean(action.locked);
        setIsLyricsOverlayLocked(nextLocked);
        window.ytmDesktop?.setLyricsOverlayLocked?.(nextLocked);
      } else if (action.type === 'retry-lyrics') {
        handleRetryLyrics();
      } else if (action.type === 'request-sync') {
        pushLyricsSync(lyricsPayloadRef.current);
      } else if (action.type === 'close') {
        setIsLyricsOverlayOpen(false);
        setIsLyricsOverlayLocked(false);
        window.ytmDesktop?.setLyricsOverlayLocked?.(false);
        window.ytmDesktop?.closeLyricsOverlay?.();
      }
    },
    [handleTogglePlay, handleSeek, handleRetryLyrics, pushLyricsSync]
  );

  const handleLyricsOverlayActionRef = useRef(handleLyricsOverlayAction);
  handleLyricsOverlayActionRef.current = handleLyricsOverlayAction;

  useEffect(() => {
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(LYRICS_BROADCAST_CHANNEL) : null;
    lyricsChannelRef.current = channel;
    if (channel) {
      channel.onmessage = (event) => {
        const msg = event.data as { kind?: string; action?: LyricsOverlayAction } | undefined;
        if (msg?.kind === 'action' && msg.action) {
          handleLyricsOverlayActionRef.current(msg.action);
        }
      };
    }

    const unsubAction = window.ytmDesktop?.onLyricsAction?.((action: LyricsOverlayAction) => {
      if (action) handleLyricsOverlayActionRef.current(action);
    });
    const unsubClosed = window.ytmDesktop?.onLyricsOverlayClosed?.(() => {
      setIsLyricsOverlayOpen(false);
      setIsLyricsOverlayLocked(false);
    });

    return () => {
      unsubAction?.();
      unsubClosed?.();
      channel?.close();
      lyricsChannelRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isLyricsOverlayOpen) return;
    pushLyricsSync(lyricsSyncPayload);
  }, [isLyricsOverlayOpen, lyricsSyncPayload, pushLyricsSync]);

  const hasNativeLyricsOverlay =
    typeof window !== 'undefined' &&
    Boolean(
      window.ytmDesktop?.isElectron &&
        typeof window.ytmDesktop?.openLyricsOverlay === 'function'
    );

  const handleToggleLyricsOverlay = useCallback(() => {
    const next = !isLyricsOverlayOpen;
    setIsLyricsOverlayOpen(next);
    if (hasNativeLyricsOverlay) {
      if (next) {
        window.ytmDesktop?.openLyricsOverlay?.();
        window.ytmDesktop?.setLyricsOverlayLocked?.(isLyricsOverlayLocked);
        pushLyricsSync(lyricsPayloadRef.current);
      } else {
        setIsLyricsOverlayLocked(false);
        window.ytmDesktop?.setLyricsOverlayLocked?.(false);
        window.ytmDesktop?.closeLyricsOverlay?.();
      }
    } else if (!next) {
      setIsLyricsOverlayLocked(false);
    }
  }, [hasNativeLyricsOverlay, isLyricsOverlayOpen, isLyricsOverlayLocked, pushLyricsSync]);

  const handleToggleLyricsOverlayLock = useCallback(() => {
    const next = !isLyricsOverlayLocked;
    setIsLyricsOverlayLocked(next);
    if (hasNativeLyricsOverlay) {
      window.ytmDesktop?.setLyricsOverlayLocked?.(next);
    }
  }, [hasNativeLyricsOverlay, isLyricsOverlayLocked]);

  // Always render inside a consistent Fragment so YouTubePlayerBridge NEVER unmounts when switching Normal <-> Mini Player
  return (
    <>
      {youtubeBridge}
      {!hasNativeLyricsOverlay && isLyricsOverlayOpen && (
        <InAppFloatingLyrics state={lyricsSyncPayload} onAction={handleLyricsOverlayAction} />
      )}
      {isMiniPlayer ? (
        <MiniPlayer
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={trackDuration}
          volume={volume}
          muted={muted}
          isLiked={currentTrack ? likedIds.includes(currentTrack.id) : false}
          onTogglePlay={handleTogglePlay}
          onNext={handleNext}
          onPrev={handlePrev}
          onSeek={handleSeek}
          onVolumeChange={(v) => {
            setMuted(false);
            setVolume(v);
          }}
          onToggleMute={() => setMuted((m) => !m)}
          onToggleLike={toggleLike}
          onRestoreWindow={() => setIsMiniPlayer(false)}
        />
      ) : (
        <div
          className={`min-h-screen w-full ${
            isMaximized
              ? 'h-screen flex flex-col bg-zinc-100 dark:bg-[#111113]'
              : 'min-h-screen flex items-center justify-center p-4 lg:p-6 bg-gradient-to-br from-zinc-300 via-zinc-200 to-zinc-300 dark:from-[#0a0a0d] dark:via-[#121318] dark:to-[#0a0a0c]'
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
        >

      {/* Unified App Shell (Spotify-style seamless outer frame + rounded panels) */}
      <div
        id="app-shell-frame"
        className={`relative flex flex-col overflow-hidden bg-[#eff0f3] dark:bg-black text-zinc-900 dark:text-zinc-100 ${
          isMaximized
            ? 'w-full h-screen'
            : 'w-full max-w-[1440px] h-[calc(100vh-3rem)] rounded-xl border border-black/15 dark:border-white/[0.12] shadow-2xl'
        }`}
      >
        <CorruptionTransitionOverlay
          theme={theme}
          accentColor={accentColor}
          layoutKey={`${currentNav.view}-${isNowPlayingOpen ? 'np' : 'main'}`}
          request={corruptionTransition}
          onComplete={handleCorruptionComplete}
        />
        <TitleBar
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          onSearchSubmit={handleSearchSubmit}
          canGoBack={historyIdx > 0}
          canGoForward={historyIdx < history.length - 1}
          onBack={goBack}
          onForward={goForward}
          onGoHome={() => {
            setIsNowPlayingOpen(false);
            navigateTo('home');
          }}
          onOpenBrowse={() => {
            setIsNowPlayingOpen(false);
            navigateTo('explore');
          }}
          isHomeActive={!isNowPlayingOpen && currentNav.view === 'home'}
          isExploreActive={!isNowPlayingOpen && currentNav.view === 'explore'}
          theme={theme}
          onSetTheme={handleSetTheme}
          isThemeLocked={isThemeLocked}
          accentColor={accentColor}
          onAccentColorChange={(hex) => setAccentColor(normalizeHexColor(hex))}
          isMaximized={isMaximized}
          onToggleMaximize={() => setIsMaximized((m) => !m)}
          onToggleMiniPlayer={() => setIsMiniPlayer(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          isNowPlayingOpen={isNowPlayingOpen}
          onCloseNowPlaying={() => setIsNowPlayingOpen(false)}
          user={user}
          authReady={authReady}
          isAuthBusy={isAuthBusy}
          hasYouTubeSync={hasYouTubeToken || Boolean(ytChannel)}
          isSyncingYouTube={isSyncingYouTube || isSyncingPublicChannel}
          ytChannelTitle={ytChannel?.title}
          ytChannelHandle={ytChannel?.customUrl}
          ytChannelAvatar={ytChannel?.avatar}
          onSignIn={() => void handleSignIn()}
          onSyncYouTube={() => void handleSyncYouTube()}
          onSyncPublicChannel={handleSyncPublicChannel}
          onSwitchYouTubeChannel={() => void handleSwitchYouTubeChannel()}
          onSignOut={() => void handleSignOut()}
          discordRpcStatus={discordRpcStatus.status}
          onOpenDiscordRpc={() => setDiscordRpcOpen(true)}
          onOpenStreamOverlay={() => setStreamOverlayOpen(true)}
          hasUpdateAvailable={updateCheckResult.status === 'update-available'}
          onOpenUpdater={() => {
            setUpdaterOpen(true);
            void checkForUpdates();
          }}
        />

        {/* Workspace Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden relative z-10 px-2 gap-2">
          <Sidebar
            activeView={currentNav.view}
            activePlaylistId={currentNav.playlistId}
            playlists={playlists}
            ytPlaylists={ytAccountPlaylists}
            likedCount={likedIds.length}
            ytLikedCount={ytLikedTracks.length}
            onSelectView={(view) => navigateTo(view)}
            onSelectPlaylist={(plId) => {
              if (plId === '__yt_liked__') {
                void openRemotePlaylist('__yt_liked__');
              } else {
                navigateTo('playlist', plId);
              }
            }}
            onSelectYtPlaylist={(pl) =>
              void openRemotePlaylist(pl.id, {
                name: pl.title,
                artist: ytChannel?.title || 'YouTube Account',
                artwork: pl.artwork,
              })
            }
            onOpenYouTubeSync={() => {
              setLibraryTab('youtube');
              navigateTo('library');
            }}
            onOpenNewPlaylist={() => setNewPlaylistOpen(true)}
            onImportLocalFiles={importLocalFiles}
          />

          {/* Main Content / Now Playing View */}
          {isNowPlayingOpen && currentTrack ? (
            <NowPlayingView
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              currentTime={currentTime}
              queue={queueTracks}
              contextTracks={nextFromContextTracks}
              contextLabel={contextLabel}
              autoplayTracks={autoplayTracks}
              relatedTracks={relatedTracks}
              activeTab={nowPlayingTab}
              showVideoStage={showVideoStage}
              isLoadingTrackMeta={isLoadingTrackMeta}
              onToggleVideoStage={setShowVideoStage}
              onChangeTab={setNowPlayingTab}
              onPlayTrack={(t) => playTrack(t)}
              onPlayFromQueue={playFromQueue}
              onPlayFromContext={playFromContext}
              onPlayFromAutoplay={playFromAutoplay}
              onRemoveFromQueue={(id) =>
                setQueueIds((prev) => prev.filter((qId) => qId !== id))
              }
              onClearQueue={() => {
                setQueueIds([]);
                showToast('String Diminished');
              }}
              onRemoveFromAutoplay={(id) =>
                setAutoplayIds((prev) => prev.filter((aId) => aId !== id))
              }
              onSeek={handleSeek}
              onRetryLyrics={handleRetryLyrics}
              isLyricsOverlayOpen={isLyricsOverlayOpen}
              onToggleLyricsOverlay={handleToggleLyricsOverlay}
              onOpenTrackContextMenu={(track, x, y) => openTrackContextMenu(track, x, y)}
              onClose={() => setIsNowPlayingOpen(false)}
            />
          ) : (
            <main className="corruption-panel flex-1 overflow-y-auto px-6 lg:px-10 py-7 space-y-10 rounded-xl border border-black/[0.06] dark:border-white/[0.04] bg-white dark:bg-[#121212]">
              {/* HOME VIEW */}
              {currentNav.view === 'home' && (
                <>
                  {/* Mood Filter Tabs */}
                  <section aria-label="Mood filters">
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {MOOD_TABS.map((mood) => {
                        const active = moodFilter === mood;
                        return (
                          <button
                            key={mood}
                            type="button"
                            onClick={() => setMoodFilter(mood)}
                            className={`px-3.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                              active
                                ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                                : 'bg-black/[0.04] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.08] dark:hover:bg-white/[0.1]'
                            }`}
                          >
                            {mood}
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Speed Dial Grid */}
                  <section>
                    <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
                      <div>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          {moodFilter === 'All' && recommendationBasis
                            ? recommendationBasis
                            : 'Live from YouTube Music'}
                        </p>
                        <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white mt-0.5">
                          Speed dial
                        </h1>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {moodFilter === 'All' && activeSimilarityFocus && (
                          <button
                            type="button"
                            onClick={() => handleClearTasteFeedback(activeSimilarityFocus.id)}
                            title="Reset similarity focus back to full taste profile"
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25 text-xs font-medium hover:bg-rose-500/15 transition-colors whitespace-nowrap"
                          >
                            <span className="max-w-[160px] truncate">
                              More like &ldquo;{activeSimilarityFocus.title}&rdquo;
                            </span>
                            <X size={12} />
                          </button>
                        )}
                        {moodFilter === 'All' && (
                          <button
                            type="button"
                            disabled={isRefreshingRecommendations}
                            onClick={() => setRecommendationRefreshNonce((n) => n + 1)}
                            title="Refresh personalized recommendations"
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/10 dark:border-white/[0.1] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] disabled:opacity-50 transition-colors whitespace-nowrap"
                          >
                            <RefreshCw size={12} className={isRefreshingRecommendations ? 'animate-spin' : ''} />
                            <span>Refresh picks</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={homeDisplayTracks.length === 0}
                          onClick={() => {
                            if (homeDisplayTracks.length === 0) return;
                            const [first, ...rest] = homeDisplayTracks;
                            playTrack(first);
                            if (rest.length > 0) {
                              setQueueIds(rest.map((t) => t.id));
                            }
                          }}
                          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-black/10 dark:border-white/[0.1] text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap"
                        >
                          <Play size={13} fill="currentColor" />
                          <span>Play mix</span>
                        </button>
                      </div>
                    </div>

                    {isLoadingHome ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                        {Array.from({ length: 6 }).map((_, idx) => (
                          <div key={idx} className="space-y-2">
                            <div className="aspect-square rounded-lg bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
                            <div className="h-3.5 w-3/4 rounded bg-black/[0.06] dark:bg-white/[0.06] animate-pulse" />
                            <div className="h-3 w-1/2 rounded bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                        {homeDisplayTracks.slice(0, 6).map((track) => {
                          const isCurrent = currentTrackId === track.id;
                          return (
                            <button
                              key={track.id}
                              type="button"
                              onClick={() => playTrack(track)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                openTrackContextMenu(track, e.clientX, e.clientY);
                              }}
                              className="group text-left focus-visible:outline-2 focus-visible:outline-rose-500 rounded-lg"
                            >
                              <div className="relative aspect-square w-full rounded-lg overflow-hidden border border-black/10 dark:border-white/[0.08] mb-2.5 bg-zinc-900">
                                <AlbumArtwork
                                  src={track.artwork}
                                  alt={`${track.album} artwork`}
                                  size="lg"
                                  className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                                />
                                <span
                                  className={`absolute right-2.5 bottom-2.5 w-9 h-9 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-lg transition-all duration-150 ${
                                    isCurrent && isPlaying
                                      ? 'opacity-100 translate-y-0'
                                      : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
                                  }`}
                                >
                                  <Play size={15} fill="currentColor" className="ml-0.5" />
                                </span>
                              </div>
                              <p
                                className={`text-[13.5px] font-semibold truncate ${
                                  isCurrent ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'
                                }`}
                              >
                                {track.title}
                              </p>
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                                {track.artist} · {track.album}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* Quick Picks Two-Column Track List */}
                  <section>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="font-display text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
                        Quick picks
                      </h2>
                      <button
                        type="button"
                        disabled={homeDisplayTracks.length === 0}
                        onClick={() => {
                          if (homeDisplayTracks.length === 0) return;
                          const [first, ...rest] = homeDisplayTracks;
                          playTrack(first);
                          if (rest.length > 0) {
                            setQueueIds(rest.map((t) => t.id));
                          }
                        }}
                        className="text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white px-3 py-1.5 rounded-lg border border-black/10 dark:border-white/[0.1] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap"
                      >
                        Play all
                      </button>
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-6 gap-y-1">
                      {homeDisplayTracks.slice(0, 8).map((track) => (
                        <TrackRow
                          key={track.id}
                          track={track}
                          isCurrent={currentTrackId === track.id}
                          isPlaying={isPlaying}
                          isLiked={likedIds.includes(track.id)}
                          tasteFeedback={tasteFeedback[track.id]?.feedback}
                          onPlayToggle={(t) => playTrack(t)}
                          onToggleLike={toggleLike}
                          onOpenContextMenu={openTrackContextMenu}
                        />
                      ))}
                    </div>
                  </section>

                  {/* Live YT Music Home Sections (if fetched) */}
                  {ytmHomeSections.slice(0, 2).map((section) => (
                    <section key={section.title} className="pb-2">
                      <h2 className="font-display text-xl font-bold tracking-tight text-zinc-950 dark:text-white mb-4">
                        {section.title}
                      </h2>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                        {section.contents
                          .filter(
                            (item) =>
                              !item.videoId ||
                              (!tasteSummary.notInterestedIdSet.has(item.videoId) &&
                                !tasteSummary.notInterestedIdSet.has(`yt-${item.videoId}`))
                          )
                          .slice(0, 4)
                          .map((item, idx) => (
                          <button
                            key={`${item.id}-${idx}`}
                            type="button"
                            onClick={() => {
                              if (item.playlistId) {
                                void openRemotePlaylist(item.playlistId, {
                                  name: item.name,
                                  artist: item.artist,
                                  artwork: item.artwork,
                                });
                              } else if (item.videoId) {
                                const t = normalizeApiTrack({
                                  youtubeId: item.videoId,
                                  title: item.name,
                                  artist: item.artist,
                                  artwork: item.artwork,
                                });
                                mergeTracks([t]);
                                playTrack(t);
                              }
                            }}
                            onContextMenu={(e) => {
                              if (!item.videoId) return;
                              e.preventDefault();
                              e.stopPropagation();
                              const t = normalizeApiTrack({
                                youtubeId: item.videoId,
                                title: item.name,
                                artist: item.artist,
                                artwork: item.artwork,
                              });
                              mergeTracks([t]);
                              openTrackContextMenu(t, e.clientX, e.clientY);
                            }}
                            className="group text-left rounded-lg focus-visible:outline-2 focus-visible:outline-rose-500"
                          >
                            <div className="relative aspect-square w-full rounded-lg overflow-hidden border border-black/10 dark:border-white/[0.08] mb-2.5 bg-zinc-900">
                              <AlbumArtwork
                                src={item.artwork}
                                alt={item.name}
                                size="lg"
                                className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                              />
                              <span className="absolute right-3 bottom-3 w-10 h-10 rounded-full bg-zinc-950/85 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                                <Play size={16} fill="currentColor" className="ml-0.5" />
                              </span>
                            </div>
                            <p className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {item.name}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                              {item.artist}
                            </p>
                          </button>
                        ))}
                      </div>
                    </section>
                  ))}

                  {/* Taste-Matched Recommended Playlists */}
                  {ytmRecommendedPlaylists.length > 0 && (
                    <section className="pb-2">
                      <div className="mb-4">
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          {recommendationBasis || 'Adapted to your listening & playlists'}
                        </p>
                        <h2 className="font-display text-xl font-bold tracking-tight text-zinc-950 dark:text-white mt-0.5">
                          Recommended playlists for you
                        </h2>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                        {ytmRecommendedPlaylists.slice(0, 4).map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() =>
                              void openRemotePlaylist(pl.playlistId, {
                                name: pl.name,
                                artist: pl.artist,
                                artwork: pl.artwork,
                              })
                            }
                            className="group text-left rounded-lg focus-visible:outline-2 focus-visible:outline-rose-500"
                          >
                            <div className="relative aspect-square w-full rounded-lg overflow-hidden border border-black/10 dark:border-white/[0.08] mb-2.5 bg-zinc-900">
                              <AlbumArtwork
                                src={pl.artwork}
                                alt={pl.name}
                                size="lg"
                                className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                              />
                              <span className="absolute right-3 bottom-3 w-10 h-10 rounded-full bg-zinc-950/85 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                                <Play size={16} fill="currentColor" className="ml-0.5" />
                              </span>
                            </div>
                            <p className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {pl.name}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                              {pl.artist}
                            </p>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Synced YouTube & Custom Playlists */}
                  {(ytAccountPlaylists.length > 0 || playlists.length > 0) && (
                    <section className="pb-4">
                      <h2 className="font-display text-xl font-bold tracking-tight text-zinc-950 dark:text-white mb-4">
                        Your YouTube &amp; custom playlists
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                        {ytAccountPlaylists.slice(0, 4).map((pl) => (
                          <button
                            key={`home-yt-${pl.id}`}
                            type="button"
                            onClick={() =>
                              void openRemotePlaylist(pl.id, {
                                name: pl.title,
                                artist: ytChannel?.title || 'YouTube Account',
                                artwork: pl.artwork,
                              })
                            }
                            className="group text-left rounded-lg focus-visible:outline-2 focus-visible:outline-rose-500"
                          >
                            <div className="relative aspect-square w-full rounded-lg overflow-hidden border border-black/10 dark:border-white/[0.08] mb-3 bg-zinc-900">
                              <AlbumArtwork
                                src={pl.artwork}
                                alt={pl.title}
                                size="lg"
                                className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                              />
                              <span className="absolute right-3 bottom-3 w-10 h-10 rounded-full bg-zinc-950/85 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                                <Play size={16} fill="currentColor" className="ml-0.5" />
                              </span>
                            </div>
                            <p className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {pl.title}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-1">
                              YouTube · {pl.itemCount > 0 ? `${pl.itemCount} items` : pl.privacyStatus}
                            </p>
                          </button>
                        ))}
                        {playlists.slice(0, Math.max(0, 4 - ytAccountPlaylists.length)).map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => navigateTo('playlist', pl.id)}
                            className="group text-left rounded-lg focus-visible:outline-2 focus-visible:outline-rose-500"
                          >
                            <div className="relative aspect-square w-full rounded-lg overflow-hidden border border-black/10 dark:border-white/[0.08] mb-3 bg-zinc-900">
                              <AlbumArtwork
                                src={pl.artwork}
                                alt={pl.name}
                                size="lg"
                                className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                              />
                              <span className="absolute right-3 bottom-3 w-10 h-10 rounded-full bg-zinc-950/85 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                                <Play size={16} fill="currentColor" className="ml-0.5" />
                              </span>
                            </div>
                            <p className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {pl.name}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 mt-1">
                              {pl.trackIds.length} tracks · {pl.description}
                            </p>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}

              {/* EXPLORE VIEW */}
              {currentNav.view === 'explore' && (
                <>
                  <div>
                    <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
                      Explore
                    </h1>
                    <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                      Live YouTube Music feeds, charts, and direct link streaming.
                    </p>
                  </div>

                  {/* Direct YouTube URL Stream Strip */}
                  <section className="rounded-xl border border-black/10 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#1a1a1e] p-5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-lg bg-rose-600/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                          <Youtube size={20} />
                        </div>
                        <div>
                          <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-white">
                            Stream any YouTube or YT Music URL
                          </h2>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                            Paste a watch link from youtube.com or music.youtube.com to add it to your session queue.
                          </p>
                        </div>
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (addYouTubeUrl(youtubeInput)) {
                            setYoutubeInput('');
                          }
                        }}
                        className="flex items-center gap-2 w-full md:w-auto"
                      >
                        <div className="relative flex-1 md:w-72">
                          <Link2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                          <input
                            type="url"
                            value={youtubeInput}
                            onChange={(e) => setYoutubeInput(e.target.value)}
                            placeholder="https://music.youtube.com/watch?v=..."
                            aria-label="Paste YouTube URL"
                            className="w-full h-9 pl-8 pr-3 rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-[#121215] text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-rose-500"
                          />
                        </div>
                        <button
                          type="submit"
                          className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                        >
                          Stream URL
                        </button>
                      </form>
                    </div>
                  </section>

                  {/* Top Songs Table */}
                  <section className="pb-4">
                    <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white mb-3">
                      Top tracks
                    </h2>
                    <div className="border border-black/10 dark:border-white/[0.08] rounded-xl overflow-hidden">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-black/[0.07] dark:border-white/[0.07] text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400 bg-black/[0.02] dark:bg-white/[0.02]">
                            <th className="py-2.5 px-4 w-12">#</th>
                            <th className="py-2.5 px-3">Title</th>
                            <th className="py-2.5 px-3 hidden sm:table-cell">Artist</th>
                            <th className="py-2.5 px-3 hidden md:table-cell">Source</th>
                            <th className="py-2.5 px-4 text-right w-20">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.05] text-[13px]">
                          {homeDisplayTracks.slice(0, 10).map((track, idx) => {
                            const active = track.id === currentTrackId;
                            return (
                              <tr
                                key={track.id}
                                onClick={() => playTrack(track)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openTrackContextMenu(track, e.clientX, e.clientY);
                                }}
                                className={`cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-rose-500/[0.08] text-rose-600 dark:text-rose-400'
                                    : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                                }`}
                              >
                                <td className="py-2.5 px-4 font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                                  {idx + 1}
                                </td>
                                <td className="py-2.5 px-3 font-medium">
                                  <div className="flex items-center gap-3">
                                    <AlbumArtwork
                                      src={track.artwork}
                                      alt={track.album}
                                      size="xs"
                                      className="w-8 h-8 rounded shrink-0"
                                    />
                                    <span className="truncate">{track.title}</span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-zinc-500 dark:text-zinc-400 hidden sm:table-cell truncate">
                                  {track.artist}
                                </td>
                                <td className="py-2.5 px-3 text-zinc-500 dark:text-zinc-400 hidden md:table-cell">
                                  {track.genre}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                                  {formatTime(track.duration)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              )}

              {/* LIBRARY VIEW */}
              {currentNav.view === 'library' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
                        Library
                      </h1>
                      <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                        {user || ytChannel
                          ? `Synced to ${getSafeAccountLabel(user, ytChannel)} · Playlists, liked tracks, and listening history.`
                          : 'Playlists, liked tracks, local Windows 11 audio files, and listening history.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!user && authReady ? (
                        <button
                          type="button"
                          onClick={() => void handleSignIn()}
                          disabled={isAuthBusy}
                          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-black/10 dark:border-white/15 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors whitespace-nowrap"
                        >
                          <LogIn size={14} />
                          <span>{isAuthBusy ? 'Signing in...' : 'Sign in to sync'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSyncYouTube()}
                          disabled={isSyncingYouTube || isAuthBusy}
                          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-black/10 dark:border-white/15 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] disabled:opacity-50 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors whitespace-nowrap"
                        >
                          <RefreshCw size={14} className={isSyncingYouTube ? 'animate-spin' : ''} />
                          <span>
                            {isSyncingYouTube
                              ? 'Syncing...'
                              : hasYouTubeToken
                                ? 'Refresh YouTube'
                                : 'Sync YouTube Playlists'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNewPlaylistOpen(true)}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Plus size={14} />
                        <span>New playlist</span>
                      </button>
                    </div>
                  </div>

                  {/* Library Sub-Tabs */}
                  <div className="flex items-center gap-2 border-b border-black/10 dark:border-white/[0.08] pb-3 overflow-x-auto">
                    {(
                      [
                        { id: 'playlists', label: `Playlists (${playlists.length + ytAccountPlaylists.length})` },
                        { id: 'youtube', label: `YouTube Account (${ytAccountPlaylists.length})` },
                        { id: 'liked', label: `Liked Music (${likedTracks.length})` },
                        { id: 'local', label: `Local Files (${localTracks.length})` },
                        { id: 'recent', label: `Recently Played (${recentTracks.length})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setLibraryTab(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          libraryTab === tab.id
                            ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                            : 'text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.05] dark:hover:bg-white/[0.06]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {libraryTab === 'playlists' && (
                    <div className="space-y-8">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                        <button
                          type="button"
                          onClick={() => navigateTo('playlist', '__liked__')}
                          className="group text-left"
                        >
                          <div className="aspect-square rounded-lg border border-black/10 dark:border-white/[0.08] bg-gradient-to-br from-rose-700 to-zinc-900 flex items-center justify-center mb-2.5 text-white">
                            <Heart size={44} fill="currentColor" className="opacity-90 group-hover:scale-105 transition-transform" />
                          </div>
                          <p className="font-display text-sm font-semibold text-zinc-900 dark:text-white">
                            Liked music
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                            Auto playlist · {likedTracks.length} songs
                          </p>
                        </button>

                        {playlists.map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => navigateTo('playlist', pl.id)}
                            className="group text-left"
                          >
                            <div className="aspect-square rounded-lg overflow-hidden border border-black/10 dark:border-white/[0.08] mb-2.5">
                              <AlbumArtwork
                                src={pl.artwork}
                                alt={pl.name}
                                size="lg"
                                className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                              />
                            </div>
                            <p className="font-display text-sm font-semibold text-zinc-900 dark:text-white truncate">
                              {pl.name}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                              Playlist · {pl.trackIds.length} songs
                            </p>
                          </button>
                        ))}
                      </div>

                      {ytAccountPlaylists.length > 0 && (
                        <div>
                          <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white mb-3">
                            Synced from your YouTube account
                          </h2>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                            {ytAccountPlaylists.map((pl) => (
                              <button
                                key={pl.id}
                                type="button"
                                onClick={() =>
                                  void openRemotePlaylist(pl.id, {
                                    name: pl.title,
                                    artist: 'YouTube Account',
                                    artwork: pl.artwork,
                                  })
                                }
                                className="group text-left"
                              >
                                <div className="relative aspect-square rounded-lg overflow-hidden border border-black/10 dark:border-white/[0.08] mb-2.5 bg-zinc-900">
                                  <AlbumArtwork
                                    src={pl.artwork}
                                    alt={pl.title}
                                    size="lg"
                                    className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                                  />
                                  <span className="absolute left-2.5 top-2.5 px-2 py-0.5 rounded bg-black/75 text-[10px] font-medium text-white uppercase tracking-wide">
                                    {pl.privacyStatus}
                                  </span>
                                </div>
                                <p className="font-display text-sm font-semibold text-zinc-900 dark:text-white truncate">
                                  {pl.title}
                                </p>
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                                  YouTube · {pl.itemCount} items
                                </p>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {libraryTab === 'youtube' && (
                    <div className="space-y-6">
                      {/* Connected Channel Header + Switch Channel + Direct URL Import */}
                      <div className="p-4 rounded-xl border border-black/10 dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          {ytChannel?.avatar ? (
                            <img
                              src={ytChannel.avatar}
                              alt={ytChannel.title}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-full object-cover border border-black/10 dark:border-white/15 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-rose-600/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                              <Youtube size={20} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-display text-sm font-semibold text-zinc-900 dark:text-white truncate">
                              {ytChannel
                                ? `${ytChannel.title}${ytChannel.customUrl ? ` (${ytChannel.customUrl})` : ''}`
                                : user
                                  ? 'Connect a YouTube Channel / Brand Account'
                                  : 'Sign in with your YouTube Account'}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {ytDataApiConnected && ytChannel
                                ? 'Authorized with YouTube Data API (youtube.readonly).'
                                : ytChannel
                                  ? 'Synced via YouTube Channel — profile name, avatar, and public playlists active.'
                                  : 'Link your YouTube @handle instantly below, or sign in with a Brand Account.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleSyncYouTube()}
                            disabled={isSyncingYouTube || isSyncingPublicChannel || isAuthBusy}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <RefreshCw
                              size={13}
                              className={isSyncingYouTube || isSyncingPublicChannel ? 'animate-spin' : ''}
                            />
                            <span>
                              {isSyncingYouTube || isSyncingPublicChannel
                                ? 'Syncing...'
                                : hasYouTubeToken || ytChannel
                                  ? 'Refresh Playlists'
                                  : 'Connect YouTube'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleSwitchYouTubeChannel()}
                            disabled={isSyncingYouTube || isSyncingPublicChannel || isAuthBusy}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-black/10 dark:border-white/15 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] disabled:opacity-50 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors whitespace-nowrap"
                          >
                            <LogIn size={13} />
                            <span>Switch YouTube Channel</span>
                          </button>
                        </div>
                      </div>

                      {ytSyncError && (
                        <div className="p-3.5 rounded-lg border border-rose-500/30 bg-rose-500/[0.07] text-xs text-rose-600 dark:text-rose-400 leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <span>
                            {ytSyncError}
                            {ytSyncErrorReason === 'accessNotConfigured'
                              ? ' Atau gunakan input @handle channel YouTube di bawah untuk sync langsung tanpa Cloud Console.'
                              : ''}
                          </span>
                          {ytSyncErrorReason === 'accessNotConfigured' && (
                            <a
                              href={YOUTUBE_DATA_API_ENABLE_URL}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold shrink-0 transition-colors"
                            >
                              <span>Enable YouTube Data API v3</span>
                              <ExternalLink size={12} />
                            </a>
                          )}
                        </div>
                      )}

                      {/* Direct YouTube @handle / Channel URL Sync (works without Data API v3) */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleSyncPublicChannel(ytChannelHandleInput);
                          }}
                          className="flex flex-col sm:flex-row gap-2"
                        >
                          <input
                            type="text"
                            value={ytChannelHandleInput}
                            onChange={(e) => setYtChannelHandleInput(e.target.value)}
                            placeholder="Sync via YouTube @handle or channel URL (e.g. @namachannel)"
                            aria-label="Sync via YouTube handle or channel URL"
                            className="flex-1 h-9 px-3 rounded-lg border border-black/10 dark:border-white/15 bg-black/[0.03] dark:bg-white/[0.05] text-xs text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
                          />
                          <button
                            type="submit"
                            disabled={isSyncingPublicChannel || !ytChannelHandleInput.trim()}
                            className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            {isSyncingPublicChannel ? 'Syncing...' : 'Sync @handle'}
                          </button>
                        </form>

                        {/* Direct YT Music Playlist URL / ID Importer */}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleImportYouTubePlaylist(ytPlaylistUrlInput);
                          }}
                          className="flex flex-col sm:flex-row gap-2"
                        >
                          <input
                            type="text"
                            value={ytPlaylistUrlInput}
                            onChange={(e) => setYtPlaylistUrlInput(e.target.value)}
                            placeholder="Paste YT Music / YouTube playlist link (?list=...)"
                            aria-label="Paste YouTube or YT Music playlist link"
                            className="flex-1 h-9 px-3 rounded-lg border border-black/10 dark:border-white/15 bg-black/[0.03] dark:bg-white/[0.05] text-xs text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
                          />
                          <button
                            type="submit"
                            disabled={isImportingYtPlaylist || !ytPlaylistUrlInput.trim()}
                            className="h-9 px-4 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 text-xs font-semibold transition-opacity whitespace-nowrap"
                          >
                            {isImportingYtPlaylist ? 'Importing...' : 'Import Playlist URL'}
                          </button>
                        </form>
                      </div>

                      {(hasYouTubeToken || Boolean(ytChannel) || ytAccountPlaylists.length > 0 || ytLikedTracks.length > 0) && (
                        <>
                          <div>
                            <div className="flex items-center justify-between mb-3">
                              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                                Your YouTube Playlists ({ytAccountPlaylists.length})
                              </h2>
                            </div>
                            {ytAccountPlaylists.length === 0 ? (
                              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                No playlists found on this YouTube channel. If your playlists are on a Brand Account, click Switch YouTube Channel above, or paste a playlist link directly.
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                                {ytAccountPlaylists.map((pl) => (
                                  <button
                                    key={pl.id}
                                    type="button"
                                    onClick={() =>
                                      void openRemotePlaylist(pl.id, {
                                        name: pl.title,
                                        artist: ytChannel?.title || 'YouTube Account',
                                        artwork: pl.artwork,
                                      })
                                    }
                                    className="group text-left"
                                  >
                                    <div className="relative aspect-square rounded-lg overflow-hidden border border-black/10 dark:border-white/[0.08] mb-2.5 bg-zinc-900">
                                      <AlbumArtwork
                                        src={pl.artwork}
                                        alt={pl.title}
                                        size="lg"
                                        className="w-full h-full group-hover:scale-[1.03] transition-transform duration-200"
                                      />
                                      <span className="absolute left-2.5 top-2.5 px-2 py-0.5 rounded bg-black/75 text-[10px] font-medium text-white uppercase tracking-wide">
                                        {pl.privacyStatus}
                                      </span>
                                    </div>
                                    <p className="font-display text-sm font-semibold text-zinc-900 dark:text-white truncate">
                                      {pl.title}
                                    </p>
                                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                                      YouTube · {pl.itemCount} items
                                    </p>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-3">
                              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                                YouTube Liked Music ({ytLikedTracks.length})
                              </h2>
                              {ytLikedTracks.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    playTrack(ytLikedTracks[0], ytLikedTracks, 'YouTube Liked Music')
                                  }
                                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                                >
                                  <Play size={12} fill="currentColor" />
                                  <span>Play all</span>
                                </button>
                              )}
                            </div>
                            {ytLikedTracks.length === 0 ? (
                              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                No liked tracks returned by your YouTube account.
                              </p>
                            ) : (
                              <div className="space-y-1">
                                {ytLikedTracks.map((track, idx) => (
                                  <TrackRow
                                    key={track.id}
                                    track={track}
                                    index={idx}
                                    isCurrent={currentTrackId === track.id}
                                    isPlaying={isPlaying}
                                    isLiked={likedIds.includes(track.id)}
                                    tasteFeedback={tasteFeedback[track.id]?.feedback}
                                    onPlayToggle={(t) =>
                                      playTrack(t, ytLikedTracks, 'YouTube Liked Music')
                                    }
                                    onToggleLike={toggleLike}
                                    onOpenContextMenu={openTrackContextMenu}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {libraryTab === 'liked' && (
                    <div className="space-y-1">
                      {likedTracks.length === 0 ? (
                        <div className="py-12 text-center border border-dashed border-black/15 dark:border-white/15 rounded-xl">
                          <p className="text-sm text-zinc-500 dark:text-zinc-400">
                            Songs you like will appear here.
                          </p>
                        </div>
                      ) : (
                        likedTracks.map((track, idx) => (
                          <TrackRow
                            key={track.id}
                            track={track}
                            index={idx}
                            isCurrent={currentTrackId === track.id}
                            isPlaying={isPlaying}
                            isLiked={true}
                            tasteFeedback={tasteFeedback[track.id]?.feedback}
                            onPlayToggle={(t) => playTrack(t, likedTracks, 'Liked music')}
                            onToggleLike={toggleLike}
                            onOpenContextMenu={openTrackContextMenu}
                          />
                        ))
                      )}
                    </div>
                  )}

                  {libraryTab === 'local' && (
                    <div>
                      {localTracks.length === 0 ? (
                        <div className="py-14 px-6 text-center border border-dashed border-black/15 dark:border-white/15 rounded-xl space-y-3">
                          <Upload size={28} className="mx-auto text-zinc-400" />
                          <div>
                            <p className="font-display text-sm font-semibold text-zinc-900 dark:text-white">
                              No local Windows audio files loaded yet
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                              Drag and drop .mp3, .wav, .flac, or .m4a files anywhere onto this window, or use Open Local Audio in the sidebar.
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {localTracks.map((track, idx) => (
                            <TrackRow
                              key={track.id}
                              track={track}
                              index={idx}
                              isCurrent={currentTrackId === track.id}
                              isPlaying={isPlaying}
                              isLiked={likedIds.includes(track.id)}
                              tasteFeedback={tasteFeedback[track.id]?.feedback}
                              onPlayToggle={(t) => playTrack(t, localTracks, 'Local Files')}
                              onToggleLike={toggleLike}
                              onOpenContextMenu={openTrackContextMenu}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {libraryTab === 'recent' && (
                    <div className="space-y-1">
                      {recentTracks.length === 0 ? (
                        <div className="py-12 text-center border border-dashed border-black/15 dark:border-white/15 rounded-xl">
                          <p className="text-sm text-zinc-500 dark:text-zinc-400">
                            Tracks you listen to will show up here.
                          </p>
                        </div>
                      ) : (
                        recentTracks.map((track, idx) => (
                          <TrackRow
                            key={`${track.id}-${idx}`}
                            track={track}
                            index={idx}
                            isCurrent={currentTrackId === track.id}
                            isPlaying={isPlaying}
                            isLiked={likedIds.includes(track.id)}
                            tasteFeedback={tasteFeedback[track.id]?.feedback}
                            onPlayToggle={(t) => playTrack(t)}
                            onToggleLike={toggleLike}
                            onOpenContextMenu={openTrackContextMenu}
                          />
                        ))
                      )}
                    </div>
                  )}
                </>
              )}

              {/* PLAYLIST VIEW */}
              {currentNav.view === 'playlist' && activePlaylist && (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-end gap-6 pb-6 border-b border-black/10 dark:border-white/[0.08]">
                    <div className="w-44 h-44 rounded-xl overflow-hidden border border-black/10 dark:border-white/10 shadow-lg shrink-0">
                      <AlbumArtwork
                        src={activePlaylist.artwork}
                        alt={activePlaylist.name}
                        size="xl"
                        className="w-full h-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-3">
                      <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        {activePlaylist.isCustom ? 'Custom playlist' : 'YouTube Music playlist'}
                      </p>
                      <h1 className="font-display text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
                        {activePlaylist.name}
                      </h1>
                      <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
                        {activePlaylist.description}
                      </p>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {activePlaylistTracks.length} songs ·{' '}
                        {formatTime(
                          activePlaylistTracks.reduce((sum, t) => sum + t.duration, 0)
                        )}{' '}
                        total
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={activePlaylistTracks.length === 0}
                          onClick={() =>
                            activePlaylistTracks[0] &&
                            playTrack(activePlaylistTracks[0], activePlaylistTracks, activePlaylist.name)
                          }
                          className="flex items-center gap-2 px-5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          <Play size={14} fill="currentColor" />
                          <span>Play all</span>
                        </button>

                        <button
                          type="button"
                          disabled={activePlaylistTracks.length === 0}
                          onClick={() => {
                            if (activePlaylistTracks.length === 0) return;
                            const shuffled = [...activePlaylistTracks].sort(() => Math.random() - 0.5);
                            setShuffle(true);
                            playTrack(shuffled[0], shuffled, activePlaylist.name);
                          }}
                          className="flex items-center gap-2 px-4 py-2 rounded-lg border border-black/10 dark:border-white/15 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] disabled:opacity-40 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors whitespace-nowrap"
                        >
                          <Shuffle size={14} />
                          <span>Shuffle</span>
                        </button>

                        {activePlaylist.isCustom && (
                          <button
                            type="button"
                            onClick={() => deletePlaylist(activePlaylist.id)}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors whitespace-nowrap"
                          >
                            <Trash2 size={14} />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {isLoadingPlaylist ? (
                    <div className="space-y-2 py-2">
                      {Array.from({ length: 6 }).map((_, idx) => (
                        <div key={idx} className="h-14 rounded-lg bg-black/[0.05] dark:bg-white/[0.05] animate-pulse" />
                      ))}
                    </div>
                  ) : activePlaylistTracks.length === 0 ? (
                    <div className="py-12 text-center border border-dashed border-black/15 dark:border-white/15 rounded-xl space-y-2">
                      <Disc3 size={28} className="mx-auto text-zinc-400" />
                      <p className="text-sm text-zinc-500 dark:text-zinc-400">
                        This playlist is empty. Open any song&apos;s menu (···) to add tracks here.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {activePlaylistTracks.map((track, idx) => (
                        <TrackRow
                          key={`${track.id}-${idx}`}
                          track={track}
                          index={idx}
                          isCurrent={currentTrackId === track.id}
                          isPlaying={isPlaying}
                          isLiked={likedIds.includes(track.id)}
                          tasteFeedback={tasteFeedback[track.id]?.feedback}
                          onPlayToggle={(t) =>
                            playTrack(t, activePlaylistTracks, activePlaylist.name)
                          }
                          onToggleLike={toggleLike}
                          onOpenContextMenu={openTrackContextMenu}
                          onRemoveFromPlaylist={
                            activePlaylist.isCustom
                              ? (trackId) => removeFromPlaylist(trackId, activePlaylist.id)
                              : undefined
                          }
                        />
                      ))}
                    </div>
                  )}
                </>
              )}

              {/* SEARCH VIEW */}
              {currentNav.view === 'search' && (
                <>
                  <div>
                    <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
                      Search results for &ldquo;{searchQuery}&rdquo;
                    </h1>
                    <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">
                      {isSearchingYtm
                        ? 'Fetching live catalog from YouTube Music...'
                        : `${ytmSearchSongs.length + localOfflineResults.length} tracks found`}
                    </p>
                  </div>

                  {extractYouTubeVideoId(searchQuery) && (
                    <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/[0.06] flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <Youtube size={20} className="text-rose-600 dark:text-rose-400" />
                        <div>
                          <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                            YouTube link detected
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            Press Enter or click Stream Now to play video ID {extractYouTubeVideoId(searchQuery)}.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          addYouTubeUrl(searchQuery);
                          setSearchQuery('');
                        }}
                        className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold whitespace-nowrap"
                      >
                        Stream Now
                      </button>
                    </div>
                  )}

                  {isSearchingYtm ? (
                    <div className="space-y-2 py-2">
                      {Array.from({ length: 6 }).map((_, idx) => (
                        <div key={idx} className="h-14 rounded-lg bg-black/[0.05] dark:bg-white/[0.05] animate-pulse" />
                      ))}
                    </div>
                  ) : (
                    <>
                      {ytmSearchSongs.length > 0 && (
                        <section className="space-y-2">
                          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                            Songs on YouTube Music
                          </h2>
                          <div className="space-y-1">
                            {ytmSearchSongs.map((track, idx) => (
                              <TrackRow
                                key={track.id}
                                track={track}
                                index={idx}
                                isCurrent={currentTrackId === track.id}
                                isPlaying={isPlaying}
                                isLiked={likedIds.includes(track.id)}
                                tasteFeedback={tasteFeedback[track.id]?.feedback}
                                onPlayToggle={(t) => playTrack(t)}
                                onToggleLike={toggleLike}
                                onOpenContextMenu={openTrackContextMenu}
                              />
                            ))}
                          </div>
                        </section>
                      )}

                      {ytmSearchPlaylists.length > 0 && (
                        <section className="space-y-3 pt-2">
                          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                            YT Music Playlists
                          </h2>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                            {ytmSearchPlaylists.slice(0, 4).map((pl) => (
                              <button
                                key={pl.id}
                                type="button"
                                onClick={() =>
                                  void openRemotePlaylist(pl.playlistId, {
                                    name: pl.name,
                                    artist: pl.artist,
                                    artwork: pl.artwork,
                                  })
                                }
                                className="group text-left"
                              >
                                <div className="aspect-square rounded-lg overflow-hidden border border-black/10 dark:border-white/10 mb-2">
                                  <AlbumArtwork
                                    src={pl.artwork}
                                    alt={pl.name}
                                    size="lg"
                                    className="w-full h-full group-hover:scale-[1.03] transition-transform"
                                  />
                                </div>
                                <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                                  {pl.name}
                                </p>
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                                  {pl.artist}
                                </p>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}

                      {localOfflineResults.length > 0 && (
                        <section className="space-y-2 pt-2">
                          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                            Local & Offline Tracks
                          </h2>
                          <div className="space-y-1">
                            {localOfflineResults.map((track, idx) => (
                              <TrackRow
                                key={track.id}
                                track={track}
                                index={idx}
                                isCurrent={currentTrackId === track.id}
                                isPlaying={isPlaying}
                                isLiked={likedIds.includes(track.id)}
                                tasteFeedback={tasteFeedback[track.id]?.feedback}
                                onPlayToggle={(t) => playTrack(t)}
                                onToggleLike={toggleLike}
                                onOpenContextMenu={openTrackContextMenu}
                              />
                            ))}
                          </div>
                        </section>
                      )}

                      {ytmSearchSongs.length === 0 &&
                        ytmSearchPlaylists.length === 0 &&
                        localOfflineResults.length === 0 && (
                          <div className="py-12 text-center border border-dashed border-black/15 dark:border-white/15 rounded-xl">
                            <p className="text-sm text-zinc-500 dark:text-zinc-400">
                              No tracks matched &ldquo;{searchQuery}&rdquo;. Try another song, artist, or paste a YouTube URL.
                            </p>
                          </div>
                        )}
                    </>
                  )}
                </>
              )}
            </main>
          )}

          {/* Drag & Drop Audio Overlay */}
          {isDraggingFile && (
            <div className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center pointer-events-none">
              <div className="px-8 py-6 rounded-xl border border-white/20 bg-[#1e1e22] text-white text-center space-y-2 shadow-2xl">
                <Upload size={28} className="mx-auto text-rose-500" />
                <p className="font-display text-base font-semibold">Drop audio files to play</p>
                <p className="text-xs text-zinc-400">MP3, WAV, OGG, FLAC, and M4A supported</p>
              </div>
            </div>
          )}
        </div>

        {/* Persistent Bottom Player Bar */}
        <PlayerBar
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={trackDuration}
          volume={volume}
          muted={muted}
          shuffle={shuffle}
          repeatMode={repeatMode}
          isLiked={currentTrack ? likedIds.includes(currentTrack.id) : false}
          isNowPlayingOpen={isNowPlayingOpen}
          isLyricsOverlayOpen={isLyricsOverlayOpen}
          isLyricsOverlayLocked={isLyricsOverlayLocked}
          eqBands={eqBands}
          eqPreset={eqPreset}
          crossfadeSeconds={crossfadeSeconds}
          onTogglePlay={handleTogglePlay}
          onNext={handleNext}
          onPrev={handlePrev}
          onSeek={handleSeek}
          onVolumeChange={(v) => {
            setMuted(false);
            setVolume(v);
          }}
          onToggleMute={() => setMuted((m) => !m)}
          onToggleShuffle={() => setShuffle((s) => !s)}
          onCycleRepeat={() =>
            setRepeatMode((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))
          }
          onToggleLike={toggleLike}
          onToggleNowPlaying={() => setIsNowPlayingOpen((o) => !o)}
          onToggleLyricsOverlay={handleToggleLyricsOverlay}
          onToggleLyricsOverlayLock={handleToggleLyricsOverlayLock}
          onToggleMiniPlayer={() => setIsMiniPlayer(true)}
          onEqBandChange={handleEqBandChange}
          onEqPresetSelect={handleEqPresetSelect}
          onCrossfadeChange={setCrossfadeSeconds}
        />
      </div>

      {/* Offline Mode Indicator */}
      {!isOnline && (
        <div className="fixed bottom-24 left-6 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
          <WifiOff size={13} />
          <span>Offline Mode — Local & cached tracks available</span>
        </div>
      )}

      {/* Fluent Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 right-6 z-50 flex items-center gap-3 px-4 py-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-zinc-900 dark:bg-[#26262b] text-white text-xs font-medium shadow-xl"
        >
          <span>{toastMessage}</span>
          {toastAction && (
            <button
              type="button"
              onClick={toastAction.onClick}
              className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white font-semibold transition-colors shrink-0"
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}

      {/* Right-Click / More Track Context Menu */}
      <TrackContextMenu
        menu={trackContextMenu}
        isCurrent={Boolean(trackContextMenu && currentTrackId === trackContextMenu.track.id)}
        isPlaying={isPlaying}
        isLiked={Boolean(trackContextMenu && likedIds.includes(trackContextMenu.track.id))}
        feedback={
          trackContextMenu
            ? (() => {
                const k = findTasteFeedbackKey(trackContextMenu.track);
                return k ? tasteFeedback[k]?.feedback : undefined;
              })()
            : undefined
        }
        playlists={playlists}
        onClose={() => setTrackContextMenu(null)}
        onPlayToggle={(track) => playTrack(track)}
        onToggleLike={toggleLike}
        onAddToQueue={addToQueue}
        onAddToPlaylist={addToPlaylist}
        onShowMoreLikeThis={handleShowMoreLikeThis}
        onNotInterested={handleNotInterested}
        onClearFeedback={(trackId) => {
          const k = trackContextMenu ? findTasteFeedbackKey(trackContextMenu.track) : null;
          handleClearTasteFeedback(k || trackId);
        }}
      />

      {/* Modals */}
      <NewPlaylistModal
        open={newPlaylistOpen}
        onClose={() => setNewPlaylistOpen(false)}
        onCreate={createPlaylist}
      />
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
      <WindowsInstallModal
        open={installModalOpen}
        canPromptInstall={isInstallable}
        onTriggerNativeInstall={install}
        onClose={() => setInstallModalOpen(false)}
      />
      <DiscordRpcModal
        open={discordRpcOpen}
        onClose={() => setDiscordRpcOpen(false)}
        rpcStatus={discordRpcStatus}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        trackDuration={trackDuration}
        onSaveConfig={handleSaveDiscordConfig}
        onClearActivity={handleClearDiscordActivity}
      />
      <StreamOverlayModal
        open={streamOverlayOpen}
        onClose={() => setStreamOverlayOpen(false)}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        trackDuration={trackDuration}
        accentColor={accentColor}
        theme={theme}
      />
      <UpdaterModal
        open={updaterOpen}
        onClose={() => setUpdaterOpen(false)}
        config={updaterConfig}
        checkResult={updateCheckResult}
        isInstalling={isInstallingUpdate}
        installSuccess={updateInstallSuccess}
        onRefreshCheck={(overrideUrl) => checkForUpdates(overrideUrl).then(() => {})}
        onSaveConfig={handleSaveUpdaterConfig}
        onInstallUpdate={handleInstallUpdate}
        onAuthSource={handleAuthUpdateSource}
        onApplyLocalZip={handleApplyLocalZip}
        onRestartApp={handleRestartAfterUpdate}
      />
        </div>
      )}
    </>
  );
}

import { DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Disc3,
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
import { NewPlaylistModal, ShortcutsModal, WindowsInstallModal } from './components/Dialogs';
import { MiniPlayer } from './components/MiniPlayer';
import { NowPlayingView } from './components/NowPlayingView';
import { PlayerBar } from './components/PlayerBar';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { TrackRow } from './components/TrackRow';
import { YouTubePlayerBridge } from './components/YouTubePlayerBridge';
import {
  DEFAULT_ARTWORKS,
  EQ_PRESETS,
  INITIAL_EQ_BANDS,
  INITIAL_PLAYLISTS,
  INITIAL_TRACKS,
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
  saveLikedTrackToCloud,
  saveRecentTrackToCloud,
  signInWithGoogle,
  signInWithYouTube,
  signOutAccount,
  subscribeUserCloudLibrary,
  syncUserProfile,
  updatePlaylistInCloud,
} from './firebase';
import {
  YouTubeAuthExpiredError,
  type YouTubeChannelProfile,
  type YouTubeSyncedPlaylist,
  extractYouTubePlaylistId,
  fetchUserYouTubeChannel,
  fetchUserYouTubeLikedTracks,
  fetchUserYouTubePlaylists,
  fetchYouTubePlaylistTracks,
} from './services/youtubeSync';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import {
  ClientView,
  EqBand,
  EqPresetName,
  LyricLine,
  MoodCategory,
  NowPlayingTab,
  Playlist,
  RepeatMode,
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

const STORAGE_KEYS = {
  theme: 'ytm_win11_theme',
  liked: 'ytm_win11_liked',
  playlists: 'ytm_win11_playlists',
  recent: 'ytm_win11_recent',
  volume: 'ytm_win11_volume',
  eq: 'ytm_win11_eq',
  crossfade: 'ytm_win11_crossfade',
  tracksCache: 'ytm_win11_tracks_cache',
};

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
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  // Firebase Auth State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAuthBusy, setIsAuthBusy] = useState(false);

  // Theme (Windows 11 Dark Mica default)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_KEYS.theme, theme);
  }, [theme]);

  // Tracks registry (merges initial offline synth tracks + fetched YT Music tracks + local files)
  const [tracks, setTracks] = useState<Track[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.tracksCache);
      if (saved) {
        const parsed = JSON.parse(saved) as Track[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          const map = new Map<string, Track>();
          for (const t of INITIAL_TRACKS) map.set(t.id, t);
          for (const t of parsed) {
            if (t.source === 'youtube') map.set(t.id, t);
          }
          return Array.from(map.values());
        }
      }
    } catch {
      // ignore
    }
    return INITIAL_TRACKS;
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
        const ytOnly = next.filter((t) => t.source === 'youtube').slice(0, 80);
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
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return INITIAL_PLAYLISTS;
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

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.playlists, JSON.stringify(playlists));
  }, [playlists]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.liked, JSON.stringify(likedIds));
  }, [likedIds]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(recentIds));
  }, [recentIds]);

  // Live YT Music Home & Search State
  const [ytmHomeSections, setYtmHomeSections] = useState<YtmHomeSection[]>([]);
  const [ytmQuickPicks, setYtmQuickPicks] = useState<Track[]>([]);
  const [isLoadingHome, setIsLoadingHome] = useState(true);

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

  // YouTube Account Sync State (in-memory OAuth access token only)
  const [ytChannel, setYtChannel] = useState<YouTubeChannelProfile | null>(null);
  const [ytAccountPlaylists, setYtAccountPlaylists] = useState<YouTubeSyncedPlaylist[]>([]);
  const [ytLikedTracks, setYtLikedTracks] = useState<Track[]>([]);
  const [isSyncingYouTube, setIsSyncingYouTube] = useState(false);
  const [hasYouTubeToken, setHasYouTubeToken] = useState(false);
  const [ytSyncError, setYtSyncError] = useState<string | null>(null);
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

  // Modals & Toast
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        void syncUserProfile(firebaseUser, theme).catch(() => {});
        try {
          const cached = localStorage.getItem(`ytm_win11_yt_cache_${firebaseUser.uid}`);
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
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = subscribeUserCloudLibrary(user.uid, {
      onLikedChange: (cloudTracks, ids) => {
        mergeTracks(cloudTracks);
        setLikedIds(ids);
      },
      onPlaylistsChange: (cloudPlaylists) => {
        setPlaylists((prev) => {
          const curated = INITIAL_PLAYLISTS.filter(
            (init) => !cloudPlaylists.some((cp) => cp.id === init.id)
          );
          return cloudPlaylists.length > 0 ? [...cloudPlaylists, ...curated] : prev;
        });
      },
      onRecentChange: (cloudTracks, ids) => {
        mergeTracks(cloudTracks);
        if (ids.length > 0) setRecentIds(ids);
      },
    });
    return () => unsub();
  }, [authReady, user, mergeTracks]);

  const runYouTubeSync = useCallback(
    async (accessToken: string, silent = false, targetUid?: string) => {
      setIsSyncingYouTube(true);
      setYtSyncError(null);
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
        setYtAccountPlaylists(playlistsRes);
        setYtLikedTracks(likedRes);
        setHasYouTubeToken(true);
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
            'Akun Google ini belum memiliki Channel YouTube. Klik "Switch YouTube Channel" untuk memilih Brand Account / akun YouTube Anda.'
          );
        } else if (!silent) {
          showToast(
            `Synced ${channelRes.title}: ${playlistsRes.length} playlists & ${likedRes.length} liked tracks`
          );
        }
      } catch (err) {
        if (err instanceof YouTubeAuthExpiredError) {
          clearYouTubeAccessToken();
          setHasYouTubeToken(false);
          setYtSyncError('Sesi izin YouTube berakhir. Klik Sync atau Switch YouTube Channel.');
        } else {
          const msg = err instanceof Error ? err.message : 'Failed to sync YouTube account';
          setYtSyncError(msg);
          if (!silent) {
            showToast('Could not read YouTube playlists — see details in Library → YouTube Account');
          }
        }
      } finally {
        setIsSyncingYouTube(false);
      }
    },
    [mergeTracks, showToast]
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
          showToast(`Signed in as ${signedInUser.displayName || signedInUser.email}`);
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
    [theme, showToast, runYouTubeSync]
  );

  const handleSignIn = useCallback(() => handleAuthPopup(false), [handleAuthPopup]);
  const handleSwitchYouTubeChannel = useCallback(() => handleAuthPopup(true), [handleAuthPopup]);

  const handleSyncYouTube = useCallback(async () => {
    const existingToken = getYouTubeAccessToken();
    if (existingToken) {
      await runYouTubeSync(existingToken, false);
      return;
    }
    await handleAuthPopup(true);
  }, [runYouTubeSync, handleAuthPopup]);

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
          if (user) {
            try {
              localStorage.setItem(
                `ytm_win11_yt_cache_${user.uid}`,
                JSON.stringify({
                  channel: ytChannel,
                  playlists: next,
                  liked: ytLikedTracks.slice(0, 35),
                })
              );
            } catch {
              // ignore
            }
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
      setHasYouTubeToken(false);
      setYtChannel(null);
      setYtAccountPlaylists([]);
      setYtLikedTracks([]);
      setYtSyncError(null);
      showToast('Signed out');
    } catch {
      showToast('Could not sign out');
    }
  }, [showToast]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 2800);
    return () => clearTimeout(t);
  }, [toastMessage]);

  // Audio Playback State
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [trackDuration, setTrackDuration] = useState(210);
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

  const queueTracks = useMemo(
    () => queueIds.map((id) => tracks.find((t) => t.id === id)).filter((t): t is Track => Boolean(t)),
    [queueIds, tracks]
  );

  // Fetch Live YT Music Home Feed on mount
  useEffect(() => {
    let cancelled = false;
    setIsLoadingHome(true);
    fetch('/api/ytm/home')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Home fetch failed'))))
      .then((data) => {
        if (cancelled) return;
        const quick: Track[] = Array.isArray(data.quickPicks) ? data.quickPicks.map(normalizeApiTrack) : [];
        if (quick.length > 0) {
          mergeTracks(quick);
          setYtmQuickPicks(quick);
          setCurrentTrackId((prev) => prev ?? quick[0].id);
          setTrackDuration((prev) => prev || quick[0].duration);
          setQueueIds((prev) => (prev.length > 0 ? prev : quick.slice(0, 8).map((t) => t.id)));
        } else {
          setCurrentTrackId((prev) => prev ?? INITIAL_TRACKS[0].id);
          setQueueIds((prev) => (prev.length > 0 ? prev : INITIAL_TRACKS.slice(0, 6).map((t) => t.id)));
        }
        if (Array.isArray(data.sections)) {
          setYtmHomeSections(data.sections);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setCurrentTrackId((prev) => prev ?? INITIAL_TRACKS[0].id);
        setQueueIds((prev) => (prev.length > 0 ? prev : INITIAL_TRACKS.slice(0, 6).map((t) => t.id)));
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
    if (moodFilter === 'All') return;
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
          setYtmQuickPicks(moodSongs);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [moodFilter, mergeTracks]);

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
    (trackId: string) => {
      setRecentIds((prev) => [trackId, ...prev.filter((id) => id !== trackId)].slice(0, 24));
      if (user) {
        const trackObj = tracks.find((t) => t.id === trackId);
        if (trackObj && trackObj.source !== 'local') {
          void saveRecentTrackToCloud(user.uid, trackObj).catch(() => {});
        }
      }
    },
    [user, tracks]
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
          setQueueIds((prev) => {
            const merged = [...prev];
            for (const item of upNext) {
              if (!merged.includes(item.id)) merged.push(item.id);
            }
            return merged.slice(0, 25);
          });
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
  const handleNext = useCallback(() => {
    if (queueTracks.length === 0) return;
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
          handleNext
        );
      }
      setIsPlaying(true);
      return;
    }

    const currentIdx = queueTracks.findIndex((t) => t.id === currentTrackId);
    let nextIdx = 0;

    if (shuffle && queueTracks.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * queueTracks.length);
      } while (nextIdx === currentIdx);
    } else if (currentIdx >= 0 && currentIdx < queueTracks.length - 1) {
      nextIdx = currentIdx + 1;
    } else if (repeatMode === 'all') {
      nextIdx = 0;
    } else {
      setIsPlaying(false);
      audioEngine.pause();
      return;
    }

    const nextTrack = queueTracks[nextIdx];
    if (!nextTrack) return;
    setCurrentTrackId(nextTrack.id);
    setCurrentTime(0);
    setTrackDuration(nextTrack.duration);
    setIsPlaying(true);
    recordRecent(nextTrack.id);

    if (nextTrack.source === 'youtube') {
      if (crossfadeSeconds > 0 && currentTrack?.source !== 'youtube') {
        audioEngine.fadeOut(crossfadeSeconds);
      } else {
        audioEngine.stop();
      }
    } else {
      audioEngine.startTrack(
        nextTrack,
        0,
        (time, dur) => {
          setCurrentTime(time);
          setTrackDuration(dur);
        },
        handleNext,
        crossfadeSeconds
      );
    }
  }, [queueTracks, repeatMode, currentTrack, currentTrackId, shuffle, recordRecent, crossfadeSeconds]);

  const playTrack = useCallback(
    (track: Track, customQueue?: Track[]) => {
      if (customQueue && customQueue.length > 0) {
        setQueueIds(customQueue.map((t) => t.id));
      } else if (!queueIds.includes(track.id)) {
        setQueueIds((prev) => [track.id, ...prev]);
      }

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
              handleNext
            );
          }
        }
        return;
      }

      const prevSource = currentTrack?.source;
      setCurrentTrackId(track.id);
      setCurrentTime(0);
      setTrackDuration(track.duration);
      setIsPlaying(true);
      recordRecent(track.id);

      if (track.source === 'youtube') {
        if (crossfadeSeconds > 0 && isPlaying && prevSource && prevSource !== 'youtube') {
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
          handleNext,
          isPlaying ? crossfadeSeconds : 0
        );
      }
    },
    [queueIds, currentTrackId, currentTrack?.source, isPlaying, currentTime, handleNext, recordRecent, crossfadeSeconds]
  );

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack) return;
    if (isPlaying) {
      setIsPlaying(false);
      audioEngine.pause();
    } else {
      setIsPlaying(true);
      if (currentTrack.source !== 'youtube') {
        audioEngine.resume(
          currentTrack,
          currentTime,
          (time, dur) => {
            setCurrentTime(time);
            setTrackDuration(dur);
          },
          handleNext
        );
      }
    }
  }, [currentTrack, isPlaying, currentTime, handleNext]);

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
    const idx = queueTracks.findIndex((t) => t.id === currentTrack.id);
    const prevIdx = idx > 0 ? idx - 1 : queueTracks.length - 1;
    const prevTrack = queueTracks[prevIdx];
    if (!prevTrack) return;
    setCurrentTrackId(prevTrack.id);
    setCurrentTime(0);
    setTrackDuration(prevTrack.duration);
    setIsPlaying(true);
    recordRecent(prevTrack.id);
    if (prevTrack.source === 'youtube') {
      if (crossfadeSeconds > 0 && currentTrack.source !== 'youtube') {
        audioEngine.fadeOut(crossfadeSeconds);
      } else {
        audioEngine.stop();
      }
    } else {
      audioEngine.startTrack(
        prevTrack,
        0,
        (time, dur) => {
          setCurrentTime(time);
          setTrackDuration(dur);
        },
        handleNext,
        crossfadeSeconds
      );
    }
  }, [currentTrack, currentTime, queueTracks, recordRecent, handleNext, crossfadeSeconds]);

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
    if (queueTracks.length <= 1 && repeatMode !== 'all') return;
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
      playTrack(imported[0], [...imported, ...queueTracks]);
      showToast(`Imported ${imported.length} local audio ${imported.length === 1 ? 'file' : 'files'}`);
    },
    [tracks.length, playTrack, queueTracks, showToast]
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

  // Filtered collections
  const homeDisplayTracks = useMemo(() => {
    if (ytmQuickPicks.length > 0) return ytmQuickPicks;
    if (moodFilter === 'All') return tracks;
    return tracks.filter((t) => t.mood === moodFilter);
  }, [ytmQuickPicks, tracks, moodFilter]);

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

  const relatedTracks = useMemo(() => {
    if (!currentTrack) return tracks.slice(0, 6);
    const pool = queueTracks.length > 1 ? queueTracks : tracks;
    return pool.filter((t) => t.id !== currentTrack.id).slice(0, 8);
  }, [tracks, queueTracks, currentTrack]);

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

  // Mini-Player Widget Mode
  if (isMiniPlayer) {
    return (
      <>
        {youtubeBridge}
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
      </>
    );
  }

  return (
    <div
      className={`min-h-screen w-full transition-colors ${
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
      {youtubeBridge}

      {/* Windows 11 App Shell */}
      <div
        className={`flex flex-col overflow-hidden bg-white dark:bg-[#141416] text-zinc-900 dark:text-zinc-100 ${
          isMaximized
            ? 'w-full h-screen'
            : 'w-full max-w-[1440px] h-[calc(100vh-3rem)] rounded-xl border border-black/15 dark:border-white/[0.12] shadow-2xl'
        }`}
      >
        <TitleBar
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          onSearchSubmit={handleSearchSubmit}
          canGoBack={historyIdx > 0}
          canGoForward={historyIdx < history.length - 1}
          onBack={goBack}
          onForward={goForward}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          isMaximized={isMaximized}
          onToggleMaximize={() => setIsMaximized((m) => !m)}
          onToggleMiniPlayer={() => setIsMiniPlayer(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          isNowPlayingOpen={isNowPlayingOpen}
          onCloseNowPlaying={() => setIsNowPlayingOpen(false)}
          user={user}
          authReady={authReady}
          isAuthBusy={isAuthBusy}
          hasYouTubeSync={hasYouTubeToken}
          isSyncingYouTube={isSyncingYouTube}
          ytChannelTitle={ytChannel?.title}
          ytChannelHandle={ytChannel?.customUrl}
          onSignIn={() => void handleSignIn()}
          onSyncYouTube={() => void handleSyncYouTube()}
          onSwitchYouTubeChannel={() => void handleSwitchYouTubeChannel()}
          onSignOut={() => void handleSignOut()}
        />

        {/* Workspace Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden relative">
          <Sidebar
            activeView={currentNav.view}
            activePlaylistId={currentNav.playlistId}
            playlists={playlists}
            likedCount={likedIds.length}
            onSelectView={(view) => navigateTo(view)}
            onSelectPlaylist={(plId) => navigateTo('playlist', plId)}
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
              relatedTracks={relatedTracks}
              activeTab={nowPlayingTab}
              showVideoStage={showVideoStage}
              isLoadingTrackMeta={isLoadingTrackMeta}
              onToggleVideoStage={setShowVideoStage}
              onChangeTab={setNowPlayingTab}
              onPlayTrack={(t) => playTrack(t)}
              onRemoveFromQueue={(id) =>
                setQueueIds((prev) => prev.filter((qId) => qId !== id))
              }
              onSeek={handleSeek}
              onRetryLyrics={handleRetryLyrics}
              onClose={() => setIsNowPlayingOpen(false)}
            />
          ) : (
            <main className="flex-1 overflow-y-auto px-6 lg:px-10 py-7 space-y-10 bg-white dark:bg-[#141416]">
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
                    <div className="flex items-baseline justify-between mb-4">
                      <div>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          Live from YouTube Music
                        </p>
                        <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white mt-0.5">
                          Speed dial
                        </h1>
                      </div>
                      <button
                        type="button"
                        disabled={homeDisplayTracks.length === 0}
                        onClick={() =>
                          homeDisplayTracks[0] && playTrack(homeDisplayTracks[0], homeDisplayTracks)
                        }
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-black/10 dark:border-white/[0.1] text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap"
                      >
                        <Play size={13} fill="currentColor" />
                        <span>Play mix</span>
                      </button>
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
                              onClick={() => playTrack(track, homeDisplayTracks)}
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
                        onClick={() =>
                          homeDisplayTracks[0] && playTrack(homeDisplayTracks[0], homeDisplayTracks)
                        }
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
                          playlists={playlists}
                          onPlayToggle={(t) => playTrack(t, homeDisplayTracks)}
                          onToggleLike={toggleLike}
                          onAddToQueue={addToQueue}
                          onAddToPlaylist={addToPlaylist}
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
                        {section.contents.slice(0, 4).map((item, idx) => (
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

                  {/* Local Curated / Offline Mixes */}
                  <section className="pb-4">
                    <h2 className="font-display text-xl font-bold tracking-tight text-zinc-950 dark:text-white mb-4">
                      Offline studio mixes
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                      {playlists.slice(0, 4).map((pl) => (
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
                                onClick={() => playTrack(track, homeDisplayTracks)}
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
                        {user
                          ? `Synced to ${user.displayName || user.email} · Playlists, liked tracks, and listening history.`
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
                              {hasYouTubeToken && ytChannel
                                ? 'Authorized with YouTube Data API (youtube.readonly).'
                                : 'Google accounts with a Brand Account can choose their YouTube channel during consent.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleSyncYouTube()}
                            disabled={isSyncingYouTube || isAuthBusy}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <RefreshCw size={13} className={isSyncingYouTube ? 'animate-spin' : ''} />
                            <span>
                              {isSyncingYouTube
                                ? 'Syncing...'
                                : hasYouTubeToken
                                  ? 'Refresh Playlists'
                                  : 'Connect YouTube'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleSwitchYouTubeChannel()}
                            disabled={isSyncingYouTube || isAuthBusy}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-black/10 dark:border-white/15 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] disabled:opacity-50 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors whitespace-nowrap"
                          >
                            <LogIn size={13} />
                            <span>Switch YouTube Channel</span>
                          </button>
                        </div>
                      </div>

                      {ytSyncError && (
                        <div className="p-3.5 rounded-lg border border-rose-500/30 bg-rose-500/[0.07] text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                          {ytSyncError}
                        </div>
                      )}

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
                          placeholder="Paste YT Music / YouTube playlist link (e.g. https://music.youtube.com/playlist?list=...)"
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

                      {(hasYouTubeToken || ytAccountPlaylists.length > 0 || ytLikedTracks.length > 0) && (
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
                                  onClick={() => playTrack(ytLikedTracks[0], ytLikedTracks)}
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
                                    playlists={playlists}
                                    onPlayToggle={(t) => playTrack(t, ytLikedTracks)}
                                    onToggleLike={toggleLike}
                                    onAddToQueue={addToQueue}
                                    onAddToPlaylist={addToPlaylist}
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
                            playlists={playlists}
                            onPlayToggle={(t) => playTrack(t, likedTracks)}
                            onToggleLike={toggleLike}
                            onAddToQueue={addToQueue}
                            onAddToPlaylist={addToPlaylist}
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
                              playlists={playlists}
                              onPlayToggle={(t) => playTrack(t, localTracks)}
                              onToggleLike={toggleLike}
                              onAddToQueue={addToQueue}
                              onAddToPlaylist={addToPlaylist}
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
                            playlists={playlists}
                            onPlayToggle={(t) => playTrack(t, recentTracks)}
                            onToggleLike={toggleLike}
                            onAddToQueue={addToQueue}
                            onAddToPlaylist={addToPlaylist}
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
                            playTrack(activePlaylistTracks[0], activePlaylistTracks)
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
                            playTrack(shuffled[0], shuffled);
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
                          playlists={playlists}
                          onPlayToggle={(t) => playTrack(t, activePlaylistTracks)}
                          onToggleLike={toggleLike}
                          onAddToQueue={addToQueue}
                          onAddToPlaylist={addToPlaylist}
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
                                playlists={playlists}
                                onPlayToggle={(t) => playTrack(t, ytmSearchSongs)}
                                onToggleLike={toggleLike}
                                onAddToQueue={addToQueue}
                                onAddToPlaylist={addToPlaylist}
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
                                playlists={playlists}
                                onPlayToggle={(t) => playTrack(t, localOfflineResults)}
                                onToggleLike={toggleLike}
                                onAddToQueue={addToQueue}
                                onAddToPlaylist={addToPlaylist}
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
          className="fixed bottom-24 right-6 z-50 px-4 py-2.5 rounded-lg border border-black/10 dark:border-white/15 bg-zinc-900 dark:bg-[#26262b] text-white text-xs font-medium shadow-xl"
        >
          {toastMessage}
        </div>
      )}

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
    </div>
  );
}

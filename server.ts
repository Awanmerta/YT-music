import express from 'express';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import YTMusic from 'ytmusic-api';

const __currentFilename =
  typeof __filename === 'string'
    ? __filename
    : import.meta?.url
    ? fileURLToPath(import.meta.url)
    : path.resolve(process.cwd(), 'server.ts');
const __currentDirname =
  typeof __dirname === 'string' ? __dirname : path.dirname(__currentFilename);
const APP_ROOT =
  process.env.YTM_APP_ROOT?.trim() ||
  (fs.existsSync(path.join(__currentDirname, 'package.json'))
    ? __currentDirname
    : path.resolve(__currentDirname, '..'));
const DATA_DIR = process.env.YTM_DATA_DIR?.trim() || APP_ROOT;

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json());

let ytmClient: YTMusic | null = null;
let ytmInitPromise: Promise<YTMusic> | null = null;

async function getYtm(): Promise<YTMusic> {
  if (ytmClient) return ytmClient;
  if (!ytmInitPromise) {
    ytmInitPromise = (async () => {
      const client = new YTMusic();
      await client.initialize();
      ytmClient = client;
      return client;
    })();
  }
  return ytmInitPromise;
}

interface RawThumbnail {
  url?: string;
  width?: number;
  height?: number;
}

function pickHighResThumb(thumbnails?: RawThumbnail[], fallbackUrl = ''): string {
  if (!thumbnails || thumbnails.length === 0) return fallbackUrl;
  const best = thumbnails[thumbnails.length - 1]?.url || thumbnails[0]?.url || fallbackUrl;
  if (!best) return fallbackUrl;
  return best.replace(/=w\d+-h\d+[^&]*/, '=w544-h544-l90-rj');
}

function parseDurationToSeconds(dur: unknown): number {
  if (typeof dur === 'number' && Number.isFinite(dur)) return dur;
  if (typeof dur === 'string') {
    const parts = dur.split(':').map(Number);
    if (parts.every((n) => Number.isFinite(n))) {
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
  }
  return 210;
}

function normalizeSong(raw: any) {
  const videoId = raw?.videoId;
  if (!videoId) return null;
  const artistName =
    typeof raw.artist === 'string'
      ? raw.artist
      : raw.artist?.name || raw.artists || 'YT Music Artist';
  const albumName =
    typeof raw.album === 'string'
      ? raw.album
      : raw.album?.name || 'YouTube Music';

  return {
    id: `yt-${videoId}`,
    youtubeId: videoId,
    title: raw.name || raw.title || 'Untitled Track',
    artist: artistName,
    album: albumName,
    duration: parseDurationToSeconds(raw.duration),
    artwork: pickHighResThumb(raw.thumbnails, raw.thumbnail || ''),
    mood: 'Late Night' as const,
    genre: 'YouTube Music',
    year: new Date().getFullYear(),
    plays: 'YT Music',
    source: 'youtube' as const,
  };
}

app.get('/api/health', async (_req, res) => {
  const local = computeLocalBuildManifest();
  try {
    await getYtm();
    res.json({ ok: true, ytmReady: true, hasUpdater: true, buildHash: local.buildHash });
  } catch (err) {
    res.json({ ok: true, ytmReady: false, hasUpdater: true, buildHash: local.buildHash, error: String(err) });
  }
});

app.get('/api/ytm/home', async (_req, res) => {
  try {
    const ytm = await getYtm();
    const [homeRes, picksRes] = await Promise.allSettled([
      ytm.getHomeSections(),
      ytm.searchSongs('chill pop top hits 2025'),
    ]);

    const sections =
      homeRes.status === 'fulfilled'
        ? homeRes.value.map((sec: any) => ({
            title: sec.title || 'Featured',
            contents: (sec.contents || [])
              .map((item: any) => {
                if (!item) return null;
                return {
                  type: item.type || 'PLAYLIST',
                  id: item.playlistId || item.albumId || item.videoId || '',
                  playlistId: item.playlistId || null,
                  albumId: item.albumId || null,
                  videoId: item.videoId || null,
                  name: item.name || item.title || 'Untitled',
                  artist: item.artist?.name || 'YouTube Music',
                  artwork: pickHighResThumb(item.thumbnails),
                };
              })
              .filter(Boolean),
          }))
        : [];

    const quickPicks =
      picksRes.status === 'fulfilled'
        ? picksRes.value.slice(0, 12).map(normalizeSong).filter(Boolean)
        : [];

    res.json({ sections, quickPicks });
  } catch (err) {
    res.status(502).json({ error: 'Failed to fetch YT Music home feed', detail: String(err) });
  }
});

const GENERIC_SEED_TERMS = new Set([
  'youtube music',
  'youtube artist',
  'yt music',
  'yt music artist',
  'local windows file',
  'unknown artist',
  'various artists',
  'untitled playlist',
  'youtube liked music',
  'liked music',
  'favorites',
]);

app.post('/api/ytm/recommendations', async (req, res) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      seedVideoIds?: unknown;
      seedArtists?: unknown;
      seedPlaylistTitles?: unknown;
      excludeVideoIds?: unknown;
      excludePlaylistIds?: unknown;
      dislikedVideoIds?: unknown;
      dislikedArtists?: unknown;
      likedMoreVideoIds?: unknown;
      likedMoreArtists?: unknown;
      focusTrack?: {
        youtubeId?: unknown;
        title?: unknown;
        artist?: unknown;
        genre?: unknown;
      };
    };

    const cleanList = (val: unknown, limit: number): string[] => {
      if (!Array.isArray(val)) return [];
      const out: string[] = [];
      const seen = new Set<string>();
      for (const item of val) {
        if (typeof item !== 'string') continue;
        const trimmed = item.trim();
        const lower = trimmed.toLowerCase();
        if (!trimmed || trimmed.length < 2 || GENERIC_SEED_TERMS.has(lower) || seen.has(lower)) {
          continue;
        }
        seen.add(lower);
        out.push(trimmed);
        if (out.length >= limit) break;
      }
      return out;
    };

    const cleanVideoIds = (val: unknown, limit: number): string[] =>
      Array.isArray(val)
        ? val
            .filter((v): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{6,20}$/.test(v.trim()))
            .map((v) => v.trim())
            .slice(0, limit)
        : [];

    const dislikedVideoSet = new Set(cleanVideoIds(body.dislikedVideoIds, 100));
    const dislikedArtists = cleanList(body.dislikedArtists, 30);
    const dislikedArtistLower = dislikedArtists.map((a) => a.toLowerCase());

    const isArtistDisliked = (artistName: string): boolean => {
      const lower = artistName.trim().toLowerCase();
      if (!lower) return false;
      return dislikedArtistLower.some(
        (bad) => lower === bad || (bad.length >= 3 && lower.includes(bad))
      );
    };

    const focusYoutubeId =
      body.focusTrack &&
      typeof body.focusTrack.youtubeId === 'string' &&
      /^[a-zA-Z0-9_-]{6,20}$/.test(body.focusTrack.youtubeId.trim())
        ? body.focusTrack.youtubeId.trim()
        : null;
    const focusTitle =
      body.focusTrack && typeof body.focusTrack.title === 'string'
        ? body.focusTrack.title.trim()
        : '';
    const focusArtist =
      body.focusTrack && typeof body.focusTrack.artist === 'string'
        ? body.focusTrack.artist.trim()
        : '';

    const likedMoreVideoIds = cleanVideoIds(body.likedMoreVideoIds, 5).filter(
      (id) => !dislikedVideoSet.has(id)
    );
    const likedMoreArtists = cleanList(body.likedMoreArtists, 4).filter(
      (a) => !isArtistDisliked(a)
    );

    const rawSeedVideoIds = cleanVideoIds(body.seedVideoIds, 5).filter(
      (id) => !dislikedVideoSet.has(id)
    );
    const seedVideoIds = Array.from(
      new Set([
        ...(focusYoutubeId && !dislikedVideoSet.has(focusYoutubeId) ? [focusYoutubeId] : []),
        ...likedMoreVideoIds,
        ...rawSeedVideoIds,
      ])
    ).slice(0, 4);

    const rawSeedArtists = cleanList(body.seedArtists, 6).filter((a) => !isArtistDisliked(a));
    const seedArtists = Array.from(
      new Set([
        ...(focusArtist && !GENERIC_SEED_TERMS.has(focusArtist.toLowerCase()) ? [focusArtist] : []),
        ...likedMoreArtists,
        ...rawSeedArtists,
      ])
    ).slice(0, 4);

    const seedPlaylistTitles = cleanList(body.seedPlaylistTitles, 3);
    const excludeSet = new Set([
      ...cleanVideoIds(body.excludeVideoIds, 50),
      ...dislikedVideoSet,
    ]);
    const excludePlaylistSet = new Set(
      Array.isArray(body.excludePlaylistIds)
        ? body.excludePlaylistIds.filter((v): v is string => typeof v === 'string')
        : []
    );

    if (
      seedVideoIds.length === 0 &&
      seedArtists.length === 0 &&
      seedPlaylistTitles.length === 0 &&
      !focusTitle
    ) {
      res.json({ quickPicks: [], recommendedPlaylists: [], basisLabel: null });
      return;
    }

    const ytm = await getYtm();

    const focusSongQuery =
      focusTitle || focusArtist
        ? `${focusArtist ? `${focusArtist} ` : ''}${focusTitle} similar songs`.trim()
        : '';
    const artistQuery =
      seedArtists.length >= 2
        ? `${seedArtists[0]} ${seedArtists[1]} songs`
        : seedArtists.length === 1
          ? `${seedArtists[0]} similar songs`
          : '';
    const playlistSongQuery = seedPlaylistTitles[0] ? `${seedPlaylistTitles[0]} music` : '';
    const playlistDiscoveryQuery = focusArtist || seedPlaylistTitles[0] || seedArtists[0] || '';

    const [
      upNextPrimaryRes,
      upNextSecondaryRes,
      focusSongsRes,
      artistSongsRes,
      playlistSongsRes,
      playlistsRes,
    ] = await Promise.allSettled([
      seedVideoIds[0] ? ytm.getUpNexts(seedVideoIds[0]) : Promise.resolve([]),
      seedVideoIds[1] && seedVideoIds[1] !== seedVideoIds[0]
        ? ytm.getUpNexts(seedVideoIds[1])
        : Promise.resolve([]),
      focusSongQuery ? ytm.searchSongs(focusSongQuery) : Promise.resolve([]),
      artistQuery ? ytm.searchSongs(artistQuery) : Promise.resolve([]),
      playlistSongQuery && playlistSongQuery !== artistQuery && !focusSongQuery
        ? ytm.searchSongs(playlistSongQuery)
        : Promise.resolve([]),
      playlistDiscoveryQuery ? ytm.searchPlaylists(playlistDiscoveryQuery) : Promise.resolve([]),
    ]);

    const buckets: any[][] = [
      upNextPrimaryRes.status === 'fulfilled' && Array.isArray(upNextPrimaryRes.value)
        ? upNextPrimaryRes.value.map(normalizeSong).filter(Boolean)
        : [],
      focusSongsRes.status === 'fulfilled' && Array.isArray(focusSongsRes.value)
        ? focusSongsRes.value.slice(0, 12).map(normalizeSong).filter(Boolean)
        : [],
      artistSongsRes.status === 'fulfilled' && Array.isArray(artistSongsRes.value)
        ? artistSongsRes.value.slice(0, 10).map(normalizeSong).filter(Boolean)
        : [],
      playlistSongsRes.status === 'fulfilled' && Array.isArray(playlistSongsRes.value)
        ? playlistSongsRes.value.slice(0, 10).map(normalizeSong).filter(Boolean)
        : [],
      upNextSecondaryRes.status === 'fulfilled' && Array.isArray(upNextSecondaryRes.value)
        ? upNextSecondaryRes.value.map(normalizeSong).filter(Boolean)
        : [],
    ];

    const preferredFreshSongs: any[] = [];
    const preferredSeenSongs: any[] = [];
    const penalizedSongs: any[] = [];
    const seenIds = new Set<string>();

    const maxLen = Math.max(...buckets.map((b) => b.length), 0);
    for (let i = 0; i < maxLen; i++) {
      for (const bucket of buckets) {
        const song = bucket[i];
        if (!song || !song.youtubeId || seenIds.has(song.youtubeId)) continue;
        // Never surface tracks explicitly marked Not Interested
        if (dislikedVideoSet.has(song.youtubeId)) continue;
        // Skip the exact seed focus track when returning "more like this"
        if (focusYoutubeId && song.youtubeId === focusYoutubeId) continue;

        seenIds.add(song.youtubeId);
        if (isArtistDisliked(song.artist || '')) {
          penalizedSongs.push(song);
        } else if (excludeSet.has(song.youtubeId)) {
          preferredSeenSongs.push(song);
        } else {
          preferredFreshSongs.push(song);
        }
      }
    }

    const nonPenalized = [...preferredFreshSongs, ...preferredSeenSongs];
    const quickPicks =
      nonPenalized.length >= 6
        ? nonPenalized.slice(0, 12)
        : [...nonPenalized, ...penalizedSongs].slice(0, 12);

    const recommendedPlaylists =
      playlistsRes.status === 'fulfilled' && Array.isArray(playlistsRes.value)
        ? playlistsRes.value
            .filter(
              (pl: any) =>
                pl?.playlistId &&
                !excludePlaylistSet.has(String(pl.playlistId)) &&
                !isArtistDisliked(String(pl?.artist?.name || ''))
            )
            .slice(0, 8)
            .map((pl: any) => ({
              id: pl.playlistId,
              playlistId: pl.playlistId,
              name: pl.name || 'Playlist',
              artist: pl.artist?.name || 'YouTube Music',
              artwork: pickHighResThumb(pl.thumbnails),
            }))
        : [];

    let basisLabel: string;
    if (focusTitle) {
      basisLabel = focusArtist
        ? `More like "${focusTitle}" · ${focusArtist}`
        : `More like "${focusTitle}"`;
    } else {
      const basisParts: string[] = [];
      if (seedArtists.length > 0) {
        basisParts.push(seedArtists.slice(0, 2).join(', '));
      }
      if (seedPlaylistTitles.length > 0 && likedMoreArtists.length === 0) {
        basisParts.push(`"${seedPlaylistTitles[0]}"`);
      }
      basisLabel =
        basisParts.length > 0
          ? `Tailored to ${basisParts.join(' & ')}`
          : 'Tailored to your recent listening';
    }

    res.json({ quickPicks, recommendedPlaylists, basisLabel });
  } catch (err) {
    res.status(502).json({ error: 'Failed to build personalized recommendations', detail: String(err) });
  }
});

app.get('/api/ytm/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ songs: [], playlists: [] });
    return;
  }

  try {
    const ytm = await getYtm();
    const [songsRes, playlistsRes] = await Promise.allSettled([
      ytm.searchSongs(q),
      ytm.searchPlaylists(q),
    ]);

    const songs =
      songsRes.status === 'fulfilled'
        ? songsRes.value.slice(0, 20).map(normalizeSong).filter(Boolean)
        : [];

    const playlists =
      playlistsRes.status === 'fulfilled'
        ? playlistsRes.value.slice(0, 8).map((pl: any) => ({
            id: pl.playlistId,
            playlistId: pl.playlistId,
            name: pl.name || 'Playlist',
            artist: pl.artist?.name || 'YouTube Music',
            artwork: pickHighResThumb(pl.thumbnails),
          }))
        : [];

    res.json({ songs, playlists });
  } catch (err) {
    res.status(502).json({ error: 'Failed to search YT Music', detail: String(err) });
  }
});

app.get('/api/ytm/suggestions', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ suggestions: [] });
    return;
  }
  try {
    const ytm = await getYtm();
    const suggestions = await ytm.getSearchSuggestions(q);
    res.json({ suggestions: Array.isArray(suggestions) ? suggestions.slice(0, 8) : [] });
  } catch {
    res.json({ suggestions: [] });
  }
});

app.get('/api/ytm/playlist/:playlistId', async (req, res) => {
  const { playlistId } = req.params;
  if (!playlistId) {
    res.status(400).json({ error: 'playlistId is required' });
    return;
  }
  try {
    const ytm = await getYtm();
    const [metaRes, videosRes] = await Promise.allSettled([
      ytm.getPlaylist(playlistId),
      ytm.getPlaylistVideos(playlistId),
    ]);

    const meta = metaRes.status === 'fulfilled' ? (metaRes.value as any) : null;
    const tracks =
      videosRes.status === 'fulfilled'
        ? videosRes.value.map(normalizeSong).filter(Boolean)
        : [];

    res.json({
      id: playlistId,
      name: meta?.name || 'YT Music Playlist',
      description: meta?.artist?.name
        ? `Curated by ${meta.artist.name} on YouTube Music`
        : 'Live playlist fetched from YouTube Music',
      artwork: pickHighResThumb(meta?.thumbnails, tracks[0]?.artwork || ''),
      tracks,
    });
  } catch (err) {
    res.status(502).json({ error: 'Failed to load YT Music playlist', detail: String(err) });
  }
});

function buildYouTubeChannelPlaylistsUrl(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0]?.startsWith('@')) {
        return `https://www.youtube.com/${parts[0]}/playlists`;
      }
      if (parts[0] === 'channel' && parts[1]) {
        return `https://www.youtube.com/channel/${parts[1]}/playlists`;
      }
      if ((parts[0] === 'c' || parts[0] === 'user') && parts[1]) {
        return `https://www.youtube.com/${parts[0]}/${parts[1]}/playlists`;
      }
    } catch {
      return null;
    }
    return null;
  }

  if (trimmed.startsWith('@')) {
    return `https://www.youtube.com/${encodeURIComponent(trimmed).replace('%40', '@')}/playlists`;
  }
  if (/^UC[a-zA-Z0-9_-]{18,}$/.test(trimmed)) {
    return `https://www.youtube.com/channel/${trimmed}/playlists`;
  }
  return `https://www.youtube.com/@${encodeURIComponent(trimmed.replace(/^@/, ''))}/playlists`;
}

function extractYtInitialData(html: string): any | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const start = idx + marker.length;
    const end = html.indexOf(';</script>', start);
    if (end === -1) continue;
    try {
      return JSON.parse(html.slice(start, end));
    } catch {
      // try next marker
    }
  }
  return null;
}

app.get('/api/ytm/channel', async (req, res) => {
  const query = String(req.query.query || req.query.handle || '').trim();
  const targetUrl = buildYouTubeChannelPlaylistsUrl(query);
  if (!targetUrl) {
    res.status(400).json({ error: 'Valid YouTube @handle or channel URL is required' });
    return;
  }

  try {
    const resp = await fetch(targetUrl, {
      signal: AbortSignal.timeout(8000),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!resp.ok) {
      res.status(404).json({ error: 'YouTube channel not found' });
      return;
    }

    const html = await resp.text();
    const initialData = extractYtInitialData(html);
    if (!initialData) {
      res.status(502).json({ error: 'Could not parse YouTube channel data' });
      return;
    }

    const meta = initialData?.metadata?.channelMetadataRenderer;
    if (!meta?.externalId && !meta?.title) {
      res.status(404).json({ error: 'YouTube channel not found' });
      return;
    }

    const vanity: string = meta.vanityChannelUrl || '';
    const handleMatch = vanity.match(/(@[^/?#]+)/);
    const customUrl = handleMatch ? handleMatch[1] : undefined;
    const avatarThumbs = Array.isArray(meta.avatar?.thumbnails) ? meta.avatar.thumbnails : [];
    const avatar = avatarThumbs[avatarThumbs.length - 1]?.url || '';

    const seen = new Set<string>();
    const playlists: Array<{
      id: string;
      title: string;
      description: string;
      artwork: string;
      itemCount: number;
      privacyStatus: string;
    }> = [];

    const walk = (node: any) => {
      if (!node || typeof node !== 'object') return;

      const lockup = node.lockupViewModel;
      if (lockup?.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' && lockup?.contentId) {
        const id = String(lockup.contentId);
        if (!seen.has(id)) {
          seen.add(id);
          const title =
            lockup.metadata?.lockupMetadataViewModel?.title?.content || 'YouTube Playlist';
          const thumbSources =
            lockup.contentImage?.collectionThumbnailViewModel?.primaryThumbnail
              ?.thumbnailViewModel?.image?.sources || [];
          const artwork = thumbSources[thumbSources.length - 1]?.url || avatar || '';
          const overlays =
            lockup.contentImage?.collectionThumbnailViewModel?.primaryThumbnail
              ?.thumbnailViewModel?.overlays || [];
          let itemCount = 0;
          for (const ov of overlays) {
            const badges = ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges || [];
            for (const b of badges) {
              const txt = String(b?.thumbnailBadgeViewModel?.text || '');
              const num = parseInt(txt.replace(/[^\d]/g, ''), 10);
              if (Number.isFinite(num) && num > 0) {
                itemCount = num;
                break;
              }
            }
            if (itemCount > 0) break;
          }
          playlists.push({
            id,
            title,
            description: `Public playlist on ${meta.title || 'YouTube'}`,
            artwork,
            itemCount,
            privacyStatus: 'public',
          });
        }
      }

      const gridPl = node.gridPlaylistRenderer || node.playlistRenderer;
      if (gridPl?.playlistId) {
        const id = String(gridPl.playlistId);
        if (!seen.has(id)) {
          seen.add(id);
          const title =
            gridPl.title?.simpleText ||
            gridPl.title?.runs?.map((r: any) => r.text).join('') ||
            'YouTube Playlist';
          const thumbList =
            gridPl.thumbnail?.thumbnails || gridPl.thumbnails?.[0]?.thumbnails || [];
          const artwork = thumbList[thumbList.length - 1]?.url || avatar || '';
          const countText =
            gridPl.videoCountShortText?.simpleText ||
            gridPl.videoCountText?.runs?.map((r: any) => r.text).join('') ||
            '0';
          const itemCount = parseInt(String(countText).replace(/[^\d]/g, ''), 10) || 0;
          playlists.push({
            id,
            title,
            description: `Public playlist on ${meta.title || 'YouTube'}`,
            artwork,
            itemCount,
            privacyStatus: 'public',
          });
        }
      }

      for (const val of Object.values(node)) {
        if (val && typeof val === 'object') {
          walk(val);
        }
      }
    };

    walk(initialData);

    res.json({
      channel: {
        id: meta.externalId || customUrl || query,
        title: meta.title || customUrl || 'YouTube Channel',
        customUrl,
        avatar,
      },
      playlists,
    });
  } catch (err) {
    res.status(502).json({ error: 'Failed to fetch YouTube channel', detail: String(err) });
  }
});

function cleanTitleForLyrics(rawTitle: string): string {
  return rawTitle
    .replace(/\((?:official|music|lyric|lyrics|audio|video|hd|4k|live|visualizer|sped up|slowed|remaster(?:ed)?|mv|m\/v|color coded|feat\.?|ft\.?|featuring|with)[^)]*\)/gi, '')
    .replace(/\[(?:official|music|lyric|lyrics|audio|video|hd|4k|live|visualizer|mv|m\/v|lyrics?|feat\.?|ft\.?|featuring|with)[^\]]*\]/gi, '')
    .replace(/\b(?:feat\.?|ft\.?|featuring)\s+[^-|(\[]+/gi, '')
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLrc(lrcText: string): Array<{ time: number; text: string }> {
  const lines = lrcText.split(/\r?\n/);
  const parsed: Array<{ time: number; text: string }> = [];
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const line of lines) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((match = tagRegex.exec(line)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const frac = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0;
      timestamps.push(Math.max(0, Number((mins * 60 + secs + frac).toFixed(2))));
    }
    if (timestamps.length === 0) continue;

    const text = line.replace(tagRegex, '').trim();
    if (!text) continue;

    for (const time of timestamps) {
      parsed.push({ time, text });
    }
  }
  return parsed.sort((a, b) => a.time - b.time);
}

function distributePlainLyrics(lines: string[], durationSec: number): Array<{ time: number; text: string }> {
  const clean = lines.map((l) => l.trim()).filter(Boolean);
  if (clean.length === 0) return [];
  const usable = Math.max(30, durationSec - 14);
  return clean.map((text, idx) => ({
    time: Math.round(6 + (idx / clean.length) * usable),
    text,
  }));
}

interface LrcLibResult {
  syncedLyrics?: string;
  plainLyrics?: string;
  duration?: number;
}

async function queryLrcLib(
  params: URLSearchParams,
  durationSec: number
): Promise<{ lyrics: Array<{ time: number; text: string }>; source: string | null }> {
  try {
    const resp = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'YT-Music-Windows11/1.0' },
    });
    if (!resp.ok) return { lyrics: [], source: null };
    const results = (await resp.json()) as LrcLibResult[];
    if (!Array.isArray(results) || results.length === 0) {
      return { lyrics: [], source: null };
    }

    const syncedCandidates = results.filter(
      (r) => typeof r.syncedLyrics === 'string' && r.syncedLyrics.trim().length > 0
    );
    if (syncedCandidates.length > 0) {
      const bestSynced =
        durationSec > 0
          ? [...syncedCandidates].sort(
              (a, b) =>
                Math.abs((a.duration || durationSec) - durationSec) -
                Math.abs((b.duration || durationSec) - durationSec)
            )[0]
          : syncedCandidates[0];
      if (bestSynced?.syncedLyrics) {
        const parsed = parseLrc(bestSynced.syncedLyrics);
        if (parsed.length > 0) {
          return { lyrics: parsed, source: 'lrclib-synced' };
        }
      }
    }

    const plainCandidates = results.filter(
      (r) => typeof r.plainLyrics === 'string' && r.plainLyrics.trim().length > 0
    );
    if (plainCandidates.length > 0) {
      const bestPlain =
        durationSec > 0
          ? [...plainCandidates].sort(
              (a, b) =>
                Math.abs((a.duration || durationSec) - durationSec) -
                Math.abs((b.duration || durationSec) - durationSec)
            )[0]
          : plainCandidates[0];
      if (bestPlain?.plainLyrics) {
        const distributed = distributePlainLyrics(
          bestPlain.plainLyrics.split(/\r?\n/),
          durationSec || bestPlain.duration || 210
        );
        if (distributed.length > 0) {
          return { lyrics: distributed, source: 'lrclib-plain' };
        }
      }
    }
  } catch {
    // ignore timeout / network
  }
  return { lyrics: [], source: null };
}

async function fetchLrcLibLyrics(
  title: string,
  artist: string,
  durationSec: number
): Promise<{ lyrics: Array<{ time: number; text: string }>; source: string | null }> {
  const cleanedTitle = cleanTitleForLyrics(title);
  if (!cleanedTitle) return { lyrics: [], source: null };

  const cleanArtist = artist
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\b(VEVO|Official|Music|Records|Entertainment)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const isGenericArtist =
    !cleanArtist || /^(youtube|yt music|various artists|local file|unknown artist)$/i.test(cleanArtist);

  // Attempt 1: track_name + artist_name (exact structured match)
  const p1 = new URLSearchParams({ track_name: cleanedTitle });
  if (!isGenericArtist) {
    p1.set('artist_name', cleanArtist);
  }
  const r1 = await queryLrcLib(p1, durationSec);
  if (r1.lyrics.length > 0) return r1;

  // Attempt 2: Split "Artist - Song Title" format common on YouTube videos
  const dashParts = cleanedTitle.split(/\s+[-–—]\s+/);
  if (dashParts.length >= 2) {
    const guessedArtist = dashParts[0].trim();
    const guessedTrack = dashParts.slice(1).join(' - ').trim();
    if (guessedTrack) {
      const p2 = new URLSearchParams({ track_name: guessedTrack });
      if (guessedArtist) p2.set('artist_name', guessedArtist);
      const r2 = await queryLrcLib(p2, durationSec);
      if (r2.lyrics.length > 0) return r2;

      const r2Broad = await queryLrcLib(new URLSearchParams({ q: guessedTrack }), durationSec);
      if (r2Broad.lyrics.length > 0) return r2Broad;
    }
  }

  // Attempt 3: Full-text search fallback (handles channel names or swapped metadata)
  const broadQuery = !isGenericArtist ? `${cleanedTitle} ${cleanArtist}` : cleanedTitle;
  const r3 = await queryLrcLib(new URLSearchParams({ q: broadQuery }), durationSec);
  if (r3.lyrics.length > 0) return r3;

  if (!isGenericArtist) {
    const r4 = await queryLrcLib(new URLSearchParams({ q: cleanedTitle }), durationSec);
    if (r4.lyrics.length > 0) return r4;
  }

  return { lyrics: [], source: null };
}

app.get('/api/ytm/lyrics', async (req, res) => {
  const title = String(req.query.title || '').trim();
  const artist = String(req.query.artist || '').trim();
  const duration = Number(req.query.duration) || 210;
  if (!title) {
    res.json({ lyrics: [], source: null });
    return;
  }
  const result = await fetchLrcLibLyrics(title, artist, duration);
  res.json(result);
});

app.get('/api/ytm/track/:videoId', async (req, res) => {
  const { videoId } = req.params;
  let title = String(req.query.title || '').trim();
  let artist = String(req.query.artist || '').trim();
  let duration = Number(req.query.duration) || 210;

  if (!videoId) {
    res.status(400).json({ error: 'videoId is required' });
    return;
  }
  try {
    const ytm = await getYtm();

    let resolvedMeta: { title?: string; artist?: string; duration?: number; artwork?: string } | null = null;
    if (!title || /^YouTube Stream \(/i.test(title)) {
      try {
        const songInfo = await ytm.getSong(videoId);
        if (songInfo && songInfo.name) {
          title = songInfo.name;
          artist = songInfo.artist?.name || artist || 'YouTube Music';
          duration = Number(songInfo.duration) || duration;
          resolvedMeta = {
            title,
            artist,
            duration,
            artwork: pickHighResThumb(songInfo.thumbnails),
          };
        }
      } catch {
        // ignore if getSong fails
      }
    }

    const [lyricsRes, upNextRes, lrcRes] = await Promise.allSettled([
      ytm.getLyrics(videoId),
      ytm.getUpNexts(videoId),
      title ? fetchLrcLibLyrics(title, artist, duration) : Promise.resolve({ lyrics: [], source: null }),
    ]);

    const lrcData =
      lrcRes.status === 'fulfilled' ? lrcRes.value : { lyrics: [], source: null };

    const rawYtmLyrics =
      lyricsRes.status === 'fulfilled' && Array.isArray(lyricsRes.value)
        ? lyricsRes.value.filter((line: unknown): line is string => typeof line === 'string' && line.trim().length > 0)
        : [];

    let lyrics: Array<{ time: number; text: string }> = [];
    let lyricsSource: string | null = null;

    if (lrcData.source === 'lrclib-synced' && lrcData.lyrics.length > 0) {
      lyrics = lrcData.lyrics;
      lyricsSource = 'lrclib-synced';
    } else if (rawYtmLyrics.length > 0) {
      lyrics = distributePlainLyrics(rawYtmLyrics, duration);
      lyricsSource = 'ytm';
    } else if (lrcData.lyrics.length > 0) {
      lyrics = lrcData.lyrics;
      lyricsSource = lrcData.source;
    }

    const upNext =
      upNextRes.status === 'fulfilled' && Array.isArray(upNextRes.value)
        ? upNextRes.value.slice(0, 15).map(normalizeSong).filter(Boolean)
        : [];

    res.json({ lyrics, lyricsSource, upNext, trackMeta: resolvedMeta });
  } catch (err) {
    res.status(502).json({ error: 'Failed to fetch track details', detail: String(err) });
  }
});

// Pure-Node ZIP archive builder for downloading project source directly to Windows 11
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c;
}
function calcCrc32(buf: Buffer): number {
  let crc = -1;
  for (let i = 0; i < buf.length; i++) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buf[i]) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

function buildZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const crc = calcCrc32(entry.data);
    const compressed = zlib.deflateRawSync(entry.data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirSize = centralChunks.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, ...centralChunks, eocd]);
}

function collectProjectFiles(dirPath: string, relBase: string, out: Array<{ name: string; data: Buffer }>) {
  if (!fs.existsSync(dirPath)) return;
  const items = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const item of items) {
    const full = path.join(dirPath, item.name);
    const rel = relBase ? `${relBase}/${item.name}` : item.name;
    if (rel.startsWith('public/assets/aistudio')) continue;
    if (item.isDirectory()) {
      collectProjectFiles(full, rel, out);
    } else if (item.isFile()) {
      out.push({ name: `yt-music-windows11/${rel}`, data: fs.readFileSync(full) });
    }
  }
}

function collectCoreProjectEntries(): Array<{ name: string; data: Buffer }> {
  const entries: Array<{ name: string; data: Buffer }> = [];
  const rootFiles = [
    'package.json',
    'tsconfig.json',
    'vite.config.ts',
    'index.html',
    'server.ts',
    'metadata.json',
    'firebase-applet-config.json',
    'firestore.rules',
    'firebase-blueprint.json',
    'eslint.config.mjs',
  ];
  for (const file of rootFiles) {
    const full = path.join(APP_ROOT, file);
    if (fs.existsSync(full)) {
      entries.push({ name: `yt-music-windows11/${file}`, data: fs.readFileSync(full) });
    }
  }
  collectProjectFiles(path.join(APP_ROOT, 'src'), 'src', entries);
  collectProjectFiles(path.join(APP_ROOT, 'public'), 'public', entries);
  collectProjectFiles(path.join(APP_ROOT, 'electron'), 'electron', entries);
  collectProjectFiles(path.join(APP_ROOT, '.github'), '.github', entries);
  return entries;
}

const LOCKED_UPDATE_SOURCE_URL = 'https://github.com/Awaaninajaawang/YT-music';
const UPDATER_CONFIG_PATH = path.join(DATA_DIR, '.ytm-updater.json');

interface UpdaterConfig {
  sourceUrl: string;
  githubToken?: string;
  autoCheck: boolean;
  autoInstall: boolean;
  installedHash?: string;
  lastCheckedAt?: number;
}

interface BuildManifest {
  version: string;
  buildHash: string;
  dependenciesHash: string;
  fileCount: number;
  generatedAt: number;
}

let cachedManifest: { value: BuildManifest; expiresAt: number } | null = null;

function readPackageDepsHash(pkgRaw?: string): { version: string; dependenciesHash: string } {
  try {
    const raw = pkgRaw ?? fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as {
      version?: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const depsHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          dependencies: parsed.dependencies ?? {},
          devDependencies: parsed.devDependencies ?? {},
        })
      )
      .digest('hex')
      .slice(0, 12);
    return { version: parsed.version || '0.0.0', dependenciesHash: depsHash };
  } catch {
    return { version: '0.0.0', dependenciesHash: 'unknown' };
  }
}

function computeLocalBuildManifest(forceRefresh = false): BuildManifest {
  const now = Date.now();
  if (!forceRefresh && cachedManifest && cachedManifest.expiresAt > now) {
    return cachedManifest.value;
  }
  const entries = collectCoreProjectEntries().sort((a, b) => a.name.localeCompare(b.name));
  const hash = crypto.createHash('sha256');
  for (const entry of entries) {
    const fileHash = crypto.createHash('sha256').update(entry.data).digest('hex');
    hash.update(`${entry.name}:${fileHash}\n`);
  }
  const { version, dependenciesHash } = readPackageDepsHash();
  const manifest: BuildManifest = {
    version,
    buildHash: hash.digest('hex').slice(0, 12),
    dependenciesHash,
    fileCount: entries.length,
    generatedAt: now,
  };
  cachedManifest = { value: manifest, expiresAt: now + 5000 };
  return manifest;
}

function loadUpdaterConfig(): UpdaterConfig {
  const envToken = (process.env.YTM_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim() || undefined;
  const defaults: UpdaterConfig = {
    sourceUrl: LOCKED_UPDATE_SOURCE_URL,
    githubToken: envToken,
    autoCheck: true,
    autoInstall: false,
  };
  try {
    if (fs.existsSync(UPDATER_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(UPDATER_CONFIG_PATH, 'utf8')) as Partial<UpdaterConfig>;
      return {
        sourceUrl: LOCKED_UPDATE_SOURCE_URL,
        githubToken:
          typeof parsed.githubToken === 'string' && parsed.githubToken.trim()
            ? parsed.githubToken.trim()
            : envToken,
        autoCheck: typeof parsed.autoCheck === 'boolean' ? parsed.autoCheck : true,
        autoInstall: typeof parsed.autoInstall === 'boolean' ? parsed.autoInstall : false,
        installedHash: typeof parsed.installedHash === 'string' ? parsed.installedHash : undefined,
        lastCheckedAt: typeof parsed.lastCheckedAt === 'number' ? parsed.lastCheckedAt : undefined,
      };
    }
  } catch {
    // ignore corrupt config
  }
  return defaults;
}

function saveUpdaterConfig(next: UpdaterConfig) {
  try {
    fs.writeFileSync(
      UPDATER_CONFIG_PATH,
      JSON.stringify({ ...next, sourceUrl: LOCKED_UPDATE_SOURCE_URL }, null, 2),
      'utf8'
    );
  } catch {
    // ignore write failures
  }
}

app.get('/api/download-project', (_req, res) => {
  try {
    const entries = collectCoreProjectEntries();
    const manifest = computeLocalBuildManifest();
    const seedSourceUrl = LOCKED_UPDATE_SOURCE_URL;

    entries.push({
      name: 'yt-music-windows11/.npmrc',
      data: Buffer.from('legacy-peer-deps=true\r\n', 'utf8'),
    });

    entries.push({
      name: 'yt-music-windows11/.ytm-updater.json',
      data: Buffer.from(
        JSON.stringify(
          {
            sourceUrl: seedSourceUrl,
            autoCheck: true,
            autoInstall: false,
            installedHash: manifest.buildHash,
          },
          null,
          2
        ) + '\r\n',
        'utf8'
      ),
    });

    const nodeBootstrapLines = [
      '@echo off',
      'cd /d "%~dp0"',
      'set "PATH=%ProgramFiles%\\nodejs;%LocalAppData%\\Programs\\nodejs;%APPDATA%\\npm;%PATH%"',
      'where node >nul 2>nul',
      'if %errorlevel% equ 0 goto :has_node',
      'echo Node.js belum ditemukan. Mencoba install Node.js LTS via winget...',
      'where winget >nul 2>nul',
      'if %errorlevel% neq 0 goto :no_node',
      'winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements',
      'set "PATH=%ProgramFiles%\\nodejs;%LocalAppData%\\Programs\\nodejs;%APPDATA%\\npm;%PATH%"',
      'where node >nul 2>nul',
      'if %errorlevel% equ 0 goto :has_node',
      ':no_node',
      'echo.',
      'echo [!] Node.js belum terdeteksi di Windows Anda.',
      'echo     Download dan install Node.js LTS dari: https://nodejs.org',
      'echo     Setelah terinstall, jalankan lagi file ini.',
      'echo.',
      'pause',
      'exit /b 1',
      ':has_node',
      'echo Node.js terdeteksi:',
      'node -v',
    ];

    const batContent = [
      ...nodeBootstrapLines,
      'title YT Music for Windows 11',
      'if exist "node_modules\\ytmusic-api" goto :start_web',
      'echo Installing dependencies...',
      'call npm install --legacy-peer-deps',
      'if %errorlevel% neq 0 goto :failed',
      ':start_web',
      'echo Starting YT Music for Windows 11 at http://localhost:3000 ...',
      'start "" http://localhost:3000',
      ':run_web_loop',
      'call npm run dev',
      'if %errorlevel% equ 42 goto :run_web_loop',
      'if %errorlevel% neq 0 goto :failed',
      'goto :eof',
      ':failed',
      'echo.',
      'echo [!] Terjadi error saat menjalankan aplikasi. Lihat pesan di atas.',
      'pause',
      'exit /b 1',
      '',
    ].join('\r\n');
    entries.push({
      name: 'yt-music-windows11/start-windows.bat',
      data: Buffer.from(batContent, 'utf8'),
    });

    const electronBatContent = [
      ...nodeBootstrapLines,
      'title YT Music for Windows 11 (Electron)',
      'if exist "node_modules\\ytmusic-api" goto :check_electron',
      'echo Installing app dependencies...',
      'call npm install --legacy-peer-deps',
      'if %errorlevel% neq 0 goto :failed',
      ':check_electron',
      'if exist "node_modules\\electron" goto :launch_electron',
      'echo Installing Electron runtime...',
      'call npm install -D electron --legacy-peer-deps',
      'if %errorlevel% neq 0 goto :failed',
      ':launch_electron',
      'echo Launching YT Music for Windows 11 Desktop Window...',
      'call npx electron electron/main.cjs',
      'if %errorlevel% equ 42 goto :launch_electron',
      'if %errorlevel% neq 0 goto :failed',
      'goto :eof',
      ':failed',
      'echo.',
      'echo [!] Terjadi error saat menjalankan Electron. Lihat pesan di atas.',
      'pause',
      'exit /b 1',
      '',
    ].join('\r\n');
    entries.push({
      name: 'yt-music-windows11/start-electron.bat',
      data: Buffer.from(electronBatContent, 'utf8'),
    });

    const shortcutBatContent = [
      '@echo off',
      'cd /d "%~dp0"',
      'title Create YT Music Shortcut',
      'powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $dir = (Get-Location).Path; $target = Join-Path $dir \'node_modules\\electron\\dist\\electron.exe\'; if (!(Test-Path $target)) { Write-Host \'Electron belum terinstall. Jalankan start-electron.bat dulu.\' -ForegroundColor Red; exit 1 }; $icon = Join-Path $dir \'public\\icon.ico\'; foreach ($dest in @([Environment]::GetFolderPath(\'Desktop\'), (Join-Path $env:APPDATA \'Microsoft\\Windows\\Start Menu\\Programs\'))) { $sc = $ws.CreateShortcut((Join-Path $dest \'YT Music.lnk\')); $sc.TargetPath = $target; $sc.Arguments = \'electron/main.cjs\'; $sc.WorkingDirectory = $dir; if (Test-Path $icon) { $sc.IconLocation = $icon }; $sc.Description = \'YT Music for Windows 11\'; $sc.Save() }; Write-Host \'Shortcut YT Music berhasil dibuat di Desktop & Start Menu!\' -ForegroundColor Green"',
      'pause',
      '',
    ].join('\r\n');
    entries.push({
      name: 'yt-music-windows11/create-shortcut.bat',
      data: Buffer.from(shortcutBatContent, 'utf8'),
    });

    const buildExeBatContent = [
      ...nodeBootstrapLines,
      'title Build YT Music Portable (.exe)',
      'if exist "node_modules\\ytmusic-api" goto :install_builder',
      'echo Installing app dependencies...',
      'call npm install --legacy-peer-deps',
      'if %errorlevel% neq 0 goto :failed',
      ':install_builder',
      'if exist "node_modules\\electron-builder" if exist "node_modules\\electron" goto :build_exe',
      'echo Installing Electron and electron-builder...',
      'call npm install --no-save --legacy-peer-deps electron electron-builder',
      'if %errorlevel% neq 0 goto :failed',
      ':build_exe',
      'echo Building frontend and backend bundle...',
      'call npm run build',
      'if %errorlevel% neq 0 goto :failed',
      'call npm run build:server',
      'if %errorlevel% neq 0 goto :failed',
      'echo Packaging standalone Portable .exe (not installer)...',
      'call npx electron-builder --win portable --publish never',
      'if %errorlevel% neq 0 goto :failed',
      'echo.',
      'echo [OK] Portable EXE siap di: dist-exe\\YT-Music-Windows11-Portable.exe',
      'if exist "dist-exe" explorer "%~dp0dist-exe"',
      'pause',
      'goto :eof',
      ':failed',
      'echo.',
      'echo [!] Gagal membuild Portable EXE. Lihat error di atas.',
      'pause',
      'exit /b 1',
      '',
    ].join('\r\n');
    entries.push({
      name: 'yt-music-windows11/build-portable-exe.bat',
      data: Buffer.from(buildExeBatContent, 'utf8'),
    });

    const zipBuf = buildZipBuffer(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="yt-music-windows11.zip"');
    res.send(zipBuf);
  } catch (err) {
    res.status(500).json({ error: 'Failed to package ZIP archive', detail: String(err) });
  }
});

app.get('/api/download-portable-exe', async (_req, res) => {
  try {
    const localExePath = path.join(APP_ROOT, 'dist-exe', 'YT-Music-Windows11-Portable.exe');
    if (fs.existsSync(localExePath)) {
      const stat = fs.statSync(localExePath);
      res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="YT-Music-Windows11-Portable.exe"'
      );
      res.setHeader('Content-Length', String(stat.size));
      fs.createReadStream(localExePath).pipe(res);
      return;
    }

    const gh = parseGitHubRepoUrl(LOCKED_UPDATE_SOURCE_URL);
    if (!gh) {
      return res.status(404).json({
        needsBuild: true,
        error: 'No portable .exe build source configured.',
      });
    }

    const cfg = loadUpdaterConfig();
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'yt-music-windows11-updater',
    };
    if (cfg.githubToken) {
      headers.Authorization = `Bearer ${cfg.githubToken}`;
    }

    const releasesRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/releases?per_page=10`,
      { headers }
    );
    if (!releasesRes.ok) {
      return res.status(404).json({
        needsBuild: true,
        error: cfg.githubToken
          ? `Could not check GitHub Releases (HTTP ${releasesRes.status}). Sync/push to GitHub to run the "Build Windows Portable (.exe)" workflow, or run build-portable-exe.bat from the .zip on Windows.`
          : 'No portable .exe release is accessible yet (add a GitHub token if private, or sync/push to GitHub so Actions builds the portable .exe).',
      });
    }

    const releases = (await releasesRes.json()) as Array<{
      assets?: Array<{ name?: string; url?: string; size?: number }>;
    }>;

    let chosenAsset: { name: string; url: string; size?: number } | null = null;
    for (const rel of releases) {
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const exact = assets.find(
        (a) =>
          typeof a.name === 'string' &&
          typeof a.url === 'string' &&
          a.name.toLowerCase().endsWith('.exe') &&
          a.name.toLowerCase().includes('portable')
      );
      const anyExe =
        exact ||
        assets.find(
          (a) => typeof a.name === 'string' && typeof a.url === 'string' && a.name.toLowerCase().endsWith('.exe')
        );
      if (anyExe && anyExe.name && anyExe.url) {
        chosenAsset = { name: anyExe.name, url: anyExe.url, size: anyExe.size };
        break;
      }
    }

    if (!chosenAsset) {
      // Fallback 1: check recent GitHub Actions artifacts (in case workflow uploaded artifact without release)
      try {
        const artRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/actions/artifacts?per_page=10`,
          { headers }
        );
        if (artRes.ok) {
          const artJson = (await artRes.json()) as {
            artifacts?: Array<{
              name?: string;
              archive_download_url?: string;
              expired?: boolean;
            }>;
          };
          const match = (artJson.artifacts || []).find(
            (a) =>
              !a.expired &&
              typeof a.name === 'string' &&
              typeof a.archive_download_url === 'string' &&
              a.name.toLowerCase().includes('portable')
          );
          if (match?.archive_download_url) {
            const zipRes = await fetch(match.archive_download_url, {
              headers,
              redirect: 'follow',
            });
            if (zipRes.ok) {
              const zipBuf = Buffer.from(await zipRes.arrayBuffer());
              const entries = parseZipEntries(zipBuf);
              const exeEntry = entries.find((e) => e.name.toLowerCase().endsWith('.exe'));
              if (exeEntry) {
                res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
                res.setHeader(
                  'Content-Disposition',
                  'attachment; filename="YT-Music-Windows11-Portable.exe"'
                );
                res.setHeader('Content-Length', String(exeEntry.data.length));
                res.send(exeEntry.data);
                return;
              }
            }
          }
        }
      } catch {
        // ignore artifact lookup failures and check workflow status below
      }

      // Fallback 2: check latest workflow run status for clear diagnostics
      let statusHint =
        'No portable .exe has been built on GitHub yet. Sync/push this project to GitHub to run the "Build Windows Portable (.exe)" workflow, or extract the .zip and run build-portable-exe.bat on Windows.';
      try {
        const runsRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/actions/runs?per_page=3`,
          { headers }
        );
        if (runsRes.ok) {
          const runsJson = (await runsRes.json()) as {
            workflow_runs?: Array<{
              name?: string;
              status?: string;
              conclusion?: string | null;
            }>;
          };
          const latestRun = (runsJson.workflow_runs || [])[0];
          if (latestRun) {
            if (latestRun.status === 'in_progress' || latestRun.status === 'queued') {
              statusHint = `GitHub Actions ("${latestRun.name || 'Build Windows Portable (.exe)'}") is currently ${latestRun.status}. Wait ~1–2 minutes for it to finish, then click Download Portable (.exe) again.`;
            } else if (latestRun.conclusion && latestRun.conclusion !== 'success') {
              statusHint = `The latest GitHub Actions build ended with "${latestRun.conclusion}". Sync/push the updated workflow fix to GitHub to trigger a fresh build, or run build-portable-exe.bat from the .zip on Windows.`;
            }
          }
        }
      } catch {
        // ignore run status lookup failure
      }

      return res.status(404).json({
        needsBuild: true,
        error: statusHint,
      });
    }

    const assetHeaders: Record<string, string> = {
      Accept: 'application/octet-stream',
      'User-Agent': 'yt-music-windows11-updater',
    };
    if (cfg.githubToken) {
      assetHeaders.Authorization = `Bearer ${cfg.githubToken}`;
    }

    const binRes = await fetch(chosenAsset.url, { headers: assetHeaders, redirect: 'follow' });
    if (!binRes.ok) {
      return res.status(502).json({
        error: `Failed to download portable .exe from GitHub Release (HTTP ${binRes.status}).`,
      });
    }

    const buf = Buffer.from(await binRes.arrayBuffer());
    res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${chosenAsset.name.replace(/[^A-Za-z0-9._-]/g, '_')}"`
    );
    res.setHeader('Content-Length', String(buf.length));
    res.send(buf);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to prepare portable .exe download',
    });
  }
});

// Pure-Node Discord Rich Presence IPC Manager ("Amerta's")
const DISCORD_RPC_TITLE = "Amerta's";
const DEFAULT_DISCORD_SMALL_IMAGE = 'https://music.youtube.com/img/favicon_144.png';
const DISCORD_CONFIG_PATH = path.join(DATA_DIR, '.ytm-discord-rpc.json');

interface DiscordTrackPayload {
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  youtubeId?: string;
}

type DiscordRpcConnectionState =
  | 'disabled'
  | 'needs_client_id'
  | 'waiting_for_discord'
  | 'connecting'
  | 'connected'
  | 'error';

class DiscordIpcManager {
  enabled = true;
  clientId = '';
  smallImage = DEFAULT_DISCORD_SMALL_IMAGE;
  status: DiscordRpcConnectionState = 'needs_client_id';
  discordUser: string | null = null;
  lastError: string | null = null;
  currentTrack: DiscordTrackPayload | null = null;

  private socket: net.Socket | null = null;
  private handshakeComplete = false;
  private recvBuffer = Buffer.alloc(0);
  private reconnectTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.loadPersistedConfig();
    this.updateDerivedStatus();
  }

  private loadPersistedConfig() {
    try {
      if (fs.existsSync(DISCORD_CONFIG_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(DISCORD_CONFIG_PATH, 'utf8'));
        if (typeof parsed.enabled === 'boolean') this.enabled = parsed.enabled;
        if (typeof parsed.clientId === 'string' && parsed.clientId.trim()) {
          this.clientId = parsed.clientId.trim();
        }
        if (typeof parsed.smallImage === 'string') {
          this.smallImage = parsed.smallImage.trim();
        }
      }
    } catch {
      // ignore invalid config
    }
  }

  private savePersistedConfig() {
    try {
      fs.writeFileSync(
        DISCORD_CONFIG_PATH,
        JSON.stringify(
          { enabled: this.enabled, clientId: this.clientId, smallImage: this.smallImage },
          null,
          2
        ),
        'utf8'
      );
    } catch {
      // ignore read-only fs errors
    }
  }

  private updateDerivedStatus() {
    if (!this.enabled) {
      this.status = 'disabled';
    } else if (!this.clientId) {
      this.status = 'needs_client_id';
    } else if (!this.socket) {
      this.status = 'waiting_for_discord';
    }
  }

  private encodeFrame(op: number, payload: unknown): Buffer {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const frame = Buffer.alloc(8 + body.length);
    frame.writeUInt32LE(op, 0);
    frame.writeUInt32LE(body.length, 4);
    body.copy(frame, 8);
    return frame;
  }

  private sendFrame(op: number, payload: unknown): boolean {
    if (!this.socket || this.socket.destroyed) return false;
    try {
      this.socket.write(this.encodeFrame(op, payload));
      return true;
    } catch {
      return false;
    }
  }

  private getPipeCandidates(): string[] {
    const candidates: string[] = [];
    if (process.platform === 'win32') {
      for (let i = 0; i < 10; i++) {
        candidates.push(`\\\\.\\pipe\\discord-ipc-${i}`);
      }
    } else {
      const dirs = [
        process.env.XDG_RUNTIME_DIR,
        process.env.TMPDIR,
        process.env.TMP,
        process.env.TEMP,
        '/tmp',
      ].filter((d): d is string => Boolean(d));
      for (const dir of dirs) {
        for (let i = 0; i < 10; i++) {
          candidates.push(path.join(dir, `discord-ipc-${i}`));
        }
      }
    }
    return candidates;
  }

  private disconnect(nextState?: DiscordRpcConnectionState) {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        if (this.handshakeComplete) {
          this.sendFrame(1, {
            cmd: 'SET_ACTIVITY',
            args: { pid: process.pid, activity: null },
            nonce: crypto.randomUUID(),
          });
        }
        this.socket.destroy();
      } catch {
        // ignore
      }
      this.socket = null;
    }
    this.handshakeComplete = false;
    this.discordUser = null;
    this.recvBuffer = Buffer.alloc(0);
    if (nextState) {
      this.status = nextState;
    } else {
      this.updateDerivedStatus();
    }
  }

  private scheduleReconnect() {
    if (!this.enabled || !this.clientId || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.ensureConnected();
    }, 8000);
  }

  async ensureConnected(): Promise<void> {
    if (!this.enabled) {
      this.disconnect('disabled');
      return;
    }
    if (!this.clientId) {
      this.disconnect('needs_client_id');
      return;
    }
    if (this.socket && !this.socket.destroyed) return;

    this.status = 'connecting';
    this.lastError = null;
    const pipes = this.getPipeCandidates();

    for (const pipePath of pipes) {
      const connected = await new Promise<net.Socket | null>((resolve) => {
        const sock = net.connect(pipePath);
        const timeout = setTimeout(() => {
          sock.destroy();
          resolve(null);
        }, 400);
        sock.once('connect', () => {
          clearTimeout(timeout);
          resolve(sock);
        });
        sock.once('error', () => {
          clearTimeout(timeout);
          sock.destroy();
          resolve(null);
        });
      });

      if (connected) {
        this.attachSocket(connected);
        return;
      }
    }

    this.status = 'waiting_for_discord';
    this.lastError = 'Discord Desktop tidak terdeteksi di perangkat ini.';
    this.scheduleReconnect();
  }

  private attachSocket(sock: net.Socket) {
    this.socket = sock;
    this.handshakeComplete = false;
    this.recvBuffer = Buffer.alloc(0);

    sock.on('data', (chunk) => {
      this.recvBuffer = Buffer.concat([this.recvBuffer, chunk]);
      while (this.recvBuffer.length >= 8) {
        const op = this.recvBuffer.readUInt32LE(0);
        const len = this.recvBuffer.readUInt32LE(4);
        if (this.recvBuffer.length < 8 + len) break;
        const bodyBuf = this.recvBuffer.subarray(8, 8 + len);
        this.recvBuffer = this.recvBuffer.subarray(8 + len);
        this.handleIncomingFrame(op, bodyBuf);
      }
    });

    sock.on('error', (err) => {
      this.lastError = err.message;
    });

    sock.on('close', () => {
      const wasConnected = this.handshakeComplete;
      this.socket = null;
      this.handshakeComplete = false;
      this.discordUser = null;
      if (!this.enabled) {
        this.status = 'disabled';
      } else if (!this.clientId) {
        this.status = 'needs_client_id';
      } else {
        this.status = 'waiting_for_discord';
        if (!wasConnected && !this.lastError) {
          this.lastError = 'Handshake ditolak Discord — pastikan Application ID valid.';
        }
        this.scheduleReconnect();
      }
    });

    // OP_HANDSHAKE = 0
    this.sendFrame(0, { v: 1, client_id: this.clientId });
  }

  private handleIncomingFrame(op: number, bodyBuf: Buffer) {
    if (op === 2) {
      this.socket?.destroy();
      return;
    }
    if (op === 3) {
      this.sendFrame(4, {});
      return;
    }
    try {
      const msg = JSON.parse(bodyBuf.toString('utf8'));
      if (msg?.cmd === 'DISPATCH' && msg?.evt === 'READY') {
        this.handshakeComplete = true;
        this.status = 'connected';
        this.lastError = null;
        const u = msg?.data?.user;
        this.discordUser = u?.global_name || u?.username || 'Discord User';
        if (this.currentTrack) {
          this.pushActivity(this.currentTrack);
        }
      } else if (msg?.evt === 'ERROR') {
        this.lastError = msg?.data?.message || 'Discord RPC error';
        if (msg?.cmd === 'SET_ACTIVITY' && this.currentTrack) {
          this.pushActivity(this.currentTrack, true);
        }
      }
    } catch {
      // ignore malformed frame
    }
  }

  private pushActivity(track: DiscordTrackPayload | null, safeFallback = false) {
    if (!this.enabled || !this.handshakeComplete || !this.socket) return;

    if (!track) {
      this.sendFrame(1, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: null },
        nonce: crypto.randomUUID(),
      });
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const posSec = Math.max(0, Math.floor(track.currentTime || 0));
    const durSec = Math.max(posSec + 1, Math.floor(track.duration || 210));
    const artwork =
      track.artwork && /^https?:\/\//i.test(track.artwork) ? track.artwork : undefined;

    const formatTimer = (sec: number) => {
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      return `${m}:${s.toString().padStart(2, '0')}`;
    };

    const progressLabel = ` (${formatTimer(posSec)} / ${formatTimer(durSec)})`;
    const artistPrefix = `by ${track.artist || 'YT Music Artist'}`;
    const maxArtistLen = Math.max(10, 128 - progressLabel.length);
    const combinedState = `${artistPrefix.slice(0, maxArtistLen)}${progressLabel}`;

    const activity: Record<string, unknown> = {
      details: (track.title || 'Unknown Track').slice(0, 128),
      state: combinedState.slice(0, 128),
      instance: false,
      assets: {
        ...(artwork ? { large_image: artwork } : {}),
        large_text: (track.album || DISCORD_RPC_TITLE).slice(0, 128),
        ...(this.smallImage ? { small_image: this.smallImage } : {}),
        small_text: track.isPlaying
          ? `${DISCORD_RPC_TITLE} · ${formatTimer(posSec)} / ${formatTimer(durSec)}`
          : `${DISCORD_RPC_TITLE} · Paused (${formatTimer(posSec)} / ${formatTimer(durSec)})`,
      },
    };

    if (track.isPlaying) {
      activity.timestamps = {
        start: nowSec - posSec,
        end: nowSec - posSec + durSec,
      };
    }

    if (!safeFallback) {
      activity.type = 2; // Listening
      activity.name = DISCORD_RPC_TITLE;
      if (track.youtubeId) {
        activity.buttons = [
          {
            label: 'Listen on YT Music',
            url: `https://music.youtube.com/watch?v=${track.youtubeId}`,
          },
        ];
      }
    }

    this.sendFrame(1, {
      cmd: 'SET_ACTIVITY',
      args: { pid: process.pid, activity },
      nonce: crypto.randomUUID(),
    });
  }

  async configure(opts: { enabled?: boolean; clientId?: string; smallImage?: string }) {
    if (typeof opts.enabled === 'boolean') {
      this.enabled = opts.enabled;
    }
    if (typeof opts.clientId === 'string') {
      const cleaned = opts.clientId.trim();
      if (cleaned !== this.clientId) {
        this.clientId = cleaned;
        this.disconnect();
      }
    }
    if (typeof opts.smallImage === 'string') {
      this.smallImage = opts.smallImage.trim();
    }
    this.savePersistedConfig();

    if (!this.enabled) {
      this.disconnect('disabled');
      return;
    }
    if (!this.clientId) {
      this.disconnect('needs_client_id');
      return;
    }
    await this.ensureConnected();
    if (this.handshakeComplete && this.currentTrack) {
      this.pushActivity(this.currentTrack);
    }
  }

  async setActivity(track: DiscordTrackPayload | null) {
    this.currentTrack = track;
    if (!this.enabled || !this.clientId) {
      this.updateDerivedStatus();
      return;
    }
    if (!this.handshakeComplete) {
      await this.ensureConnected();
    }
    this.pushActivity(track);
  }

  getStatus() {
    this.updateDerivedStatus();
    return {
      enabled: this.enabled,
      clientId: this.clientId,
      smallImage: this.smallImage,
      hasClientId: Boolean(this.clientId),
      status: this.status,
      discordUser: this.discordUser,
      lastError: this.lastError,
      activityTitle: DISCORD_RPC_TITLE,
      currentTrack: this.currentTrack,
    };
  }
}

const discordRpc = new DiscordIpcManager();

app.get('/api/discord-rpc/status', (_req, res) => {
  res.json(discordRpc.getStatus());
});

app.post('/api/discord-rpc/config', async (req, res) => {
  const { enabled, clientId, smallImage } = req.body || {};
  await discordRpc.configure({
    enabled: typeof enabled === 'boolean' ? enabled : undefined,
    clientId: typeof clientId === 'string' ? clientId : undefined,
    smallImage: typeof smallImage === 'string' ? smallImage : undefined,
  });
  res.json(discordRpc.getStatus());
});

app.post('/api/discord-rpc/activity', async (req, res) => {
  const { track } = req.body || {};
  await discordRpc.setActivity(track || null);
  res.json(discordRpc.getStatus());
});

interface StreamOverlayLyricLine {
  time: number;
  text: string;
}

interface StreamOverlaySnapshot {
  trackId: string | null;
  title: string;
  artist: string;
  album: string;
  artwork: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  accentColor: string;
  theme: 'dark' | 'light';
  lyrics: StreamOverlayLyricLine[];
  updatedAt: number;
}

let streamOverlayState: StreamOverlaySnapshot = {
  trackId: null,
  title: '',
  artist: '',
  album: '',
  artwork: '',
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  accentColor: '#e11d48',
  theme: 'dark',
  lyrics: [],
  updatedAt: Date.now(),
};

const streamOverlayClients = new Set<express.Response>();

function getInterpolatedOverlayState(): StreamOverlaySnapshot {
  if (!streamOverlayState.isPlaying || streamOverlayState.duration <= 0) {
    return streamOverlayState;
  }
  const elapsed = Math.max(0, (Date.now() - streamOverlayState.updatedAt) / 1000);
  return {
    ...streamOverlayState,
    currentTime: Math.min(streamOverlayState.duration, streamOverlayState.currentTime + elapsed),
  };
}

app.get('/api/stream-overlay', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.json(getInterpolatedOverlayState());
});

app.post('/api/stream-overlay', (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Partial<StreamOverlaySnapshot>;
  const rawLyrics = Array.isArray(body.lyrics) ? body.lyrics : [];
  const lyrics: StreamOverlayLyricLine[] = rawLyrics
    .filter(
      (line): line is StreamOverlayLyricLine =>
        Boolean(line) &&
        typeof line === 'object' &&
        typeof line.time === 'number' &&
        Number.isFinite(line.time) &&
        typeof line.text === 'string'
    )
    .slice(0, 500)
    .map((line) => ({ time: Math.max(0, line.time), text: line.text }));

  streamOverlayState = {
    trackId: typeof body.trackId === 'string' ? body.trackId : null,
    title: typeof body.title === 'string' ? body.title : '',
    artist: typeof body.artist === 'string' ? body.artist : '',
    album: typeof body.album === 'string' ? body.album : '',
    artwork: typeof body.artwork === 'string' ? body.artwork : '',
    isPlaying: Boolean(body.isPlaying),
    currentTime:
      typeof body.currentTime === 'number' && Number.isFinite(body.currentTime)
        ? Math.max(0, body.currentTime)
        : 0,
    duration:
      typeof body.duration === 'number' && Number.isFinite(body.duration)
        ? Math.max(0, body.duration)
        : 0,
    accentColor:
      typeof body.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentColor)
        ? body.accentColor
        : '#e11d48',
    theme: body.theme === 'light' ? 'light' : 'dark',
    lyrics,
    updatedAt: Date.now(),
  };

  const payload = `data: ${JSON.stringify(streamOverlayState)}\n\n`;
  for (const client of streamOverlayClients) {
    try {
      client.write(payload);
    } catch {
      streamOverlayClients.delete(client);
    }
  }
  res.json({ ok: true });
});

app.get('/api/stream-overlay/events', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  streamOverlayClients.add(res);
  res.write(`data: ${JSON.stringify(getInterpolatedOverlayState())}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      streamOverlayClients.delete(res);
    }
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    streamOverlayClients.delete(res);
  });
});

// Pure-Node In-Place Auto-Updater (ZIP extractor + GitHub/Server remote update support)
function parseZipEntries(zipBuf: Buffer): Array<{ name: string; data: Buffer }> {
  if (zipBuf.length < 22) {
    throw new Error('Archive is too small to be a valid ZIP file');
  }

  let eocdOffset = -1;
  const searchStart = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= searchStart; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP file (End of Central Directory not found)');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const rawEntries: Array<{ name: string; data: Buffer }> = [];

  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > zipBuf.length || zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Corrupted ZIP Central Directory header');
    }
    const method = zipBuf.readUInt16LE(cursor + 10);
    const expectedCrc = zipBuf.readUInt32LE(cursor + 16);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);

    const rawName = zipBuf
      .subarray(cursor + 46, cursor + 46 + nameLen)
      .toString('utf8')
      .replace(/\\/g, '/');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (!rawName || rawName.endsWith('/')) continue;

    if (localHeaderOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Corrupted ZIP Local File Header for ${rawName}`);
    }
    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuf.length) {
      throw new Error(`Truncated ZIP entry data for ${rawName}`);
    }

    const compressedBuf = zipBuf.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (method === 0) {
      data = Buffer.from(compressedBuf);
    } else if (method === 8) {
      data = zlib.inflateRawSync(compressedBuf);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for ${rawName}`);
    }

    if (calcCrc32(data) !== expectedCrc) {
      throw new Error(`CRC32 checksum mismatch for ${rawName}`);
    }
    rawEntries.push({ name: rawName, data });
  }

  if (rawEntries.length === 0) {
    throw new Error('ZIP archive contains no files');
  }

  // Strip shared top-level folder prefix (e.g., "yt-music-windows11/" or GitHub "owner-repo-sha/")
  const firstSegments = new Set(
    rawEntries.map((e) => {
      const idx = e.name.indexOf('/');
      return idx > 0 ? e.name.slice(0, idx) : '';
    })
  );
  const sharedRoot = firstSegments.size === 1 ? Array.from(firstSegments)[0] : '';
  const prefix = sharedRoot ? `${sharedRoot}/` : '';

  return rawEntries.map((e) => ({
    name: prefix && e.name.startsWith(prefix) ? e.name.slice(prefix.length) : e.name,
    data: e.data,
  }));
}

const PROTECTED_UPDATE_PREFIXES = ['node_modules/', '.git/', 'dist/', 'dev-dist/', 'dist-server/', 'dist-exe/'];
const PROTECTED_UPDATE_FILES = new Set([
  '.env',
  '.env.local',
  '.ytm-discord-rpc.json',
  '.ytm-updater.json',
]);

function isLocalhostRequest(req: express.Request): boolean {
  const host = (req.hostname || '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function runNpmInstall(): Promise<void> {
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    const cmd = isWin ? 'cmd.exe' : 'npm';
    const args = isWin
      ? ['/c', 'npm', 'install', '--legacy-peer-deps']
      : ['install', '--legacy-peer-deps'];
    const child = spawn(cmd, args, {
      cwd: APP_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    child.stderr?.on('data', (d) => {
      stderr += String(d);
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`npm install exited with code ${code}: ${stderr.slice(-400)}`));
    });
  });
}

async function applyUpdateZipBuffer(
  zipBuf: Buffer,
  overrideHash?: string
): Promise<{
  filesWritten: number;
  depsChanged: boolean;
  manifest: BuildManifest;
}> {
  const entries = parseZipEntries(zipBuf);
  const hasAppFiles = entries.some(
    (e) => e.name === 'package.json' || e.name === 'server.ts' || e.name.startsWith('src/')
  );
  if (!hasAppFiles) {
    throw new Error('ZIP does not appear to be a YT Music for Windows 11 bundle');
  }

  const oldDepsHash = readPackageDepsHash().dependenciesHash;
  const resolvedRoot = path.resolve(APP_ROOT);
  let filesWritten = 0;

  for (const entry of entries) {
    const cleanRel = entry.name.replace(/^\/+/, '');
    if (!cleanRel || cleanRel.includes('\0')) continue;
    if (PROTECTED_UPDATE_FILES.has(cleanRel)) continue;
    if (PROTECTED_UPDATE_PREFIXES.some((p) => cleanRel.startsWith(p))) continue;
    if (cleanRel.split('/').some((seg) => seg === '..')) {
      throw new Error(`Unsafe path in archive: ${cleanRel}`);
    }

    const destPath = path.resolve(resolvedRoot, cleanRel);
    if (!destPath.startsWith(resolvedRoot + path.sep)) {
      throw new Error(`Path escapes project directory: ${cleanRel}`);
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, entry.data);
    filesWritten++;
  }

  const newDepsHash = readPackageDepsHash().dependenciesHash;
  const depsChanged = oldDepsHash !== newDepsHash;
  if (depsChanged) {
    await runNpmInstall();
  }

  cachedManifest = null;
  const manifest = computeLocalBuildManifest(true);
  const cfg = loadUpdaterConfig();
  saveUpdaterConfig({
    ...cfg,
    installedHash: overrideHash || manifest.buildHash,
    lastCheckedAt: Date.now(),
  });

  return { filesWritten, depsChanged, manifest };
}

function parseGitHubRepoUrl(rawUrl: string): { owner: string; repo: string; branch?: string } | null {
  const trimmed = rawUrl.trim();
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:#([A-Za-z0-9_./-]+))?$/);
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
}

app.get('/api/app-update/manifest', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.json(computeLocalBuildManifest());
});

app.get('/api/app-update/config', (req, res) => {
  const cfg = loadUpdaterConfig();
  const local = computeLocalBuildManifest();
  res.json({
    sourceUrl: LOCKED_UPDATE_SOURCE_URL,
    sourceLocked: true,
    hasGithubToken: Boolean(cfg.githubToken),
    autoCheck: cfg.autoCheck,
    autoInstall: cfg.autoInstall,
    installedHash: cfg.installedHash || local.buildHash,
    lastCheckedAt: cfg.lastCheckedAt || null,
    local,
    isLocalhost: isLocalhostRequest(req),
    isHostedPreview: process.env.DISABLE_HMR === 'true',
    isPortableExe: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
  });
});

app.post('/api/app-update/config', (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Partial<UpdaterConfig> & {
    clearToken?: boolean;
  };
  const current = loadUpdaterConfig();

  const next: UpdaterConfig = {
    ...current,
    sourceUrl: LOCKED_UPDATE_SOURCE_URL,
    autoCheck: typeof body.autoCheck === 'boolean' ? body.autoCheck : current.autoCheck,
    autoInstall: typeof body.autoInstall === 'boolean' ? body.autoInstall : current.autoInstall,
    githubToken: body.clearToken
      ? undefined
      : typeof body.githubToken === 'string' && body.githubToken.trim()
      ? body.githubToken.trim()
      : current.githubToken,
  };
  saveUpdaterConfig(next);
  res.json({
    ok: true,
    sourceUrl: LOCKED_UPDATE_SOURCE_URL,
    sourceLocked: true,
    hasGithubToken: Boolean(next.githubToken),
    autoCheck: next.autoCheck,
    autoInstall: next.autoInstall,
  });
});

app.get('/api/app-update/check', async (_req, res) => {
  const cfg = loadUpdaterConfig();
  const sourceUrl = LOCKED_UPDATE_SOURCE_URL;
  const local = computeLocalBuildManifest();
  const installedHash = cfg.installedHash || local.buildHash;

  const gh = parseGitHubRepoUrl(sourceUrl);
  if (gh) {
    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'yt-music-windows11-updater',
      };
      if (cfg.githubToken) headers.Authorization = `Bearer ${cfg.githubToken}`;

      let branch = gh.branch || 'HEAD';
      let commitRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/commits/${encodeURIComponent(branch)}`,
        { headers }
      );
      if ((commitRes.status === 404 || commitRes.status === 422) && !gh.branch) {
        const repoRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}`,
          { headers }
        );
        if (repoRes.ok) {
          const repoJson = (await repoRes.json()) as { default_branch?: string; size?: number };
          if (repoJson.default_branch) {
            branch = repoJson.default_branch;
            commitRes = await fetch(
              `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/commits/${encodeURIComponent(branch)}`,
              { headers }
            );
          }
          if (commitRes.status === 404 || commitRes.status === 409) {
            return res.json({
              status: 'error',
              error: `Repository "${gh.owner}/${gh.repo}" has no commits on branch "${branch}" yet. Push your project files to GitHub first.`,
              local,
              installedHash,
            });
          }
        }
      }
      if (commitRes.status === 401 || commitRes.status === 403 || commitRes.status === 404) {
        return res.json({
          status: 'error',
          error: cfg.githubToken
            ? `GitHub returned HTTP ${commitRes.status}. Verify your token has "Contents: Read-only" permission on "${gh.owner}/${gh.repo}" (Fine-grained tokens must explicitly include this repo under Repository access).`
            : `GitHub returned HTTP ${commitRes.status}. Add a Personal Access Token if this repo is private.`,
          local,
          installedHash,
        });
      }
      if (!commitRes.ok) {
        return res.json({
          status: 'error',
          error: `GitHub returned HTTP ${commitRes.status}.`,
          local,
          installedHash,
        });
      }
      const commitJson = (await commitRes.json()) as {
        sha?: string;
        commit?: { message?: string; author?: { date?: string } };
      };
      const remoteHash = (commitJson.sha || '').slice(0, 12);
      if (!remoteHash) {
        return res.json({ status: 'error', error: 'Invalid GitHub commit response', local, installedHash });
      }
      saveUpdaterConfig({ ...cfg, lastCheckedAt: Date.now() });
      const updateAvailable = remoteHash !== installedHash && remoteHash !== local.buildHash;
      return res.json({
        status: updateAvailable ? 'update-available' : 'up-to-date',
        sourceType: 'github',
        local,
        installedHash,
        remote: {
          version: commitJson.commit?.message?.split('\n')[0] || 'Latest Commit',
          buildHash: remoteHash,
          generatedAt: commitJson.commit?.author?.date
            ? Date.parse(commitJson.commit.author.date)
            : Date.now(),
        },
      });
    } catch (err) {
      return res.json({ status: 'error', error: String(err), local, installedHash });
    }
  }

  try {
    const manifestUrl = `${sourceUrl.replace(/\/+$/, '')}/api/app-update/manifest`;
    const r = await fetch(manifestUrl, {
      redirect: 'manual',
      headers: { Accept: 'application/json' },
    });

    if (r.status >= 300 && r.status < 400) {
      return res.json({
        status: 'auth-required',
        authUrl: sourceUrl,
        local,
        installedHash,
      });
    }
    if (r.status === 401 || r.status === 403) {
      return res.json({
        status: 'auth-required',
        authUrl: sourceUrl,
        local,
        installedHash,
      });
    }
    const contentType = r.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return res.json({
        status: 'auth-required',
        authUrl: sourceUrl,
        local,
        installedHash,
      });
    }
    const remote = (await r.json()) as BuildManifest;
    saveUpdaterConfig({ ...cfg, lastCheckedAt: Date.now() });
    const updateAvailable = Boolean(remote?.buildHash && remote.buildHash !== local.buildHash);
    return res.json({
      status: updateAvailable ? 'update-available' : 'up-to-date',
      sourceType: 'server',
      local,
      installedHash,
      remote,
    });
  } catch (err) {
    return res.json({ status: 'error', error: String(err), local, installedHash });
  }
});

app.post('/api/app-update/install', async (req, res) => {
  if (!isLocalhostRequest(req) || process.env.DISABLE_HMR === 'true') {
    return res.status(403).json({
      error: 'In-place updates only run on your local desktop installation (localhost).',
    });
  }
  const cfg = loadUpdaterConfig();
  const sourceUrl = LOCKED_UPDATE_SOURCE_URL;

  const gh = parseGitHubRepoUrl(sourceUrl);
  try {
    let zipBuf: Buffer;
    let overrideHash: string | undefined;

    if (gh) {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'yt-music-windows11-updater',
      };
      if (cfg.githubToken) headers.Authorization = `Bearer ${cfg.githubToken}`;
      const branch = gh.branch || 'HEAD';
      const commitRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/commits/${encodeURIComponent(branch)}`,
        { headers }
      );
      if (commitRes.ok) {
        const commitJson = (await commitRes.json()) as { sha?: string };
        overrideHash = commitJson.sha?.slice(0, 12);
      }
      const zipRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/zipball/${encodeURIComponent(branch)}`,
        { headers }
      );
      if (!zipRes.ok) {
        return res.status(502).json({ error: `Failed to download GitHub archive (HTTP ${zipRes.status})` });
      }
      zipBuf = Buffer.from(await zipRes.arrayBuffer());
    } else {
      const zipRes = await fetch(`${sourceUrl}/api/download-project`, { redirect: 'manual' });
      if (
        (zipRes.status >= 300 && zipRes.status < 400) ||
        zipRes.status === 401 ||
        zipRes.status === 403
      ) {
        return res.status(401).json({ status: 'auth-required', authUrl: sourceUrl });
      }
      if (!zipRes.ok) {
        return res.status(502).json({ error: `Update download failed (HTTP ${zipRes.status})` });
      }
      zipBuf = Buffer.from(await zipRes.arrayBuffer());
    }

    const result = await applyUpdateZipBuffer(zipBuf, overrideHash);
    return res.json({ ok: true, needsRestart: true, ...result });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post(
  '/api/app-update/apply-zip',
  express.raw({ type: ['application/zip', 'application/octet-stream'], limit: '60mb' }),
  async (req, res) => {
    if (!isLocalhostRequest(req) || process.env.DISABLE_HMR === 'true') {
      return res.status(403).json({
        error: 'In-place updates only run on your local desktop installation (localhost).',
      });
    }
    try {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      const overrideHash =
        typeof req.query.hash === 'string' && req.query.hash.trim()
          ? req.query.hash.trim()
          : undefined;
      const result = await applyUpdateZipBuffer(bodyBuf, overrideHash);
      return res.json({ ok: true, needsRestart: true, ...result });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  }
);

app.post('/api/app-update/restart', (req, res) => {
  if (!isLocalhostRequest(req) || process.env.DISABLE_HMR === 'true') {
    return res.status(403).json({ error: 'Restart only available on localhost desktop.' });
  }
  res.json({ ok: true });
  setTimeout(() => {
    process.exit(42);
  }, 250);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(APP_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`YT Music for Windows 11 server listening on http://localhost:${PORT}`);
  });
}

startServer();

import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import YTMusic from 'ytmusic-api';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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
  try {
    await getYtm();
    res.json({ ok: true, ytmReady: true });
  } catch (err) {
    res.json({ ok: true, ytmReady: false, error: String(err) });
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

app.get('/api/download-project', (_req, res) => {
  try {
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
      const full = path.join(__dirname, file);
      if (fs.existsSync(full)) {
        entries.push({ name: `yt-music-windows11/${file}`, data: fs.readFileSync(full) });
      }
    }
    collectProjectFiles(path.join(__dirname, 'src'), 'src', entries);
    collectProjectFiles(path.join(__dirname, 'public'), 'public', entries);
    collectProjectFiles(path.join(__dirname, 'electron'), 'electron', entries);

    entries.push({
      name: 'yt-music-windows11/.npmrc',
      data: Buffer.from('legacy-peer-deps=true\r\n', 'utf8'),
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
      'call npm run dev',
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

    const zipBuf = buildZipBuffer(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="yt-music-windows11.zip"');
    res.send(zipBuf);
  } catch (err) {
    res.status(500).json({ error: 'Failed to package ZIP archive', detail: String(err) });
  }
});

// Pure-Node Discord Rich Presence IPC Manager ("Amerta's")
const DISCORD_RPC_TITLE = "Amerta's";
const DEFAULT_DISCORD_SMALL_IMAGE = 'https://music.youtube.com/img/favicon_144.png';
const DISCORD_CONFIG_PATH = path.join(__dirname, '.ytm-discord-rpc.json');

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
  clientId = (process.env.DISCORD_CLIENT_ID || '').trim();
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

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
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

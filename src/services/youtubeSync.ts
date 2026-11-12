import { DEFAULT_ARTWORKS, INITIAL_TRACKS } from '../data/catalog';
import { Track } from '../types/music';

export interface YouTubeChannelProfile {
  id: string;
  title: string;
  customUrl?: string;
  avatar: string;
  likesPlaylistId?: string;
  uploadsPlaylistId?: string;
}

export interface YouTubeSyncedPlaylist {
  id: string;
  title: string;
  description: string;
  artwork: string;
  itemCount: number;
  privacyStatus: string;
}

export class YouTubeAuthExpiredError extends Error {
  constructor(message = 'YouTube access token expired or unauthorized') {
    super(message);
    this.name = 'YouTubeAuthExpiredError';
  }
}

export class YouTubeSyncDetailedError extends Error {
  reason: string;
  constructor(message: string, reason = 'unknown') {
    super(message);
    this.name = 'YouTubeSyncDetailedError';
    this.reason = reason;
  }
}

export const YOUTUBE_DATA_API_ENABLE_URL =
  'https://console.cloud.google.com/apis/api/youtube.googleapis.com/overview?project=gen-lang-client-0934503417';

export async function syncPublicYouTubeChannel(channelQuery: string): Promise<{
  channel: YouTubeChannelProfile;
  playlists: YouTubeSyncedPlaylist[];
}> {
  const res = await fetch(`/api/ytm/channel?query=${encodeURIComponent(channelQuery.trim())}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.channel) {
    throw new Error(data?.error || 'Channel YouTube tidak ditemukan. Pastikan @handle atau URL benar.');
  }
  return {
    channel: data.channel as YouTubeChannelProfile,
    playlists: Array.isArray(data.playlists) ? (data.playlists as YouTubeSyncedPlaylist[]) : [],
  };
}

export function extractYouTubePlaylistId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{12,}$/.test(trimmed) && !trimmed.includes('http')) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const listId = url.searchParams.get('list');
    if (listId && /^[a-zA-Z0-9_-]{8,}$/.test(listId)) {
      return listId;
    }
  } catch {
    // ignore invalid URL
  }
  return null;
}

function parseIsoDuration(iso?: string): number {
  if (!iso) return 210;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return 210;
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  const total = hours * 3600 + mins * 60 + secs;
  return total > 0 ? total : 210;
}

function pickThumbnail(thumbnails: any): string {
  return (
    thumbnails?.maxres?.url ||
    thumbnails?.standard?.url ||
    thumbnails?.high?.url ||
    thumbnails?.medium?.url ||
    thumbnails?.default?.url ||
    DEFAULT_ARTWORKS[0]
  );
}

async function fetchYouTubeJson(url: string, accessToken: string): Promise<any> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (res.status === 401) {
    throw new YouTubeAuthExpiredError();
  }
  if (!res.ok) {
    const rawText = await res.text().catch(() => '');
    let reason = 'httpError';
    let friendly = `YouTube API error (${res.status})`;

    try {
      const parsed = JSON.parse(rawText);
      const apiErr = parsed?.error;
      const errReason = apiErr?.errors?.[0]?.reason || '';
      const errMsg = apiErr?.message || '';
      reason = errReason || reason;

      if (errReason === 'accessNotConfigured' || errMsg.includes('YouTube Data API v3 has not been used')) {
        friendly =
          'YouTube Data API v3 masih disabled di project OAuth app ini (gen-lang-client-0934503417 / #472094281713). Jika Cloud Console terbuka di "My First Project" atau project lain, pastikan ganti ke akun Google pemilik project AI Studio dan pilih project gen-lang-client-0934503417.';
      } else if (errReason === 'insufficientPermissions' || res.status === 403) {
        friendly =
          'Izin baca YouTube (youtube.readonly) belum dicentang saat login, atau akun Google ini tidak memiliki channel YouTube aktif. Klik "Switch YouTube Channel" dan pastikan izin YouTube dicentang.';
      } else if (errReason === 'youtubeSignupRequired') {
        friendly =
          'Profil Google ini belum punya channel YouTube. Pilih akun/Brand Account YouTube yang biasa dipakai di YT Music.';
      } else if (errMsg) {
        friendly = errMsg;
      }
    } catch {
      if (rawText) friendly = rawText.slice(0, 200);
    }

    throw new YouTubeSyncDetailedError(friendly, reason);
  }
  return res.json();
}

async function fetchVideoDurations(videoIds: string[], accessToken: string): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (videoIds.length === 0) return map;

  for (let i = 0; i < videoIds.length; i += 50) {
    const chunk = videoIds.slice(i, i + 50);
    const url = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${encodeURIComponent(
      chunk.join(',')
    )}`;
    try {
      const data = await fetchYouTubeJson(url, accessToken);
      for (const item of data.items || []) {
        if (item?.id) {
          map.set(item.id, parseIsoDuration(item.contentDetails?.duration));
        }
      }
    } catch (err) {
      if (err instanceof YouTubeAuthExpiredError) throw err;
    }
  }
  return map;
}

export async function fetchUserYouTubeChannel(
  accessToken: string
): Promise<YouTubeChannelProfile | null> {
  const url =
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true&maxResults=5';
  const data = await fetchYouTubeJson(url, accessToken);
  const first = Array.isArray(data.items) ? data.items[0] : null;
  if (!first) return null;

  return {
    id: first.id,
    title: first.snippet?.title || 'YouTube Channel',
    customUrl: first.snippet?.customUrl || undefined,
    avatar: pickThumbnail(first.snippet?.thumbnails),
    likesPlaylistId: first.contentDetails?.relatedPlaylists?.likes || undefined,
    uploadsPlaylistId: first.contentDetails?.relatedPlaylists?.uploads || undefined,
  };
}

export async function fetchUserYouTubePlaylists(accessToken: string): Promise<YouTubeSyncedPlaylist[]> {
  const allPlaylists: YouTubeSyncedPlaylist[] = [];
  let pageToken = '';

  for (let page = 0; page < 3; page++) {
    const url = `https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails,status&mine=true&maxResults=50${
      pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
    }`;
    const data = await fetchYouTubeJson(url, accessToken);
    const items = Array.isArray(data.items) ? data.items : [];

    for (const pl of items) {
      allPlaylists.push({
        id: pl.id,
        title: pl.snippet?.title || 'Untitled Playlist',
        description: pl.snippet?.description || 'Synced from your YouTube channel',
        artwork: pickThumbnail(pl.snippet?.thumbnails),
        itemCount: Number(pl.contentDetails?.itemCount ?? 0),
        privacyStatus: pl.status?.privacyStatus || 'private',
      });
    }

    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  return allPlaylists;
}

export async function fetchYouTubePlaylistTracks(
  playlistId: string,
  accessToken: string,
  playlistName = 'YouTube Playlist'
): Promise<Track[]> {
  const url = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(
    playlistId
  )}&maxResults=50`;
  const data = await fetchYouTubeJson(url, accessToken);
  const items = Array.isArray(data.items) ? data.items : [];

  const validItems = items.filter((item: any) => {
    const vid = item?.contentDetails?.videoId || item?.snippet?.resourceId?.videoId;
    const title = item?.snippet?.title;
    return Boolean(vid) && title !== 'Deleted video' && title !== 'Private video';
  });

  const videoIds = validItems
    .map((item: any) => item?.contentDetails?.videoId || item?.snippet?.resourceId?.videoId)
    .filter(Boolean);

  const durations = await fetchVideoDurations(videoIds, accessToken);

  return validItems.map((item: any) => {
    const videoId: string = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
    const rawArtist: string =
      item.snippet?.videoOwnerChannelTitle || item.snippet?.channelTitle || 'YouTube Artist';
    const cleanArtist = rawArtist.replace(/\s*-\s*Topic$/i, '');

    return {
      id: `yt-${videoId}`,
      youtubeId: videoId,
      title: item.snippet?.title || 'Untitled Track',
      artist: cleanArtist,
      album: playlistName,
      duration: durations.get(videoId) ?? 210,
      artwork: pickThumbnail(item.snippet?.thumbnails),
      mood: 'Chill',
      genre: 'YouTube Sync',
      year: item.snippet?.publishedAt
        ? new Date(item.snippet.publishedAt).getFullYear()
        : new Date().getFullYear(),
      plays: 'YT Sync',
      source: 'youtube',
      lyrics: [],
      synth: INITIAL_TRACKS[0].synth,
    } satisfies Track;
  });
}

export async function fetchUserYouTubeLikedTracks(
  accessToken: string,
  likesPlaylistId?: string
): Promise<Track[]> {
  // Prefer official `videos?myRating=like` endpoint (playlistId=LL frequently fails in Data API v3)
  try {
    const url =
      'https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&myRating=like&maxResults=35';
    const data = await fetchYouTubeJson(url, accessToken);
    const items = Array.isArray(data.items) ? data.items : [];
    if (items.length > 0) {
      return items.map((item: any) => {
        const videoId: string = item.id;
        const rawArtist: string = item.snippet?.channelTitle || 'YouTube Artist';
        const cleanArtist = rawArtist.replace(/\s*-\s*Topic$/i, '');
        return {
          id: `yt-${videoId}`,
          youtubeId: videoId,
          title: item.snippet?.title || 'Untitled Track',
          artist: cleanArtist,
          album: 'YouTube Liked Music',
          duration: parseIsoDuration(item.contentDetails?.duration),
          artwork: pickThumbnail(item.snippet?.thumbnails),
          mood: 'Chill',
          genre: 'YouTube Sync',
          year: item.snippet?.publishedAt
            ? new Date(item.snippet.publishedAt).getFullYear()
            : new Date().getFullYear(),
          plays: 'YT Liked',
          source: 'youtube',
          lyrics: [],
          synth: INITIAL_TRACKS[0].synth,
        } satisfies Track;
      });
    }
  } catch (err) {
    if (err instanceof YouTubeAuthExpiredError) throw err;
  }

  // Fallback to channel's related likes playlist if provided
  if (likesPlaylistId) {
    try {
      return await fetchYouTubePlaylistTracks(likesPlaylistId, accessToken, 'YouTube Liked Music');
    } catch (err) {
      if (err instanceof YouTubeAuthExpiredError) throw err;
    }
  }

  return [];
}

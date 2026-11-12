import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { DEFAULT_ARTWORKS } from './data/catalog';
import { MoodCategory, Playlist, TasteFeedbackEntry, Track } from './types/music';

export const SCOPES = ['https://www.googleapis.com/auth/youtube.readonly'];

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({
  prompt: 'select_account consent',
  include_granted_scopes: 'true',
});

export const youtubeProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  youtubeProvider.addScope(scope);
}
youtubeProvider.setCustomParameters({
  prompt: 'select_account consent',
  include_granted_scopes: 'true',
});

// In-memory only OAuth access token cache (never persisted to localStorage/sessionStorage)
let cachedYouTubeAccessToken: string | null = null;

onAuthStateChanged(auth, (firebaseUser) => {
  if (!firebaseUser) {
    cachedYouTubeAccessToken = null;
  }
});

export function getYouTubeAccessToken(): string | null {
  return cachedYouTubeAccessToken;
}

export function clearYouTubeAccessToken(): void {
  cachedYouTubeAccessToken = null;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate connection to Firestore on boot
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || 'item';
}

function clampStr(value: string | undefined | null, maxLen: number, fallback = ''): string {
  const str = (value ?? fallback).trim();
  return str.slice(0, maxLen);
}

export async function signInWithGoogle(): Promise<{ user: User; accessToken: string | null }> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedYouTubeAccessToken = credential?.accessToken ?? null;
  return { user: result.user, accessToken: cachedYouTubeAccessToken };
}

export async function signInWithYouTube(): Promise<{ user: User; accessToken: string | null }> {
  const result = await signInWithPopup(auth, youtubeProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedYouTubeAccessToken = credential?.accessToken ?? null;
  return { user: result.user, accessToken: cachedYouTubeAccessToken };
}

export async function signOutAccount(): Promise<void> {
  cachedYouTubeAccessToken = null;
  await signOut(auth);
}

export async function syncUserProfile(user: User, theme: 'dark' | 'light'): Promise<void> {
  const uid = sanitizeId(user.uid);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    const snap = await getDoc(ref);
    const displayName = clampStr(user.displayName, 100, 'YT Music Listener');
    const email = clampStr(user.email, 200, 'unknown@example.com');
    const photoURL = clampStr(user.photoURL, 500, '');

    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        theme,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        theme,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveLikedTrackToCloud(uid: string, track: Track): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safeTrackId = sanitizeId(track.id);
  const path = `users/${safeUid}/likedSongs/${safeTrackId}`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'likedSongs', safeTrackId), {
      trackId: safeTrackId,
      ownerId: safeUid,
      title: clampStr(track.title, 200, 'Untitled'),
      artist: clampStr(track.artist, 160, 'Unknown Artist'),
      album: clampStr(track.album, 160, 'YT Music'),
      artwork: clampStr(track.artwork, 600, DEFAULT_ARTWORKS[0]),
      duration: Math.max(0, Math.min(86400, Number(track.duration) || 0)),
      source: track.source,
      ...(track.youtubeId ? { youtubeId: clampStr(track.youtubeId, 32) } : {}),
      savedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeLikedTrackFromCloud(uid: string, trackId: string): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safeTrackId = sanitizeId(trackId);
  const path = `users/${safeUid}/likedSongs/${safeTrackId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'likedSongs', safeTrackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveRecentTrackToCloud(uid: string, track: Track): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safeTrackId = sanitizeId(track.id);
  const path = `users/${safeUid}/recentHistory/${safeTrackId}`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'recentHistory', safeTrackId), {
      trackId: safeTrackId,
      ownerId: safeUid,
      title: clampStr(track.title, 200, 'Untitled'),
      artist: clampStr(track.artist, 160, 'Unknown Artist'),
      album: clampStr(track.album, 160, 'YT Music'),
      artwork: clampStr(track.artwork, 600, DEFAULT_ARTWORKS[0]),
      duration: Math.max(0, Math.min(86400, Number(track.duration) || 0)),
      source: track.source,
      ...(track.youtubeId ? { youtubeId: clampStr(track.youtubeId, 32) } : {}),
      savedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createPlaylistInCloud(uid: string, playlist: Playlist): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safePlId = sanitizeId(playlist.id);
  const path = `users/${safeUid}/playlists/${safePlId}`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'playlists', safePlId), {
      playlistId: safePlId,
      ownerId: safeUid,
      name: clampStr(playlist.name, 120, 'Untitled Playlist'),
      description: clampStr(playlist.description, 400, ''),
      artwork: clampStr(playlist.artwork, 600, DEFAULT_ARTWORKS[0]),
      trackIds: playlist.trackIds.slice(0, 100).map(sanitizeId),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePlaylistInCloud(uid: string, playlist: Playlist): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safePlId = sanitizeId(playlist.id);
  const path = `users/${safeUid}/playlists/${safePlId}`;
  try {
    await updateDoc(doc(db, 'users', safeUid, 'playlists', safePlId), {
      name: clampStr(playlist.name, 120, 'Untitled Playlist'),
      description: clampStr(playlist.description, 400, ''),
      artwork: clampStr(playlist.artwork, 600, DEFAULT_ARTWORKS[0]),
      trackIds: playlist.trackIds.slice(0, 100).map(sanitizeId),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePlaylistInCloud(uid: string, playlistId: string): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safePlId = sanitizeId(playlistId);
  const path = `users/${safeUid}/playlists/${safePlId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'playlists', safePlId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveTasteFeedbackToCloud(
  uid: string,
  entry: TasteFeedbackEntry
): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safeTrackId = sanitizeId(entry.trackId);
  const path = `users/${safeUid}/tasteFeedback/${safeTrackId}`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'tasteFeedback', safeTrackId), {
      trackId: safeTrackId,
      ownerId: safeUid,
      feedback: entry.feedback,
      title: clampStr(entry.title, 200, 'Untitled'),
      artist: clampStr(entry.artist, 160, 'Unknown Artist'),
      mood: clampStr(entry.mood, 40, 'Chill'),
      genre: clampStr(entry.genre, 60, 'YouTube Music'),
      ...(entry.youtubeId ? { youtubeId: clampStr(entry.youtubeId, 32) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeTasteFeedbackFromCloud(
  uid: string,
  trackId: string
): Promise<void> {
  const safeUid = sanitizeId(uid);
  const safeTrackId = sanitizeId(trackId);
  const path = `users/${safeUid}/tasteFeedback/${safeTrackId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'tasteFeedback', safeTrackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserCloudLibrary(
  uid: string,
  callbacks: {
    onLikedChange: (tracks: Track[], ids: string[]) => void;
    onPlaylistsChange: (playlists: Playlist[]) => void;
    onRecentChange: (tracks: Track[], ids: string[]) => void;
    onTasteFeedbackChange?: (entries: TasteFeedbackEntry[]) => void;
  }
): () => void {
  const safeUid = sanitizeId(uid);

  const likedPath = `users/${safeUid}/likedSongs`;
  const likedQuery = query(collection(db, 'users', safeUid, 'likedSongs'), where('ownerId', '==', safeUid));
  const unsubLiked = onSnapshot(
    likedQuery,
    (snapshot) => {
      const items: Array<{ track: Track; ts: number }> = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const ts = d.savedAt?.toMillis ? d.savedAt.toMillis() : 0;
        items.push({
          ts,
          track: {
            id: d.trackId,
            title: d.title,
            artist: d.artist,
            album: d.album || 'YT Music',
            artwork: d.artwork || DEFAULT_ARTWORKS[0],
            duration: Number(d.duration) || 200,
            source: d.source || 'youtube',
            youtubeId: d.youtubeId || undefined,
            mood: 'Chill',
            genre: d.source === 'youtube' ? 'YouTube Music' : 'Studio',
            year: new Date().getFullYear(),
            plays: 'Cloud',
            lyrics: [],
            synth: {
              bpm: 90,
              rootHz: 220,
              chords: [[0, 4, 7, 11]],
              bassPattern: [0],
              style: 'lofi',
            },
          },
        });
      });
      items.sort((a, b) => b.ts - a.ts);
      const tracks = items.map((i) => i.track);
      callbacks.onLikedChange(tracks, tracks.map((t) => t.id));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, likedPath)
  );

  const playlistsPath = `users/${safeUid}/playlists`;
  const playlistsQuery = query(collection(db, 'users', safeUid, 'playlists'), where('ownerId', '==', safeUid));
  const unsubPlaylists = onSnapshot(
    playlistsQuery,
    (snapshot) => {
      const list: Playlist[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: d.playlistId,
          name: d.name,
          description: d.description || '',
          artwork: d.artwork || DEFAULT_ARTWORKS[0],
          trackIds: Array.isArray(d.trackIds) ? d.trackIds : [],
          isCustom: true,
          createdAt: d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now(),
        });
      });
      list.sort((a, b) => b.createdAt - a.createdAt);
      callbacks.onPlaylistsChange(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, playlistsPath)
  );

  const recentPath = `users/${safeUid}/recentHistory`;
  const recentQuery = query(collection(db, 'users', safeUid, 'recentHistory'), where('ownerId', '==', safeUid));
  const unsubRecent = onSnapshot(
    recentQuery,
    (snapshot) => {
      const items: Array<{ track: Track; ts: number }> = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const ts = d.savedAt?.toMillis ? d.savedAt.toMillis() : 0;
        items.push({
          ts,
          track: {
            id: d.trackId,
            title: d.title,
            artist: d.artist,
            album: d.album || 'YT Music',
            artwork: d.artwork || DEFAULT_ARTWORKS[0],
            duration: Number(d.duration) || 200,
            source: d.source || 'youtube',
            youtubeId: d.youtubeId || undefined,
            mood: 'Chill',
            genre: d.source === 'youtube' ? 'YouTube Music' : 'Studio',
            year: new Date().getFullYear(),
            plays: 'Cloud',
            lyrics: [],
            synth: {
              bpm: 90,
              rootHz: 220,
              chords: [[0, 4, 7, 11]],
              bassPattern: [0],
              style: 'lofi',
            },
          },
        });
      });
      items.sort((a, b) => b.ts - a.ts);
      const tracks = items.map((i) => i.track).slice(0, 24);
      callbacks.onRecentChange(tracks, tracks.map((t) => t.id));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, recentPath)
  );

  const feedbackPath = `users/${safeUid}/tasteFeedback`;
  const feedbackQuery = query(
    collection(db, 'users', safeUid, 'tasteFeedback'),
    where('ownerId', '==', safeUid)
  );
  const unsubFeedback = callbacks.onTasteFeedbackChange
    ? onSnapshot(
        feedbackQuery,
        (snapshot) => {
          const entries: TasteFeedbackEntry[] = [];
          snapshot.forEach((docSnap) => {
            const d = docSnap.data();
            const validMoods = ['Focus', 'Late Night', 'Energize', 'Chill', 'Workout'];
            const mood = validMoods.includes(d.mood)
              ? (d.mood as Exclude<MoodCategory, 'All'>)
              : 'Chill';
            entries.push({
              trackId: d.trackId,
              feedback: d.feedback === 'not_interested' ? 'not_interested' : 'more_like_this',
              title: d.title || 'Untitled',
              artist: d.artist || 'Unknown Artist',
              mood,
              genre: d.genre || 'YouTube Music',
              youtubeId: d.youtubeId || undefined,
              updatedAt: d.updatedAt?.toMillis ? d.updatedAt.toMillis() : Date.now(),
            });
          });
          entries.sort((a, b) => b.updatedAt - a.updatedAt);
          callbacks.onTasteFeedbackChange?.(entries);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, feedbackPath)
      )
    : () => {};

  return () => {
    unsubLiked();
    unsubPlaylists();
    unsubRecent();
    unsubFeedback();
  };
}

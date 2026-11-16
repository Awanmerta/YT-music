interface YtmDesktopBridge {
  isElectron: boolean;
  platform: string;
  setTheme: (theme: 'dark' | 'light') => void;
  openLyricsOverlay?: () => void;
  closeLyricsOverlay?: () => void;
  setLyricsOverlayLocked?: (locked: boolean) => void;
  setLyricsOverlayInteractive?: (interactive: boolean) => void;
  sendLyricsState?: (payload: unknown) => void;
  sendLyricsAction?: (action: unknown) => void;
  onLyricsState?: (callback: (payload: any) => void) => () => void;
  onLyricsAction?: (callback: (action: any) => void) => () => void;
  onLyricsOverlayClosed?: (callback: () => void) => () => void;
  checkRemoteUpdate?: (sourceUrl: string) => Promise<{
    status: 'ok' | 'auth-required' | 'error';
    authUrl?: string;
    error?: string;
    manifest?: {
      version: string;
      buildHash: string;
      dependenciesHash: string;
      fileCount: number;
      generatedAt: number;
    };
  }>;
  openUpdateAuth?: (sourceUrl: string) => Promise<{ ok: boolean; error?: string }>;
  downloadAndApplyUpdate?: (payload: { sourceUrl: string; remoteHash?: string }) => Promise<{
    ok?: boolean;
    authRequired?: boolean;
    authUrl?: string;
    error?: string;
    filesWritten?: number;
    depsChanged?: boolean;
    needsRestart?: boolean;
  }>;
  relaunchApp?: () => void;
}

interface WindowControlsOverlayLike extends EventTarget {
  readonly visible: boolean;
  getTitlebarAreaRect: () => DOMRect;
}

interface DocumentPictureInPictureLike {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
  readonly window?: Window | null;
}

interface Window {
  ytmDesktop?: YtmDesktopBridge;
  documentPictureInPicture?: DocumentPictureInPictureLike;
}

interface Navigator {
  readonly windowControlsOverlay?: WindowControlsOverlayLike;
}

declare const __APP_VERSION__: string;
declare const __APP_BUILD_HASH__: string;
declare const __APP_FILE_COUNT__: number;


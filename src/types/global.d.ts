interface YtmDesktopBridge {
  isElectron: boolean;
  platform: string;
  setTheme: (theme: 'dark' | 'light') => void;
}

interface WindowControlsOverlayLike extends EventTarget {
  readonly visible: boolean;
  getTitlebarAreaRect: () => DOMRect;
}

interface Window {
  ytmDesktop?: YtmDesktopBridge;
}

interface Navigator {
  readonly windowControlsOverlay?: WindowControlsOverlayLike;
}

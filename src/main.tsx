import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ElectronLyricsOverlayApp} from './components/FloatingLyricsWindow.tsx';
import {StreamOverlayPage} from './components/StreamOverlayModal.tsx';
import './index.css';

const urlMode =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('mode')
    : null;
const isOverlayMode = urlMode === 'lyrics-overlay' || urlMode === 'stream-overlay';

if (isOverlayMode) {
  document.documentElement.classList.add('lyrics-overlay-mode');
} else if (import.meta.env.PROD) {
  // Download updates silently in the background; apply on next launch without interrupting playback.
  registerSW({
    immediate: true,
    onNeedRefresh() {
      // Intentionally do not call updateServiceWorker(true) while the user is listening.
    },
  });
} else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  // Clean up any previously registered dev service worker without reloading the page.
  void navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      void registration.unregister();
    }
  });
}

createRoot(document.getElementById('root')!).render(
  urlMode === 'lyrics-overlay' ? (
    <ElectronLyricsOverlayApp />
  ) : urlMode === 'stream-overlay' ? (
    <StreamOverlayPage />
  ) : (
    <App />
  )
);

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ytmDesktop', {
  isElectron: true,
  platform: process.platform,
  setTheme: (theme) => {
    ipcRenderer.send('ytm:set-theme', theme === 'light' ? 'light' : 'dark');
  },
  openLyricsOverlay: () => {
    ipcRenderer.send('ytm:open-lyrics-overlay');
  },
  closeLyricsOverlay: () => {
    ipcRenderer.send('ytm:close-lyrics-overlay');
  },
  setLyricsOverlayLocked: (locked) => {
    ipcRenderer.send('ytm:set-lyrics-locked', Boolean(locked));
  },
  setLyricsOverlayInteractive: (interactive) => {
    ipcRenderer.send('ytm:set-lyrics-interactive', Boolean(interactive));
  },
  sendLyricsState: (payload) => {
    ipcRenderer.send('ytm:lyrics-state', payload);
  },
  sendLyricsAction: (action) => {
    ipcRenderer.send('ytm:lyrics-action', action);
  },
  onLyricsState: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('ytm:lyrics-state', handler);
    return () => ipcRenderer.removeListener('ytm:lyrics-state', handler);
  },
  onLyricsAction: (callback) => {
    const handler = (_event, action) => callback(action);
    ipcRenderer.on('ytm:lyrics-action', handler);
    return () => ipcRenderer.removeListener('ytm:lyrics-action', handler);
  },
  onLyricsOverlayClosed: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('ytm:lyrics-closed', handler);
    return () => ipcRenderer.removeListener('ytm:lyrics-closed', handler);
  },
  checkRemoteUpdate: (sourceUrl) => ipcRenderer.invoke('ytm:check-remote-update', sourceUrl),
  openUpdateAuth: (sourceUrl) => ipcRenderer.invoke('ytm:open-update-auth', sourceUrl),
  downloadAndApplyUpdate: (payload) => ipcRenderer.invoke('ytm:download-and-apply-update', payload),
  relaunchApp: () => ipcRenderer.send('ytm:relaunch-app'),
});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ytmDesktop', {
  isElectron: true,
  platform: process.platform,
  setTheme: (theme) => {
    ipcRenderer.send('ytm:set-theme', theme === 'light' ? 'light' : 'dark');
  },
});

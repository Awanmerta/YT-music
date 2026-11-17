const { app, BrowserWindow, dialog, ipcMain, net, screen, session, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const APP_URL = process.env.YTM_WIN11_URL || `http://localhost:${PORT}`;
const HEALTH_URL = `http://127.0.0.1:${PORT}/api/health`;

app.setName('YT Music for Windows 11');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.ytmusic.windows11');
}

function getCleanUserAgent(fallback = '') {
  const raw = app.userAgentFallback || fallback || '';
  return raw
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*react-example\/[^\s]+/gi, '')
    .replace(/\s*YT Music for Windows 11\/[^\s]+/gi, '')
    .trim();
}

const initialCleanUA = getCleanUserAgent();
if (initialCleanUA) {
  app.userAgentFallback = initialCleanUA;
}

let serverProc = null;

function buildSpawnEnv() {
  const env = { ...process.env, PORT: String(PORT) };
  if (process.platform === 'win32') {
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
    const systemRoot = env.SystemRoot || env.WINDIR || 'C:\\Windows';
    const programFiles = env.ProgramFiles || 'C:\\Program Files';
    const localAppData = env.LocalAppData || env.LOCALAPPDATA || '';
    const appData = env.APPDATA || '';
    const extraPaths = [
      path.join(systemRoot, 'System32'),
      systemRoot,
      path.join(programFiles, 'nodejs'),
      localAppData ? path.join(localAppData, 'Programs', 'nodejs') : '',
      appData ? path.join(appData, 'npm') : '',
    ].filter(Boolean);
    env[pathKey] = `${extraPaths.join(';')};${env[pathKey] || ''}`;
  }
  return env;
}

function resolveNodeBinary(env) {
  if (process.platform !== 'win32') {
    return { bin: 'node', extraEnv: {} };
  }
  const programFiles = env.ProgramFiles || 'C:\\Program Files';
  const localAppData = env.LocalAppData || env.LOCALAPPDATA || '';
  const candidates = [
    path.join(programFiles, 'nodejs', 'node.exe'),
    localAppData ? path.join(localAppData, 'Programs', 'nodejs', 'node.exe') : '',
    'C:\\Program Files\\nodejs\\node.exe',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return { bin: candidate, extraEnv: {} };
    }
  }
  // Fallback: run Electron binary as Node.js runtime (requires zero PATH lookup)
  return { bin: process.execPath, extraEnv: { ELECTRON_RUN_AS_NODE: '1' } };
}

function checkHealth() {
  return new Promise((resolve) => {
    const req = http.get(HEALTH_URL, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(800, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function resolveWritableDataDir() {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir) {
    const candidate = path.join(portableDir, '.ytm-data');
    try {
      fs.mkdirSync(candidate, { recursive: true });
      const probe = path.join(candidate, '.write-test');
      fs.writeFileSync(probe, '');
      fs.unlinkSync(probe);
      return candidate;
    } catch {
      // fall back to Electron userData if portable folder is read-only
    }
  }
  return app.isPackaged ? app.getPath('userData') : path.join(__dirname, '..');
}

async function ensureBackendRunning() {
  if (await checkHealth()) return;

  const projectRoot = path.join(__dirname, '..');
  const env = buildSpawnEnv();
  const dataDir = resolveWritableDataDir();
  const packedServer = path.join(projectRoot, 'dist-server', 'server.cjs');
  const tsxCli = path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');

  let spawnError = null;
  const serverEnvBase = {
    ...env,
    YTM_APP_ROOT: projectRoot,
    YTM_DATA_DIR: dataDir,
  };

  if (fs.existsSync(packedServer) && (app.isPackaged || !fs.existsSync(tsxCli))) {
    serverProc = spawn(process.execPath, [packedServer], {
      cwd: projectRoot,
      windowsHide: true,
      env: { ...serverEnvBase, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } else if (fs.existsSync(tsxCli)) {
    const { bin, extraEnv } = resolveNodeBinary(env);
    serverProc = spawn(bin, [tsxCli, 'server.ts'], {
      cwd: projectRoot,
      windowsHide: true,
      env: { ...serverEnvBase, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } else {
    const comspec =
      env.ComSpec ||
      path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    serverProc = spawn(comspec, ['/c', 'npm', 'run', 'dev'], {
      cwd: projectRoot,
      windowsHide: true,
      env: serverEnvBase,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  serverProc.on('error', (err) => {
    spawnError = err;
    console.error('Failed to start backend server:', err);
  });

  if (serverProc.stderr) {
    serverProc.stderr.on('data', (chunk) => {
      process.stderr.write(chunk);
    });
  }

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (spawnError) break;
    if (await checkHealth()) return;
    await new Promise((r) => setTimeout(r, 400));
  }

  if (spawnError) {
    dialog.showErrorBox(
      'YT Music Backend Error',
      `Gagal menjalankan server lokal:\n${spawnError.message}`
    );
  }
}

function stopBackend() {
  if (!serverProc || !serverProc.pid) return;
  const pid = serverProc.pid;
  serverProc = null;
  if (process.platform === 'win32') {
    const taskkill = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'taskkill.exe'
    );
    execFile(taskkill, ['/pid', String(pid), '/T', '/F'], () => {});
  } else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // ignore
    }
  }
}

async function stopBackendAsync() {
  if (serverProc && serverProc.pid) {
    const pid = serverProc.pid;
    serverProc = null;
    await new Promise((resolve) => {
      if (process.platform === 'win32') {
        const taskkill = path.join(
          process.env.SystemRoot || 'C:\\Windows',
          'System32',
          'taskkill.exe'
        );
        execFile(taskkill, ['/pid', String(pid), '/T', '/F'], () => resolve());
      } else {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // ignore
        }
        resolve();
      }
    });
  } else if (await checkHealth()) {
    // External server.ts (e.g. from terminal/previous session) holds port 3000 — ask it to exit before relaunching
    try {
      await new Promise((resolve) => {
        const req = http.request(
          `http://127.0.0.1:${PORT}/api/app-update/restart`,
          { method: 'POST', timeout: 800 },
          (res) => {
            res.resume();
            resolve();
          }
        );
        req.on('error', () => resolve());
        req.on('timeout', () => {
          req.destroy();
          resolve();
        });
        req.end();
      });
    } catch {
      // ignore
    }
  }

  // Wait until port 3000 stops responding so relaunched instance won't race a dying server
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    if (!(await checkHealth())) break;
    await new Promise((r) => setTimeout(r, 150));
  }
}

function isAuthOrAppUrl(url) {
  if (!url || url === 'about:blank') return true;
  return (
    url.startsWith(APP_URL) ||
    url.startsWith('http://127.0.0.1') ||
    url.includes('firebaseapp.com') ||
    url.includes('web.app') ||
    url.includes('accounts.google.com') ||
    url.includes('google.com') ||
    url.includes('googleapis.com') ||
    url.includes('gstatic.com') ||
    url.includes('googleusercontent.com')
  );
}

function attachWindowHandlers(win) {
  const ua = getCleanUserAgent(win.webContents.getUserAgent());
  if (ua) {
    win.webContents.setUserAgent(ua);
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAuthOrAppUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          backgroundColor: '#ffffff',
        },
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

let mainWin = null;
let lyricsWin = null;
let lastLyricsPayload = null;
let isRelaunching = false;

function createWindow() {
  const iconPath =
    process.platform === 'win32'
      ? path.join(__dirname, '..', 'public', 'icon.ico')
      : path.join(__dirname, '..', 'public', 'pwa-512x512.png');

  const isMac = process.platform === 'darwin';
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'YT Music for Windows 11',
    backgroundColor: '#000000',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(!isMac
      ? {
          titleBarOverlay: {
            color: '#000000',
            symbolColor: '#d4d4d8',
            height: 52,
          },
        }
      : {}),
    autoHideMenuBar: true,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWin = win;
  win.on('closed', () => {
    if (mainWin === win) mainWin = null;
    if (lyricsWin && !lyricsWin.isDestroyed()) {
      lyricsWin.close();
    }
  });

  let loadRetries = 0;
  win.webContents.on('did-fail-load', async (_event, errorCode, _errorDesc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || win.isDestroyed()) return;
    if (!validatedURL || !validatedURL.startsWith(APP_URL)) return;
    if (loadRetries >= 15) return;
    loadRetries += 1;
    await new Promise((r) => setTimeout(r, 600));
    if (win.isDestroyed()) return;
    await ensureBackendRunning();
    if (!win.isDestroyed()) {
      win.loadURL(APP_URL);
    }
  });

  win.webContents.on('did-finish-load', () => {
    loadRetries = 0;
  });

  attachWindowHandlers(win);
  win.loadURL(APP_URL);
}

function resolveLyricsOverlayUrl() {
  let base = APP_URL;
  if (mainWin && !mainWin.isDestroyed()) {
    const currentUrl = mainWin.webContents.getURL();
    if (currentUrl && /^https?:\/\//i.test(currentUrl)) {
      base = currentUrl;
    }
  }
  try {
    const url = new URL(base);
    url.searchParams.set('mode', 'lyrics-overlay');
    return url.toString();
  } catch {
    const sep = APP_URL.includes('?') ? '&' : '?';
    return `${APP_URL}${sep}mode=lyrics-overlay`;
  }
}

function createOrFocusLyricsWindow() {
  if (lyricsWin && !lyricsWin.isDestroyed()) {
    if (lyricsWin.isMinimized()) lyricsWin.restore();
    lyricsWin.show();
    lyricsWin.moveTop();
    try {
      lyricsWin.setAlwaysOnTop(true, 'screen-saver');
    } catch {
      lyricsWin.setAlwaysOnTop(true);
    }
    if (lastLyricsPayload) {
      lyricsWin.webContents.send('ytm:lyrics-state', lastLyricsPayload);
    }
    return lyricsWin;
  }

  const width = 540;
  const height = 240;
  let x;
  let y;

  try {
    if (mainWin && !mainWin.isDestroyed()) {
      const bounds = mainWin.getBounds();
      const display = screen.getDisplayMatching(bounds);
      const area = display.workArea;
      x = Math.round(bounds.x + (bounds.width - width) / 2);
      y = Math.round(bounds.y + bounds.height - height - 110);
      x = Math.max(area.x + 12, Math.min(area.x + area.width - width - 12, x));
      y = Math.max(area.y + 12, Math.min(area.y + area.height - height - 12, y));
    }
  } catch {
    // fallback to OS default placement
  }

  const win = new BrowserWindow({
    width,
    height,
    ...(typeof x === 'number' && typeof y === 'number' ? { x, y } : {}),
    minWidth: 300,
    minHeight: 120,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    hasShadow: false,
    resizable: true,
    skipTaskbar: false,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  lyricsWin = win;

  const revealWindow = () => {
    if (win.isDestroyed()) return;
    if (!win.isVisible()) {
      win.show();
    }
    win.moveTop();
    try {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } catch {
      try {
        win.setAlwaysOnTop(true);
      } catch {
        // ignore
      }
    }
  };

  win.once('ready-to-show', revealWindow);
  const revealFallbackTimer = setTimeout(revealWindow, 1200);

  win.webContents.on('did-finish-load', () => {
    revealWindow();
    if (lastLyricsPayload && !win.isDestroyed()) {
      win.webContents.send('ytm:lyrics-state', lastLyricsPayload);
    }
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('ytm:lyrics-action', { type: 'request-sync' });
    }
  });

  win.on('closed', () => {
    clearTimeout(revealFallbackTimer);
    if (lyricsWin === win) lyricsWin = null;
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('ytm:lyrics-closed');
    }
  });

  attachWindowHandlers(win);
  win.loadURL(resolveLyricsOverlayUrl());
  return win;
}

ipcMain.on('ytm:set-theme', (event, theme) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed() || win === lyricsWin) return;
  const isLight = theme === 'light';
  const bg = isLight ? '#eff0f3' : '#000000';
  try {
    win.setBackgroundColor(bg);
  } catch {
    // ignore
  }
  if (process.platform !== 'darwin' && typeof win.setTitleBarOverlay === 'function') {
    try {
      win.setTitleBarOverlay({
        color: bg,
        symbolColor: isLight ? '#27272a' : '#d4d4d8',
        height: 52,
      });
    } catch {
      // ignore
    }
  }
});

ipcMain.on('ytm:open-lyrics-overlay', () => {
  createOrFocusLyricsWindow();
});

ipcMain.on('ytm:close-lyrics-overlay', () => {
  if (lyricsWin && !lyricsWin.isDestroyed()) {
    lyricsWin.close();
  }
});

ipcMain.on('ytm:set-lyrics-locked', (_event, locked) => {
  if (!lyricsWin || lyricsWin.isDestroyed()) return;
  try {
    lyricsWin.setIgnoreMouseEvents(Boolean(locked), { forward: true });
    lyricsWin.setAlwaysOnTop(true, 'screen-saver');
  } catch {
    // ignore
  }
});

ipcMain.on('ytm:set-lyrics-interactive', (_event, interactive) => {
  if (!lyricsWin || lyricsWin.isDestroyed()) return;
  try {
    lyricsWin.setIgnoreMouseEvents(!interactive, { forward: true });
  } catch {
    // ignore
  }
});

ipcMain.on('ytm:lyrics-state', (_event, payload) => {
  lastLyricsPayload = payload;
  if (lyricsWin && !lyricsWin.isDestroyed()) {
    lyricsWin.webContents.send('ytm:lyrics-state', payload);
  }
});

ipcMain.on('ytm:lyrics-action', (_event, action) => {
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('ytm:lyrics-action', action);
  }
});

function normalizeUpdateSourceUrl(rawUrl) {
  let clean = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (/^http:\/\/[^/]+\.run\.app(?:\/|$)/i.test(clean)) {
    clean = clean.replace(/^http:\/\//i, 'https://');
  }
  return clean;
}

async function sessionFetch(targetUrl, options = {}) {
  if (net && typeof net.fetch === 'function') {
    return net.fetch(targetUrl, {
      ...options,
      redirect: options.redirect || 'follow',
      session: session.defaultSession,
      credentials: 'include',
    });
  }
  return fetch(targetUrl, { ...options, redirect: options.redirect || 'follow' });
}

ipcMain.handle('ytm:check-remote-update', async (_event, sourceUrl) => {
  const cleanUrl = normalizeUpdateSourceUrl(sourceUrl);
  try {
    if (!/^https?:\/\//i.test(cleanUrl)) {
      return { status: 'error', error: 'Invalid update source URL' };
    }
    const res = await sessionFetch(`${cleanUrl}/api/app-update/manifest`, {
      method: 'GET',
      redirect: 'follow',
      headers: { Accept: 'application/json' },
    });
    if (res.status === 401 || res.status === 403 || res.status === 407) {
      return { status: 'auth-required', authUrl: cleanUrl };
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return { status: 'auth-required', authUrl: cleanUrl };
    }
    const manifest = await res.json();
    if (!manifest || typeof manifest.buildHash !== 'string') {
      return { status: 'auth-required', authUrl: cleanUrl };
    }
    return { status: 'ok', manifest };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/redirect/i.test(msg)) {
      return { status: 'auth-required', authUrl: cleanUrl };
    }
    return { status: 'error', error: msg };
  }
});

ipcMain.handle('ytm:open-update-auth', async (_event, sourceUrl) => {
  const cleanUrl = normalizeUpdateSourceUrl(sourceUrl);
  if (!/^https?:\/\//i.test(cleanUrl)) {
    return { ok: false, error: 'Invalid source URL' };
  }
  const targetOrigin = new URL(cleanUrl).origin;

  return new Promise((resolve) => {
    let settled = false;
    const authWin = new BrowserWindow({
      width: 520,
      height: 680,
      parent: mainWin && !mainWin.isDestroyed() ? mainWin : undefined,
      modal: false,
      title: 'Sign in to Update Source',
      autoHideMenuBar: true,
      backgroundColor: '#121216',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    attachWindowHandlers(authWin);

    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (!authWin.isDestroyed()) authWin.close();
      resolve({ ok });
    };

    authWin.webContents.on('did-finish-load', async () => {
      try {
        const current = authWin.webContents.getURL();
        if (current.startsWith(targetOrigin)) {
          const check = await sessionFetch(`${cleanUrl}/api/app-update/manifest`, {
            redirect: 'follow',
            headers: { Accept: 'application/json' },
          });
          const ct = (check.headers.get('content-type') || '').toLowerCase();
          if (check.ok && ct.includes('application/json')) {
            finish(true);
          }
        }
      } catch {
        // wait for user sign-in navigation
      }
    });

    authWin.on('closed', () => {
      if (!settled) {
        settled = true;
        resolve({ ok: true });
      }
    });

    authWin.loadURL(`${cleanUrl}/api/app-update/manifest`);
  });
});

ipcMain.handle('ytm:download-and-apply-update', async (_event, payload) => {
  const cleanUrl = normalizeUpdateSourceUrl(payload && payload.sourceUrl);
  try {
    const remoteHash = payload && typeof payload.remoteHash === 'string' ? payload.remoteHash : '';
    if (!/^https?:\/\//i.test(cleanUrl)) {
      return { ok: false, error: 'Invalid update source URL' };
    }

    const zipRes = await sessionFetch(`${cleanUrl}/api/download-project`, {
      method: 'GET',
      redirect: 'follow',
    });
    if (zipRes.status === 401 || zipRes.status === 403 || zipRes.status === 407) {
      return { ok: false, authRequired: true, authUrl: cleanUrl };
    }
    if (!zipRes.ok) {
      return { ok: false, error: `Download failed (HTTP ${zipRes.status})` };
    }

    const arrayBuf = await zipRes.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) {
      return { ok: false, authRequired: true, authUrl: cleanUrl };
    }

    const hashQuery = remoteHash ? `?hash=${encodeURIComponent(remoteHash)}` : '';
    const applyRes = await fetch(`http://127.0.0.1:${PORT}/api/app-update/apply-zip${hashQuery}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: buf,
    });
    const applyData = await applyRes.json();
    if (!applyRes.ok) {
      return { ok: false, error: applyData.error || 'Failed to apply update' };
    }
    return applyData;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/redirect/i.test(msg)) {
      return { ok: false, authRequired: true, authUrl: cleanUrl };
    }
    return { ok: false, error: msg };
  }
});

ipcMain.on('ytm:relaunch-app', async () => {
  if (isRelaunching) return;
  isRelaunching = true;
  if (lyricsWin && !lyricsWin.isDestroyed()) {
    lyricsWin.destroy();
    lyricsWin = null;
  }
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.hide();
    mainWin.destroy();
    mainWin = null;
  }
  await stopBackendAsync();
  app.relaunch();
  app.exit(0);
});

app.on('browser-window-created', (_event, win) => {
  attachWindowHandlers(win);
});

app.whenReady().then(async () => {
  const sessionUA = getCleanUserAgent(session.defaultSession.getUserAgent());
  if (sessionUA) {
    app.userAgentFallback = sessionUA;
    session.defaultSession.setUserAgent(sessionUA);
  }
  await ensureBackendRunning();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  stopBackend();
});

app.on('window-all-closed', () => {
  if (isRelaunching) return;
  stopBackend();
  if (process.platform !== 'darwin') app.quit();
});

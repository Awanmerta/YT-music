const { app, BrowserWindow, dialog, ipcMain, session, shell } = require('electron');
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

async function ensureBackendRunning() {
  if (await checkHealth()) return;

  const projectRoot = path.join(__dirname, '..');
  const env = buildSpawnEnv();
  const { bin, extraEnv } = resolveNodeBinary(env);
  const tsxCli = path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');

  let spawnError = null;

  if (fs.existsSync(tsxCli)) {
    serverProc = spawn(bin, [tsxCli, 'server.ts'], {
      cwd: projectRoot,
      windowsHide: true,
      env: { ...env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } else {
    const comspec =
      env.ComSpec ||
      path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    serverProc = spawn(comspec, ['/c', 'npm', 'run', 'dev'], {
      cwd: projectRoot,
      windowsHide: true,
      env,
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

  attachWindowHandlers(win);
  win.loadURL(APP_URL);
}

ipcMain.on('ytm:set-theme', (event, theme) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return;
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
  stopBackend();
  if (process.platform !== 'darwin') app.quit();
});

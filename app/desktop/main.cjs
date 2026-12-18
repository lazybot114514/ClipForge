const { app, BrowserWindow, Menu, shell, dialog, session, net: electronNet } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// =========================================================================
// Smart Portable + D-Drive First Storage Resolution:
// 1. Respect explicit CLIPFORGE_ROOT env if provided.
// 2. If running inside the dev/owner workspace (D:\antigravity\ClipForge\release\...),
//    keep using D:\antigravity\ClipForge seamlessly.
// 3. On a colleague's PC (portable folder anywhere):
//    - If app itself is on D: (or non-C: drive), keep data cleanly next to ClipForge.exe!
//    - If app was unzipped on C: (e.g. Desktop) and D: exists, default data to D:\ClipForgeData
//      so C: drive stays 100% clean!
//    - Otherwise fall back to <exeDir>\ClipForgeData.
// =========================================================================
function resolveClipForgeRoot() {
  if (process.env.CLIPFORGE_ROOT) return process.env.CLIPFORGE_ROOT;
  const exeDir = app.isPackaged ? path.dirname(process.execPath) : path.resolve(__dirname, '..', '..');
  // Owner workspace check (release\win-unpacked inside D:\antigravity\ClipForge)
  const grandParent = path.resolve(exeDir, '..', '..');
  if (fs.existsSync(path.join(grandParent, 'engine', 'ffmpeg', 'ffmpeg.exe'))) {
    return grandParent;
  }
  const drive = exeDir.slice(0, 2).toUpperCase();
  if (drive !== 'C:') {
    return exeDir;
  }
  if (fs.existsSync('D:\\')) {
    return 'D:\\ClipForgeData';
  }
  return path.join(exeDir, 'ClipForgeData');
}

const CLIPFORGE_ROOT = resolveClipForgeRoot();
const D_USER_DATA = path.join(CLIPFORGE_ROOT, 'data', 'cache', 'electron-userdata');
const D_CACHE = path.join(CLIPFORGE_ROOT, 'data', 'cache', 'electron-cache');
const D_DOWNLOADS = path.join(CLIPFORGE_ROOT, 'data', 'downloads');
const D_TEMP = path.join(CLIPFORGE_ROOT, 'data', 'cache', 'temp');
const BOOT_LOG = path.join(D_TEMP, 'desktop-boot.log');

for (const dir of [D_USER_DATA, D_CACHE, D_DOWNLOADS, D_TEMP]) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // ignore
  }
}

function logBoot(msg) {
  try {
    fs.appendFileSync(BOOT_LOG, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {
    // ignore
  }
}

try { fs.writeFileSync(BOOT_LOG, ''); } catch {}
logBoot(`starting packaged=${app.isPackaged} execPath=${process.execPath}`);

for (const [k, v] of [
  ['userData', D_USER_DATA],
  ['sessionData', D_CACHE],
  ['downloads', D_DOWNLOADS],
  ['temp', D_TEMP],
  ['logs', path.join(D_CACHE, 'logs')],
  ['crashDumps', path.join(D_CACHE, 'crashes')],
]) {
  try {
    app.setPath(k, v);
  } catch (e) {
    logBoot(`setPath(${k}) warn: ${e.message}`);
  }
}
app.commandLine.appendSwitch('disk-cache-dir', D_CACHE);
app.commandLine.appendSwitch('media-cache-dir', D_CACHE);
// Bypass Windows WPAD / corporate proxy auto-discovery for localhost (eliminates 3-4s blank screen stall!)
app.commandLine.appendSwitch('proxy-bypass-list', '127.0.0.1;localhost;<local>');

let mainWindow = null;
let serverProcess = null;
let embeddedServer = null;
let activePort = 3210;

// Ensure single instance
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// Fast (<2ms) TCP bind check — avoids Windows loopback ECONNREFUSED 800ms+ timeout!
function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

const REQUIRED_ENGINE_VERSION = '1.2.0';

function isClipForgeOnPort(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk.toString(); });
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(false);
        try {
          const j = JSON.parse(body);
          // Only reuse an existing server if it is the exact matching engine version (never attach to a stale old server!)
          resolve(Boolean(j?.ok && j?.name === 'ClipForge Engine' && j?.version === REQUIRED_ENGINE_VERSION));
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.setTimeout(350, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function resolvePort() {
  const preferred = Number(process.env.CLIPFORGE_PORT || 3210);
  if (await isPortFree(preferred)) return { port: preferred, alreadyRunning: false };
  if (await isClipForgeOnPort(preferred)) return { port: preferred, alreadyRunning: true };
  for (let p = preferred + 1; p < preferred + 30; p++) {
    if (await isPortFree(p)) return { port: p, alreadyRunning: false };
  }
  return { port: preferred, alreadyRunning: false };
}

function waitForServer(port, timeoutMs = 12000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const poll = () => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve();
        retry();
      });
      req.on('error', retry);
      req.setTimeout(500, () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        return reject(new Error(`ClipForge engine failed to start on port ${port}`));
      }
      setTimeout(poll, 80);
    };
    poll();
  });
}

async function ensureBackendRunning() {
  const { port, alreadyRunning } = await resolvePort();
  activePort = port;
  if (alreadyRunning) {
    logBoot(`reusing running backend on port ${port}`);
    return port;
  }

  // Locate single-file bundled CJS server (50x faster than 400+ node_modules files!) or dev ESM entry
  const bundledCjs = app.isPackaged
    ? path.join(process.resourcesPath, 'server', 'server.cjs')
    : path.join(__dirname, '..', 'server', 'dist', 'server.cjs');
  const serverEntry = app.isPackaged
    ? path.join(process.resourcesPath, 'server', 'index.mjs')
    : path.join(__dirname, '..', 'server', 'index.mjs');

  const clientDist = app.isPackaged
    ? path.join(process.resourcesPath, 'client', 'dist')
    : path.join(__dirname, '..', 'client', 'dist');

  const bundledFfmpegDir = app.isPackaged
    ? path.join(process.resourcesPath, 'engine', 'ffmpeg')
    : path.join(CLIPFORGE_ROOT, 'engine', 'ffmpeg');

  // Inject Electron's Chromium-backed net.fetch so outbound API calls (SiliconFlow TTS, AI, Stock)
  // automatically obey Windows system proxy & corporate root certificates!
  if (electronNet && typeof electronNet.fetch === 'function') {
    globalThis.__clipforgeNetFetch = (...args) => electronNet.fetch(...args);
  }

  // Fast path: run Express + WS engine IN-PROCESS inside Electron Main (eliminates 2nd 199MB exe spawn & AV scan!)
  process.env.CLIPFORGE_EMBEDDED = '1';
  process.env.CLIPFORGE_ROOT = CLIPFORGE_ROOT;
  process.env.CLIPFORGE_PORT = String(port);
  process.env.CLIPFORGE_CLIENT_DIST = clientDist;
  process.env.CLIPFORGE_FFMPEG_DIR = bundledFfmpegDir;
  process.env.TEMP = D_TEMP;
  process.env.TMP = D_TEMP;

  try {
    if (fs.existsSync(bundledCjs)) {
      logBoot(`loading single-file engine: ${bundledCjs} on port ${port}`);
      const mod = require(bundledCjs);
      const started = await mod.startClipForgeServer(port);
      embeddedServer = started.server;
      logBoot(`embedded backend listening on port ${port}`);
      return port;
    }
    logBoot(`starting embedded engine: ${serverEntry} on port ${port}`);
    const mod = await import(pathToFileURL(serverEntry).href);
    const started = await mod.startClipForgeServer(port);
    embeddedServer = started.server;
    logBoot(`embedded backend listening on port ${port}`);
    return port;
  } catch (embedErr) {
    logBoot(`embedded start fallback: ${embedErr.message}`);
  }

  // Fallback: spawn external Node runtime if embedded import fails
  const fallbackEntry = fs.existsSync(bundledCjs) ? bundledCjs : serverEntry;
  serverProcess = spawn(process.execPath, [fallbackEntry], {
    env: {
      ...process.env,
      CLIPFORGE_EMBEDDED: '0',
      ELECTRON_RUN_AS_NODE: '1',
      CLIPFORGE_ROOT,
      CLIPFORGE_PORT: String(port),
      CLIPFORGE_CLIENT_DIST: clientDist,
      CLIPFORGE_FFMPEG_DIR: bundledFfmpegDir,
      TEMP: D_TEMP,
      TMP: D_TEMP,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProcess.stdout?.on('data', (d) => logBoot(`[server] ${d.toString().trim()}`));
  serverProcess.stderr?.on('data', (d) => logBoot(`[server:err] ${d.toString().trim()}`));
  serverProcess.on('error', (err) => logBoot(`[server:spawn-err] ${err.message}`));

  await waitForServer(port);
  logBoot(`backend healthy on port ${port}`);
  return port;
}

function createWindow() {
  Menu.setApplicationMenu(null);

  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1120,
    minHeight: 680,
    title: 'ClipForge',
    ...(process.platform === 'win32' ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#151619', symbolColor: '#e7e9ee', height: 52 },
    } : {}),
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#101114',
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Allow F12 DevTools for power users / debugging
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' && input.type === 'keyDown') {
      mainWindow.webContents.toggleDevTools();
    }
  });

  mainWindow.webContents.once('dom-ready', () => logBoot('renderer dom-ready'));
  mainWindow.webContents.once('did-finish-load', () => logBoot('renderer did-finish-load'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  return mainWindow;
}

app.whenReady().then(async () => {
  try {
    logBoot('app ready');
    // Grant microphone / media permission for local ClipForge voiceover recording
    session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
      if (['media', 'audioCapture', 'microphone'].includes(permission)) return true;
      return true;
    });
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      if (['media', 'audioCapture', 'microphone', 'fullscreen'].includes(permission)) {
        return callback(true);
      }
      callback(false);
    });

    // Ensure loopback traffic never stalls on Windows WPAD/system proxy resolution
    try {
      await session.defaultSession.setProxy({
        mode: 'system',
        proxyBypassRules: '127.0.0.1,localhost,<local>',
      });
    } catch { /* ignore */ }

    // Start embedded engine first (fast ~150-400ms single-file CJS), then open window immediately loading URL!
    const portPromise = ensureBackendRunning();
    const win = createWindow();
    logBoot('window created');
    const port = await portPromise;
    if (win && !win.isDestroyed()) {
      win.loadURL(`http://127.0.0.1:${port}`);
      logBoot(`loadURL dispatched http://127.0.0.1:${port}`);
    }
  } catch (err) {
    logBoot(`FATAL: ${err.stack || err.message}`);
    dialog.showErrorBox('ClipForge 启动失败', String(err.message || err));
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (embeddedServer) {
    try { embeddedServer.close(); } catch { /* ignore */ }
    embeddedServer = null;
  }
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill();
    } catch {
      // ignore
    }
  }
  app.quit();
});

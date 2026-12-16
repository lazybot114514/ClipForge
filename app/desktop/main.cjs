const { app, BrowserWindow, Menu, shell, dialog, session } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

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

let mainWindow = null;
let serverProcess = null;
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

function checkPortInUse(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200 ? 'clipforge' : 'other');
    });
    req.on('error', () => {
      const srv = net.createServer();
      srv.once('error', () => resolve('other'));
      srv.once('listening', () => {
        srv.close(() => resolve('free'));
      });
      srv.listen(port, '127.0.0.1');
    });
    req.setTimeout(800, () => {
      req.destroy();
      resolve('free');
    });
  });
}

async function resolvePort() {
  const s3210 = await checkPortInUse(3210);
  if (s3210 === 'clipforge') return { port: 3210, alreadyRunning: true };
  if (s3210 === 'free') return { port: 3210, alreadyRunning: false };
  for (let p = 3211; p < 3240; p++) {
    const st = await checkPortInUse(p);
    if (st === 'free') return { port: p, alreadyRunning: false };
  }
  return { port: 3210, alreadyRunning: false };
}

function waitForServer(port, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const poll = () => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve();
        retry();
      });
      req.on('error', retry);
      req.setTimeout(1000, () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        return reject(new Error(`ClipForge engine failed to start on port ${port}`));
      }
      setTimeout(poll, 250);
    };
    poll();
  });
}

async function ensureBackendRunning() {
  const { port, alreadyRunning } = await resolvePort();
  activePort = port;
  if (alreadyRunning) {
    return port;
  }

  // Locate server entry (packaged resources OR dev workspace)
  const serverEntry = app.isPackaged
    ? path.join(process.resourcesPath, 'server', 'index.mjs')
    : path.join(__dirname, '..', 'server', 'index.mjs');

  const clientDist = app.isPackaged
    ? path.join(process.resourcesPath, 'client', 'dist')
    : path.join(__dirname, '..', 'client', 'dist');

  const bundledFfmpegDir = app.isPackaged
    ? path.join(process.resourcesPath, 'engine', 'ffmpeg')
    : path.join(CLIPFORGE_ROOT, 'engine', 'ffmpeg');

  // Spawn using Electron's embedded Node runtime (ELECTRON_RUN_AS_NODE=1) -> zero system Node dependency!
  logBoot(`spawning backend: ${serverEntry} on port ${port}`);
  serverProcess = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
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

function createWindow(port) {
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

  mainWindow.loadURL(`http://127.0.0.1:${port}`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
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
    const port = await ensureBackendRunning();
    createWindow(port);
    logBoot('window created');
  } catch (err) {
    logBoot(`FATAL: ${err.stack || err.message}`);
    dialog.showErrorBox('ClipForge 启动失败', String(err.message || err));
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill();
    } catch {
      // ignore
    }
  }
  app.quit();
});

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = process.env.CLIPFORGE_ROOT || 'D:\\antigravity\\ClipForge';

const DEFAULT_CONFIG = {
  storageRoot: path.join(ROOT_DIR, 'data'),
  paths: {
    projects: path.join(ROOT_DIR, 'data', 'projects'),
    media: path.join(ROOT_DIR, 'data', 'media'),
    proxies: path.join(ROOT_DIR, 'data', 'proxies'),
    cache: path.join(ROOT_DIR, 'data', 'cache'),
    downloads: path.join(ROOT_DIR, 'data', 'downloads'),
    models: path.join(ROOT_DIR, 'data', 'models'),
    exports: path.join(ROOT_DIR, 'data', 'exports'),
  },
  preferences: {
    keymap: 'jianying', // 'jianying' | 'premiere'
    autoProxy: true,
    proxyMaxHeight: 720,
    autosaveIntervalSec: 30,
    defaultWhisperModel: 'base',
    defaultWhisperLanguage: 'zh',
  },
  ai: {
    provider: 'local', // 'local' | 'openai' | 'gemini' | 'deepseek' | 'ollama' | 'custom'
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
  },
  tts: {
    provider: 'siliconflow', // 'siliconflow' | 'local'
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKey: '',
    model: 'FunAudioLLM/CosyVoice2-0.5B',
    defaultVoice: 'FunAudioLLM/CosyVoice2-0.5B:claire',
    speed: 1.0,
    gain: 0,
  },
  stock: {
    pexelsApiKey: '',
    pixabayApiKey: '',
  },
};

function resolveBinary(name, fallbackDir) {
  const candidates = [
    process.env.CLIPFORGE_FFMPEG_DIR ? path.join(process.env.CLIPFORGE_FFMPEG_DIR, name) : null,
    path.join(ROOT_DIR, 'engine', 'ffmpeg', name),
    fallbackDir ? path.join(fallbackDir, name) : null,
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0] || name;
}

export const ENGINE_PATHS = {
  ffmpeg: resolveBinary('ffmpeg.exe', path.resolve(__dir, '..', 'engine', 'ffmpeg')),
  ffprobe: resolveBinary('ffprobe.exe', path.resolve(__dir, '..', 'engine', 'ffmpeg')),
  python: fs.existsSync(path.join(ROOT_DIR, 'engine', 'pyvenv', 'Scripts', 'python.exe'))
    ? path.join(ROOT_DIR, 'engine', 'pyvenv', 'Scripts', 'python.exe')
    : 'python',
  whisperScript: path.join(__dir, 'whisper_asr.py'),
};

export const CONFIG_FILE = path.join(ROOT_DIR, 'data', 'config.json');

export function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  return dirPath;
}

export function loadConfig() {
  ensureDir(path.dirname(CONFIG_FILE));
  if (!fs.existsSync(CONFIG_FILE)) {
    saveConfig(DEFAULT_CONFIG);
    return structuredClone(DEFAULT_CONFIG);
  }
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    const merged = {
      ...DEFAULT_CONFIG,
      ...raw,
      paths: { ...DEFAULT_CONFIG.paths, ...(raw.paths || {}) },
      preferences: { ...DEFAULT_CONFIG.preferences, ...(raw.preferences || {}) },
      ai: { ...DEFAULT_CONFIG.ai, ...(raw.ai || {}) },
      tts: { ...DEFAULT_CONFIG.tts, ...(raw.tts || {}) },
      stock: { ...DEFAULT_CONFIG.stock, ...(raw.stock || {}) },
    };
    ensureAllStorageDirs(merged);
    return merged;
  } catch {
    saveConfig(DEFAULT_CONFIG);
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveConfig(cfg) {
  ensureDir(path.dirname(CONFIG_FILE));
  ensureAllStorageDirs(cfg);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
  return cfg;
}

export function ensureAllStorageDirs(cfg = DEFAULT_CONFIG) {
  for (const p of Object.values(cfg.paths)) {
    ensureDir(p);
  }
  ensureDir(path.join(cfg.paths.cache, 'thumbnails'));
  ensureDir(path.join(cfg.paths.cache, 'waveforms'));
  ensureDir(path.join(cfg.paths.cache, 'temp'));
}

export function getDirSizeBytes(dirPath) {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    try {
      if (entry.isDirectory()) {
        total += getDirSizeBytes(full);
      } else if (entry.isFile()) {
        total += fs.statSync(full).size;
      }
    } catch {
      // ignore transient files
    }
  }
  return total;
}

export async function getDirSizeBytesAsync(dirPath) {
  let total = 0;
  try {
    const entries = await fsp.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      try {
        if (entry.isDirectory()) {
          total += await getDirSizeBytesAsync(full);
        } else if (entry.isFile()) {
          const st = await fsp.stat(full);
          total += st.size;
        }
      } catch {
        // ignore transient files
      }
    }
  } catch {
    return 0;
  }
  return total;
}

export async function getStorageStatsAsync(cfg = loadConfig()) {
  const buckets = {};
  let totalBytes = 0;
  const entries = Object.entries(cfg.paths);
  const sizes = await Promise.all(entries.map(([, dirPath]) => getDirSizeBytesAsync(dirPath)));
  entries.forEach(([key, dirPath], i) => {
    buckets[key] = { path: dirPath, bytes: sizes[i] };
    totalBytes += sizes[i];
  });
  return {
    root: cfg.storageRoot,
    totalBytes,
    buckets,
    ffmpegReady: fs.existsSync(ENGINE_PATHS.ffmpeg) && fs.existsSync(ENGINE_PATHS.ffprobe),
    whisperReady: fs.existsSync(ENGINE_PATHS.python),
  };
}

export function getStorageStats(cfg = loadConfig()) {
  const buckets = {};
  let totalBytes = 0;
  for (const [key, dirPath] of Object.entries(cfg.paths)) {
    const bytes = getDirSizeBytes(dirPath);
    buckets[key] = { path: dirPath, bytes };
    totalBytes += bytes;
  }
  return {
    root: cfg.storageRoot,
    totalBytes,
    buckets,
    ffmpegReady: fs.existsSync(ENGINE_PATHS.ffmpeg) && fs.existsSync(ENGINE_PATHS.ffprobe),
    whisperReady: fs.existsSync(ENGINE_PATHS.python),
  };
}

export function cleanStorageBuckets(targets = ['cache', 'proxies'], cfg = loadConfig()) {
  const freed = {};
  for (const key of targets) {
    if (!['cache', 'proxies', 'downloads'].includes(key)) continue;
    const dir = cfg.paths[key];
    if (!dir || !fs.existsSync(dir)) continue;
    const before = getDirSizeBytes(dir);
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      try {
        fs.rmSync(full, { recursive: true, force: true });
      } catch {
        // ignore locked files
      }
    }
    ensureAllStorageDirs(cfg);
    const after = getDirSizeBytes(dir);
    freed[key] = Math.max(0, before - after);
  }
  return freed;
}

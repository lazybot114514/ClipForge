import { spawn } from 'node:child_process';
import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import multer from 'multer';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { buildCompactContext, getOpenAIToolsSchema, parseLocalCommand, planWithExternalLLM } from './aiEngine.mjs';
import { downloadStockToDDrive, ensureBuiltInAssets, getBuiltInLibrary, searchStockMedia, SFX_DIR, STICKERS_DIR } from './assetsHub.mjs';
import { generateSrtContent, getExportJob, listExportJobs, startExportJob } from './exporter.mjs';
import {
  detectBeats,
  detectHardwareEncoder,
  detectSilences,
  generateFilmstrip,
  generateProxy,
  generateThumbnail,
  generateWaveform,
  probeMedia,
  runProcess,
} from './ffmpeg.mjs';
import {
  cleanStorageBuckets,
  ENGINE_PATHS,
  ensureDir,
  getStorageStats,
  getStorageStatsAsync,
  loadConfig,
  ROOT_DIR,
  saveConfig,
} from './paths.mjs';
import {
  applyActions,
  ASPECT_PRESETS,
  COLOR_PRESETS,
  createEmptyProject,
  createSnapshot,
  findClip,
  listProjects,
  loadProject,
  redoProject,
  saveProject,
  uid,
  undoProject,
} from './projectStore.mjs';
import {
  cloneSiliconFlowVoice,
  deleteSiliconFlowVoice,
  listAllVoices,
  synthesizeSpeech,
} from './ttsEngine.mjs';

const PORT = Number(process.env.CLIPFORGE_PORT || 3210);
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// Ensure D-drive config exists synchronously (fast ~1ms); defer asset synthesis & probes until after listen()
loadConfig();
let cachedHwEncoder = null;
let cachedStorageStats = null;

function warmBackgroundProbes() {
  setImmediate(() => {
    try { ensureBuiltInAssets(); } catch { /* ignore */ }
  });
  setTimeout(() => {
    getStorageStatsAsync().then((s) => { cachedStorageStats = s; }).catch(() => {});
    detectHardwareEncoder().then((hw) => { cachedHwEncoder = hw; }).catch(() => {});
  }, 1500);
}

// Broadcast helper to all connected UI tabs (live sync when Antigravity/GPT edits via API/MCP!)
function broadcast(payload) {
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(msg);
    }
  }
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'connected', serverTime: Date.now(), storageRoot: loadConfig().storageRoot }));
});

// Configure multer to store uploaded media strictly on D drive
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const cfg = loadConfig();
    ensureDir(cfg.paths.media);
    cb(null, cfg.paths.media);
  },
  filename: (req, file, cb) => {
    // Fix UTF-8 filename encoding from multipart headers
    const decoded = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const ext = path.extname(decoded) || '.mp4';
    const base = path.basename(decoded, ext).replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    cb(null, `${base}_${uid('m')}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 * 1024 } });

// ---------------- Health, Bootstrap, Config & D-Drive Storage ----------------

app.get('/api/health', async (req, res) => {
  if (req.query.full === '1') {
    cachedHwEncoder = await detectHardwareEncoder();
    cachedStorageStats = getStorageStats();
  }
  res.json({
    ok: true,
    name: 'ClipForge Engine',
    version: '1.2.0',
    capabilities: ['bootstrap', 'tts', 'voice-clone'],
    rootDir: ROOT_DIR,
    hardwareEncoder: cachedHwEncoder || 'detecting',
    storage: cachedStorageStats || {
      root: loadConfig().storageRoot,
      ffmpegReady: fs.existsSync(ENGINE_PATHS.ffmpeg),
      whisperReady: fs.existsSync(ENGINE_PATHS.python),
    },
  });
});

function sanitizeConfigForClient(cfg) {
  const maskKey = (k) => (k ? `${k.slice(0, 4)}••••${k.slice(-4)}` : '');
  return {
    ...cfg,
    ai: {
      ...cfg.ai,
      apiKey: '',
      apiKeyMasked: maskKey(cfg.ai?.apiKey),
      hasApiKey: Boolean(cfg.ai?.apiKey),
    },
    tts: {
      ...(cfg.tts || {}),
      apiKey: '',
      apiKeyMasked: maskKey(cfg.tts?.apiKey),
      hasApiKey: Boolean(cfg.tts?.apiKey),
    },
    presets: { aspectRatios: ASPECT_PRESETS, colorPresets: COLOR_PRESETS },
  };
}

// Single-shot fast startup payload (<3ms) so the UI renders immediately without waterfall or disk walk!
app.get('/api/bootstrap', (req, res) => {
  const cfg = loadConfig();
  let list = listProjects();
  if (list.length === 0) {
    const initial = createEmptyProject('我的第一个项目');
    saveProject(initial);
    list = listProjects();
  }
  const activeProject = list.length > 0 ? loadProject(list[0].id) : null;
  res.json({
    config: sanitizeConfigForClient(cfg),
    projectsList: list,
    project: activeProject,
    storage: cachedStorageStats,
  });
});

app.get('/api/config', (req, res) => {
  res.json(sanitizeConfigForClient(loadConfig()));
});

app.put('/api/config', (req, res) => {
  const current = loadConfig();
  const body = req.body || {};
  const nextTts = {
    ...(current.tts || {}),
    ...(body.tts || {}),
    apiKey: body.tts?.clearApiKey
      ? ''
      : (body.tts?.apiKey !== undefined && String(body.tts.apiKey).trim() !== '' ? String(body.tts.apiKey).trim() : (current.tts?.apiKey || '')),
  };
  delete nextTts.apiKeyMasked;
  delete nextTts.hasApiKey;
  delete nextTts.clearApiKey;

  const nextAi = {
    ...current.ai,
    ...(body.ai || {}),
    // Keep existing API key if UI sends blank mask
    apiKey: body.ai?.apiKey !== undefined && body.ai.apiKey !== '' ? body.ai.apiKey : current.ai.apiKey,
  };
  delete nextAi.apiKeyMasked;
  delete nextAi.hasApiKey;

  const next = {
    ...current,
    paths: { ...current.paths, ...(body.paths || {}) },
    preferences: { ...current.preferences, ...(body.preferences || {}) },
    ai: nextAi,
    tts: nextTts,
    stock: {
      ...current.stock,
      ...(body.stock || {}),
    },
  };
  saveConfig(next);
  cachedStorageStats = getStorageStats(next);
  res.json({ ok: true, config: sanitizeConfigForClient(next), storage: cachedStorageStats });
});

app.get('/api/storage', async (req, res) => {
  cachedStorageStats = await getStorageStatsAsync();
  res.json(cachedStorageStats);
});

app.post('/api/storage/clean', (req, res) => {
  const targets = Array.isArray(req.body?.targets) ? req.body.targets : ['cache', 'proxies'];
  const freed = cleanStorageBuckets(targets);
  cachedStorageStats = getStorageStats();
  res.json({ ok: true, freed, storage: cachedStorageStats });
});

// ---------------- Projects CRUD + Undo/Redo ----------------

app.get('/api/projects', (req, res) => {
  let list = listProjects();
  if (list.length === 0) {
    const initial = createEmptyProject('我的第一个项目');
    saveProject(initial);
    list = listProjects();
  }
  res.json({ projects: list });
});

app.post('/api/projects', (req, res) => {
  const name = req.body?.name || `新项目 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
  const proj = createEmptyProject(name);
  if (req.body?.aspectRatio && ASPECT_PRESETS[req.body.aspectRatio]) {
    proj.settings.aspectRatio = req.body.aspectRatio;
    proj.settings.width = ASPECT_PRESETS[req.body.aspectRatio].width;
    proj.settings.height = ASPECT_PRESETS[req.body.aspectRatio].height;
  }
  if ([24, 25, 30, 50, 60, 120].includes(Number(req.body?.fps))) {
    proj.settings.fps = Number(req.body.fps);
  }
  saveProject(proj);
  res.json({ project: proj });
});

app.get('/api/projects/:id', (req, res) => {
  const proj = loadProject(req.params.id);
  if (!proj) return res.status(404).json({ error: 'Project not found' });
  res.json({ project: proj });
});

app.put('/api/projects/:id', (req, res) => {
  const existing = loadProject(req.params.id);
  const incoming = req.body?.project || req.body;
  if (!incoming || !incoming.id) return res.status(400).json({ error: 'Invalid project payload' });
  const saved = saveProject(incoming, { recordUndo: Boolean(req.body?.recordUndo && existing), prevSnapshot: existing });
  broadcast({ type: 'project:updated', projectId: saved.id, project: saved, source: req.body?.source || 'ui' });
  res.json({ project: saved });
});

app.post('/api/projects/:id/snapshot', (req, res) => {
  const proj = loadProject(req.params.id);
  if (!proj) return res.status(404).json({ error: 'Project not found' });
  const file = createSnapshot(proj, req.body?.label || 'manual');
  res.json({ ok: true, snapshotPath: file });
});

app.post('/api/projects/:id/undo', (req, res) => {
  const prev = undoProject(req.params.id);
  if (!prev) return res.status(400).json({ error: 'Nothing to undo' });
  broadcast({ type: 'project:updated', projectId: prev.id, project: prev, source: 'undo' });
  res.json({ project: prev });
});

app.post('/api/projects/:id/redo', (req, res) => {
  const next = redoProject(req.params.id);
  if (!next) return res.status(400).json({ error: 'Nothing to redo' });
  broadcast({ type: 'project:updated', projectId: next.id, project: next, source: 'redo' });
  res.json({ project: next });
});

// ---------------- Media Ingestion, Proxy, Waveform & Byte-Range Streaming ----------------

async function ingestMediaIntoProject(project, filePath, originalName) {
  const cfg = loadConfig();
  const meta = await probeMedia(filePath);
  const mediaId = uid('med');
  const thumbPath = path.join(cfg.paths.cache, 'thumbnails', `${mediaId}_thumb.jpg`);
  const stripPath = path.join(cfg.paths.cache, 'thumbnails', `${mediaId}_strip.jpg`);
  const wavePath = path.join(cfg.paths.cache, 'waveforms', `${mediaId}.json`);
  const proxyPath = path.join(cfg.paths.proxies, `${mediaId}_proxy.mp4`);

  let hasThumb = false;
  let hasStrip = false;
  let waveform = null;

  if (meta.type === 'video' || meta.type === 'image') {
    try {
      await generateThumbnail(filePath, thumbPath, meta.type === 'video' ? Math.min(0.5, meta.duration * 0.2) : 0);
      hasThumb = true;
    } catch { /* ignore */ }
  }
  if (meta.type === 'video') {
    try {
      await generateFilmstrip(filePath, stripPath, meta.duration, Math.min(12, Math.max(4, Math.ceil(meta.duration / 2))));
      hasStrip = true;
    } catch { /* ignore */ }
  }
  if (meta.hasAudio) {
    try {
      waveform = await generateWaveform(filePath, wavePath, 220);
    } catch { /* ignore */ }
  }

  const item = {
    id: mediaId,
    name: originalName || path.basename(filePath),
    path: filePath,
    type: meta.type,
    duration: meta.duration,
    width: meta.width,
    height: meta.height,
    fps: meta.fps,
    hasAudio: meta.hasAudio,
    hasVideo: meta.hasVideo,
    sizeBytes: meta.sizeBytes,
    thumbUrl: hasThumb ? `/api/cache/thumbnails/${mediaId}_thumb.jpg` : null,
    filmstripUrl: hasStrip ? `/api/cache/thumbnails/${mediaId}_strip.jpg` : null,
    waveformUrl: waveform ? `/api/cache/waveforms/${mediaId}.json` : null,
    waveformPeaks: waveform ? waveform.bins : null,
    proxyPath: null,
    proxyStatus: meta.type === 'video' && meta.height > (cfg.preferences.proxyMaxHeight || 720) && cfg.preferences.autoProxy ? 'generating' : 'not_needed',
    addedAt: new Date().toISOString(),
  };

  project.media.push(item);
  saveProject(project);

  // Background proxy generation on D drive for HD/4K videos so Intel UHD plays smoothly!
  if (item.proxyStatus === 'generating') {
    generateProxy(filePath, proxyPath, cfg.preferences.proxyMaxHeight || 720)
      .then(() => {
        const fresh = loadProject(project.id);
        if (!fresh) return;
        const m = fresh.media.find((x) => x.id === mediaId);
        if (m) {
          m.proxyPath = proxyPath;
          m.proxyStatus = 'ready';
          saveProject(fresh);
          broadcast({ type: 'project:updated', projectId: fresh.id, project: fresh, source: 'proxy' });
        }
      })
      .catch(() => {
        const fresh = loadProject(project.id);
        if (!fresh) return;
        const m = fresh.media.find((x) => x.id === mediaId);
        if (m) {
          m.proxyStatus = 'failed';
          saveProject(fresh);
        }
      });
  }

  return item;
}

app.post('/api/projects/:id/media/upload', upload.array('files', 20), async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const ingested = [];
    for (const file of req.files || []) {
      const decodedName = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const item = await ingestMediaIntoProject(project, file.path, decodedName);
      ingested.push(item);
    }
    broadcast({ type: 'project:updated', projectId: project.id, project, source: 'upload' });
    res.json({ ok: true, media: ingested, project });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Live Voiceover Microphone Recording -> transcode to lossless 48kHz WAV on D drive & drop onto Dialogue Track A1!
app.post('/api/projects/:id/media/voiceover', upload.single('audio'), async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    if (!req.file) return res.status(400).json({ error: '未收到录音音频数据' });

    const cfg = loadConfig();
    const startTime = Math.max(0, Number(req.body?.startTime || 0));
    const autoCaptions = req.body?.autoCaptions === 'true' || req.body?.autoCaptions === true;
    const stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false }).replace(/:/g, '');
    const displayName = req.body?.name?.trim() || `人声配音_${stamp}.wav`;
    const wavPath = path.join(cfg.paths.media, `voiceover_${stamp}_${uid('vo')}.wav`);

    // Transcode incoming browser webm/ogg/wav recording to clean 48kHz stereo PCM WAV on D drive
    await runProcess(ENGINE_PATHS.ffmpeg, [
      '-y',
      '-i', req.file.path,
      '-vn',
      '-ac', '2',
      '-ar', '48000',
      '-c:a', 'pcm_s16le',
      wavPath,
    ]);
    fs.rmSync(req.file.path, { force: true });

    const media = await ingestMediaIntoProject(project, wavPath, displayName);
    const dialogueTrack = project.tracks.find((t) => t.id === 'track_a1')
      || project.tracks.find((t) => t.type === 'audio' && t.role === 'dialogue')
      || project.tracks.find((t) => t.type === 'audio');

    const prevIds = new Set((dialogueTrack?.clips || []).map((c) => c.id));
    const { project: updated, log } = applyActions(project, [{
      type: 'add_clip',
      mediaId: media.id,
      trackId: dialogueTrack?.id,
      clipType: 'audio',
      name: displayName.replace(/\.wav$/i, ''),
      start: startTime,
      duration: media.duration,
    }]);
    let finalProject = saveProject(updated, { recordUndo: true, prevSnapshot: project });
    const newClip = finalProject.tracks.find((t) => t.id === dialogueTrack?.id)?.clips.find((c) => !prevIds.has(c.id));

    let captionCount = 0;
    if (autoCaptions && newClip) {
      try {
        const capRes = await executeWhisperCaptions(finalProject, newClip.id, {
          model: req.body?.whisperModel || cfg.preferences.defaultWhisperModel || 'base',
          language: 'zh',
        });
        finalProject = capRes.project;
        captionCount = capRes.count || 0;
      } catch (capErr) {
        log.push(`配音已入轨，但自动转字幕跳过：${capErr.message}`);
      }
    }

    broadcast({ type: 'project:updated', projectId: finalProject.id, project: finalProject, source: 'voiceover' });
    res.json({ ok: true, media, clipId: newClip?.id, captionCount, log, project: finalProject });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------- Native Windows DirectShow Microphone Recorder (100% Immune to Chromium WASAPI / Intel SST bugs!) ----------------

const activeNativeRecordings = new Map();

async function listDirectShowAudioDevices() {
  const { stderr } = await runProcess(ENGINE_PATHS.ffmpeg, [
    '-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy',
  ], { allowNonZero: true });
  const devices = [];
  const lines = stderr.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/"([^"]+)"\s+\(audio\)/);
    if (m && m[1]) {
      let altName = null;
      const nextLine = lines[i + 1] || '';
      const mAlt = nextLine.match(/Alternative name\s+"([^"]+)"/i);
      if (mAlt && mAlt[1]) altName = mAlt[1];
      devices.push({ name: m[1], altName });
    }
  }
  return devices;
}

app.get('/api/audio/devices', async (req, res) => {
  try {
    const devices = await listDirectShowAudioDevices();
    res.json({ ok: true, devices: devices.map((d) => d.name), details: devices });
  } catch (err) {
    res.json({ ok: false, devices: [], error: err.message });
  }
});

app.post('/api/projects/:id/voiceover/native/start', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });

    const devices = await listDirectShowAudioDevices();
    if (devices.length === 0) {
      return res.status(400).json({ error: '系统未检测到可用麦克风设备' });
    }

    const requested = String(req.body?.deviceName || '').trim();
    let chosen = devices.find((d) => requested && (requested === d.name || requested.includes(d.name) || d.name.includes(requested)));
    if (!chosen) {
      chosen = devices.find((d) => /麦克风阵列|Microphone Array|智音/i.test(d.name)) || devices[0];
    }

    const cfg = loadConfig();
    ensureDir(cfg.paths.media);
    const stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false }).replace(/:/g, '');
    const recId = uid('rec');
    const wavPath = path.join(cfg.paths.media, `voiceover_${stamp}_${recId}.wav`);
    const displayName = req.body?.name?.trim() || `人声配音_${stamp}.wav`;

    // Use pure-ASCII DirectShow Alternative name to completely avoid Windows UTF-8/® encoding bugs!
    const dshowInput = `audio=${chosen.altName || chosen.name}`;
    const proc = spawn(ENGINE_PATHS.ffmpeg, [
      '-y',
      '-f', 'dshow',
      '-audio_buffer_size', '50',
      '-i', dshowInput,
      '-ac', '2',
      '-ar', '48000',
      '-c:a', 'pcm_s16le',
      wavPath,
    ], { windowsHide: true });

    let stderrBuf = '';
    let exitedEarly = false;
    let exitCode = null;
    proc.stderr.on('data', (d) => { stderrBuf += d.toString(); });
    proc.on('close', (code) => { exitedEarly = true; exitCode = code; });

    await new Promise((r) => setTimeout(r, 600));
    if (exitedEarly) {
      return res.status(500).json({ error: `打开麦克风「${chosen.name}」失败 (code=${exitCode})：${stderrBuf.slice(-350)}` });
    }

    activeNativeRecordings.set(recId, {
      recId,
      projectId: project.id,
      deviceName: chosen.name,
      wavPath,
      displayName,
      startTime: Math.max(0, Number(req.body?.startTime || 0)),
      autoCaptions: Boolean(req.body?.autoCaptions),
      whisperModel: req.body?.whisperModel || cfg.preferences.defaultWhisperModel || 'base',
      proc,
      startedAt: Date.now(),
      isExited: () => exitedEarly,
      getExitCode: () => exitCode,
      getStderr: () => stderrBuf,
    });

    res.json({ ok: true, recId, deviceName: chosen.name });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects/:id/voiceover/native/stop', async (req, res) => {
  try {
    const recId = req.body?.recId;
    const rec = activeNativeRecordings.get(recId);
    if (!rec) return res.status(404).json({ error: '未找到进行中的录音会话' });
    activeNativeRecordings.delete(recId);

    // Gracefully finalize WAV header by sending 'q' to FFmpeg stdin
    if (!rec.isExited()) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        rec.proc.once('close', finish);
        try {
          rec.proc.stdin.write('q\n');
          rec.proc.stdin.end();
        } catch {
          try { rec.proc.kill('SIGINT'); } catch {}
        }
        setTimeout(() => {
          if (!done) {
            try { rec.proc.kill(); } catch {}
            finish();
          }
        }, 3000);
      });
    }

    if (!fs.existsSync(rec.wavPath) || fs.statSync(rec.wavPath).size < 1000) {
      const tail = (rec.getStderr?.() || '').trim().slice(-300);
      return res.status(400).json({
        error: tail
          ? `录音未采到音频 (code=${rec.getExitCode?.()})：${tail}`
          : '录音时间太短或未采到音频',
      });
    }

    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });

    const media = await ingestMediaIntoProject(project, rec.wavPath, rec.displayName);
    const dialogueTrack = project.tracks.find((t) => t.id === 'track_a1')
      || project.tracks.find((t) => t.type === 'audio' && t.role === 'dialogue')
      || project.tracks.find((t) => t.type === 'audio');

    const prevIds = new Set((dialogueTrack?.clips || []).map((c) => c.id));
    const { project: updated, log } = applyActions(project, [{
      type: 'add_clip',
      mediaId: media.id,
      trackId: dialogueTrack?.id,
      clipType: 'audio',
      name: rec.displayName.replace(/\.wav$/i, ''),
      start: rec.startTime,
      duration: media.duration,
    }]);
    let finalProject = saveProject(updated, { recordUndo: true, prevSnapshot: project });
    const newClip = finalProject.tracks.find((t) => t.id === dialogueTrack?.id)?.clips.find((c) => !prevIds.has(c.id));

    let captionCount = 0;
    if (rec.autoCaptions && newClip) {
      try {
        const capRes = await executeWhisperCaptions(finalProject, newClip.id, {
          model: rec.whisperModel,
          language: 'zh',
        });
        finalProject = capRes.project;
        captionCount = capRes.count || 0;
      } catch (capErr) {
        log.push(`配音已入轨，但自动转字幕跳过：${capErr.message}`);
      }
    }

    broadcast({ type: 'project:updated', projectId: finalProject.id, project: finalProject, source: 'voiceover' });
    res.json({ ok: true, media, clipId: newClip?.id, captionCount, deviceName: rec.deviceName, log, project: finalProject });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Zero-copy local file path import (super fast for huge 4K files already on D: drive & for Antigravity/MCP!)
app.post('/api/projects/:id/media/import-local', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const filePath = req.body?.filePath;
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(400).json({ error: `文件不存在: ${filePath}` });
    }
    const item = await ingestMediaIntoProject(project, filePath, path.basename(filePath));
    if (req.body?.addToTimeline) {
      const { project: updated } = applyActions(project, [{ type: 'add_clip', mediaId: item.id }]);
      saveProject(updated, { recordUndo: true, prevSnapshot: project });
      broadcast({ type: 'project:updated', projectId: updated.id, project: updated, source: 'import-local' });
      return res.json({ ok: true, media: item, project: updated });
    }
    broadcast({ type: 'project:updated', projectId: project.id, project, source: 'import-local' });
    res.json({ ok: true, media: item, project });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Stream media (original or proxy) with full HTTP 206 byte-range support
app.get('/api/media/:projectId/:mediaId/stream', (req, res) => {
  const project = loadProject(req.params.projectId);
  if (!project) return res.status(404).end();
  const media = project.media.find((m) => m.id === req.params.mediaId);
  if (!media) return res.status(404).end();

  const useProxy = req.query.proxy === '1' && media.proxyPath && fs.existsSync(media.proxyPath);
  const filePath = useProxy ? media.proxyPath : media.path;
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Media file missing on disk' });

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap = {
    '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  };
  const contentType = mimeMap[ext] || 'application/octet-stream';

  const range = req.headers.range;
  if (range) {
    const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : Math.min(start + 4 * 1024 * 1024, fileSize - 1);
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=3600',
    });
    fs.createReadStream(filePath).pipe(res);
  }
});

// Serve cached thumbnails & waveforms from D drive
app.get('/api/cache/:bucket/:filename', (req, res) => {
  const cfg = loadConfig();
  const bucket = req.params.bucket === 'waveforms' ? 'waveforms' : 'thumbnails';
  const safeFile = path.basename(req.params.filename);
  const full = path.join(cfg.paths.cache, bucket, safeFile);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full);
});

// ---------------- Smart Tools: Auto-Silence Cut, Beat Detection, Whisper ASR, SRT ----------------

async function executeSilenceCut(project, clipId, { noiseDb = -32, minDuration = 0.45, paddingSec = 0.08, previewOnly = false } = {}) {
  const found = findClip(project, clipId);
  if (!found) throw new Error('未找到目标视频/音频片段');
  const media = project.media.find((m) => m.id === found.clip.mediaId);
  if (!media || !fs.existsSync(media.path)) throw new Error('媒体源文件不存在');

  const silences = await detectSilences(media.path, { noiseDb, minDuration });
  if (previewOnly) {
    return { silences, project, log: [`检测到 ${silences.length} 处静音气口`] };
  }
  const { project: updated, log } = applyActions(project, [
    { type: 'cut_intervals', clipId, intervals: silences, paddingSec },
  ]);
  saveProject(updated, { recordUndo: true, prevSnapshot: project });
  broadcast({ type: 'project:updated', projectId: updated.id, project: updated, source: 'silence-cut' });
  return { silences, project: updated, log };
}

app.post('/api/projects/:id/tools/silence-cut', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const result = await executeSilenceCut(project, req.body.clipId, req.body);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function executeBeatDetect(project, clipId, { sensitivity = 1.45, minIntervalSec = 0.35 } = {}) {
  const found = findClip(project, clipId);
  if (!found) throw new Error('未找到音频/视频片段');
  const media = project.media.find((m) => m.id === found.clip.mediaId);
  if (!media || !fs.existsSync(media.path)) throw new Error('媒体文件不存在');

  const beats = await detectBeats(media.path, { sensitivity, minIntervalSec });
  const speed = found.clip.speed || 1;
  const actions = [];
  for (const b of beats) {
    if (b.time >= found.clip.sourceStart && b.time <= found.clip.sourceStart + found.clip.duration * speed) {
      const timelineTime = found.clip.start + (b.time - found.clip.sourceStart) / speed;
      actions.push({ type: 'add_marker', time: timelineTime, label: 'Beat', color: '#E5A038' });
    }
  }
  const { project: updated, log } = applyActions(project, actions);
  saveProject(updated, { recordUndo: true, prevSnapshot: project });
  broadcast({ type: 'project:updated', projectId: updated.id, project: updated, source: 'beat-detect' });
  return { beatsCount: actions.length, project: updated, log };
}

app.post('/api/projects/:id/tools/beat-detect', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const result = await executeBeatDetect(project, req.body.clipId, req.body);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function executeWhisperCaptions(project, clipId, { model, language } = {}) {
  const cfg = loadConfig();
  const found = findClip(project, clipId);
  if (!found) throw new Error('请先选中一个包含人声的视频或音频片段');
  const media = project.media.find((m) => m.id === found.clip.mediaId);
  if (!media || !fs.existsSync(media.path)) throw new Error('媒体源文件不存在');

  const modelName = model || cfg.preferences.defaultWhisperModel || 'base';
  const lang = language ?? cfg.preferences.defaultWhisperLanguage ?? 'zh';

  broadcast({ type: 'asr:status', status: 'running', message: `正在使用本地 Whisper (${modelName}) 识别字幕（模型存放在 D 盘）...` });

  // Extract the exact clip audio slice to temp wav on D drive for accurate alignment!
  const tempWav = path.join(cfg.paths.cache, 'temp', `asr_${uid('w')}.wav`);
  const speed = found.clip.speed || 1;
  await runProcess(ENGINE_PATHS.ffmpeg, [
    '-y',
    '-ss', String(found.clip.sourceStart || 0),
    '-t', String((found.clip.duration * speed).toFixed(3)),
    '-i', media.path,
    '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le',
    tempWav,
  ]);

  try {
    const { stdout } = await runProcess(ENGINE_PATHS.python, [
      ENGINE_PATHS.whisperScript,
      '--input', tempWav,
      '--model', modelName,
      '--language', lang,
      '--model-dir', cfg.paths.models,
    ], {
      env: {
        HF_HOME: cfg.paths.models,
        HUGGINGFACE_HUB_CACHE: cfg.paths.models,
        PYTHONIOENCODING: 'utf-8',
      },
    });
    const result = JSON.parse(stdout.trim().split(/\r?\n/).pop());
    if (result.error) throw new Error(result.error);

    const actions = (result.segments || []).map((seg) => ({
      type: 'add_subtitle',
      content: seg.text,
      start: Number((found.clip.start + seg.start / speed).toFixed(3)),
      duration: Number(Math.max(0.3, (seg.end - seg.start) / speed).toFixed(3)),
    }));

    const { project: updated, log } = applyActions(project, actions);
    saveProject(updated, { recordUndo: true, prevSnapshot: project });
    broadcast({ type: 'project:updated', projectId: updated.id, project: updated, source: 'whisper-asr' });
    broadcast({ type: 'asr:status', status: 'done', count: actions.length });
    return { language: result.language, count: actions.length, segments: result.segments, project: updated, log };
  } finally {
    fs.rmSync(tempWav, { force: true });
  }
}

app.post('/api/projects/:id/tools/auto-captions', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const result = await executeWhisperCaptions(project, req.body.clipId, req.body);
    res.json({ ok: true, ...result });
  } catch (err) {
    broadcast({ type: 'asr:status', status: 'error', message: err.message });
    res.status(500).json({ error: err.message });
  }
});

// Import SRT text directly onto subtitle track
app.post('/api/projects/:id/tools/import-srt', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const srt = String(req.body?.srt || '');
  const blocks = srt.trim().split(/\r?\n\r?\n+/);
  const actions = [];
  const parseTs = (s) => {
    const m = s.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
  };
  for (const b of blocks) {
    const lines = b.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const tsLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsLineIdx === -1) continue;
    const [a, e] = lines[tsLineIdx].split('-->');
    const start = parseTs(a);
    const end = parseTs(e);
    const content = lines.slice(tsLineIdx + 1).join('\n');
    if (content && end > start) {
      actions.push({ type: 'add_subtitle', start, duration: end - start, content });
    }
  }
  const { project: updated, log } = applyActions(project, actions);
  saveProject(updated, { recordUndo: true, prevSnapshot: project });
  broadcast({ type: 'project:updated', projectId: updated.id, project: updated, source: 'import-srt' });
  res.json({ ok: true, importedCount: actions.length, project: updated, log });
});

app.get('/api/projects/:id/export-srt', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const srt = generateSrtContent(project);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(project.name || 'subtitles')}.srt"`);
  res.send(srt);
});

// ---------------- AI-Native Endpoints (Antigravity / GPT / MCP / Built-in Assistant) ----------------

app.get('/api/ai/schema', (req, res) => {
  const mcpServerPath = path.join(ROOT_DIR, 'app', 'server', 'mcp-server.mjs');
  res.json({
    ...getOpenAIToolsSchema(),
    mcpConfigExample: {
      mcpServers: {
        clipforge: {
          command: 'node',
          args: [mcpServerPath],
          env: {
            CLIPFORGE_URL: `http://127.0.0.1:${PORT}`,
          },
        },
      },
    },
  });
});

app.get('/api/projects/:id/ai-context', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  res.json(buildCompactContext(project));
});

// Execute raw declarative actions (called by UI, GPT, Antigravity MCP, or pasted JSON plan!)
app.post('/api/projects/:id/actions', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const actions = Array.isArray(req.body?.actions) ? req.body.actions : [];
  if (actions.length === 0) return res.status(400).json({ error: 'actions array is empty' });

  const { project: updated, log } = applyActions(project, actions);
  saveProject(updated, { recordUndo: true, prevSnapshot: project });
  broadcast({ type: 'project:updated', projectId: updated.id, project: updated, source: req.body?.source || 'ai-actions', log });
  res.json({ ok: true, log, project: updated });
});

// Natural language AI command (auto-routes to configured GPT/Gemini/DeepSeek/Ollama or built-in offline engine)
app.post('/api/projects/:id/ai/command', async (req, res) => {
  try {
    let project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const { prompt, selectedClipId, playhead = 0 } = req.body || {};
    if (!prompt || !String(prompt).trim()) return res.status(400).json({ error: '指令不能为空' });

    let plan = null;
    try {
      plan = await planWithExternalLLM(prompt, project, selectedClipId, playhead);
    } catch (llmErr) {
      // Fall back gracefully to local engine with warning note
      plan = parseLocalCommand(prompt, project, selectedClipId, playhead);
      plan.notes.unshift(`外部模型调用失败(${llmErr.message})，已自动降级为本地离线引擎解析`);
    }

    if (!plan) {
      plan = parseLocalCommand(prompt, project, selectedClipId, playhead);
    }

    let logs = [...(plan.notes || [])];
    if (plan.actions && plan.actions.length > 0) {
      const prev = project;
      const applied = applyActions(project, plan.actions);
      project = saveProject(applied.project, { recordUndo: true, prevSnapshot: prev });
      logs.push(...applied.log);
      broadcast({ type: 'project:updated', projectId: project.id, project, source: 'ai-command', log: applied.log });
    }

    const jobResults = [];
    for (const task of plan.asyncTasks || []) {
      const targetClipId = task.clipId || selectedClipId || project.tracks.find((t) => t.type === 'video')?.clips?.[0]?.id;
      if (task.task === 'remove_silences' && targetClipId) {
        const r = await executeSilenceCut(project, targetClipId);
        project = r.project;
        logs.push(...r.log);
      } else if (task.task === 'detect_beats' && targetClipId) {
        const r = await executeBeatDetect(project, targetClipId);
        project = r.project;
        logs.push(`节拍踩点完成：自动插入 ${r.beatsCount} 个节拍标记`);
      } else if (task.task === 'auto_captions' && targetClipId) {
        const r = await executeWhisperCaptions(project, targetClipId);
        project = r.project;
        logs.push(`Whisper 识别完成：自动生成 ${r.count} 条字幕 (${r.language})`);
      } else if (task.task === 'export_video') {
        const job = startExportJob(project, { format: task.format || 'mp4', resolution: task.resolution || '1080p' }, broadcast);
        jobResults.push(job);
        logs.push(`导出任务已启动：${job.outputPath}`);
      }
    }

    if (logs.length === 0) {
      logs.push('未匹配到可执行的剪辑动作。你可以尝试：“切换 9:16 竖屏”、“青橙电影调色”、“1.5倍速”、“一键去静音气口”、“开启BGM闪避”、“所有字幕改黄字黑边”，或在设置中接入 GPT / Gemini API。');
    }

    res.json({
      ok: true,
      source: plan.source,
      summary: plan.summary || logs.join('；'),
      logs,
      actionsExecuted: plan.actions || [],
      jobs: jobResults,
      project,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------- Production FFmpeg Export ----------------

app.post('/api/projects/:id/export', (req, res) => {
  const project = loadProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const job = startExportJob(project, req.body || {}, broadcast);
  res.json({ ok: true, job });
});

app.get('/api/exports', (req, res) => {
  res.json({ jobs: listExportJobs() });
});

app.get('/api/exports/:jobId', (req, res) => {
  const job = getExportJob(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({ job });
});

// ---------------- Built-in Assets Hub (Fancy Text, Stickers, SFX, Templates) & Online Royalty-Free Stock ----------------

app.get('/api/assets/library', (req, res) => {
  res.json(getBuiltInLibrary());
});

app.get('/api/assets/file/:bucket/:filename', (req, res) => {
  const dir = req.params.bucket === 'sfx' ? SFX_DIR : req.params.bucket === 'stickers' ? STICKERS_DIR : null;
  if (!dir) return res.status(404).end();
  const safeName = path.basename(req.params.filename);
  const full = path.join(dir, safeName);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full);
});

app.post('/api/projects/:id/assets/use', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const { category, assetId, playhead = 0 } = req.body || {};
    const lib = getBuiltInLibrary();
    const list = category === 'sfx' ? lib.sfx : category === 'stickers' ? lib.stickers : [];
    const asset = list.find((a) => a.id === assetId);
    if (!asset || !fs.existsSync(asset.filePath)) {
      return res.status(404).json({ error: '内置素材不存在' });
    }
    // Reuse media entry if already in project, otherwise zero-copy ingest from D:\...\assets\
    let media = project.media.find((m) => m.path === asset.filePath);
    if (!media) {
      media = await ingestMediaIntoProject(project, asset.filePath, asset.name);
    }
    const targetTrack = category === 'sfx'
      ? (project.tracks.find((t) => t.type === 'audio' && t.role === 'music') || project.tracks.find((t) => t.type === 'audio'))
      : (project.tracks.find((t) => t.id === 'track_v2') || project.tracks.find((t) => t.type === 'video'));

    const { project: updated, log } = applyActions(project, [{
      type: 'add_clip',
      mediaId: media.id,
      trackId: targetTrack?.id,
      name: asset.name,
      start: Number(playhead || 0),
      duration: category === 'sfx' ? asset.duration : 4,
    }]);
    saveProject(updated, { recordUndo: true, prevSnapshot: project });
    broadcast({ type: 'project:updated', projectId: updated.id, project: updated, source: 'asset-use' });
    res.json({ ok: true, media, project: updated, log });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/stock/search', async (req, res) => {
  try {
    const data = await searchStockMedia({
      query: req.query.q || 'nature',
      type: req.query.type || 'image',
      source: req.query.source || 'auto',
    });
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects/:id/stock/download', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    const { url, title, ext, addToTimeline = true, playhead = 0 } = req.body || {};
    if (!url) return res.status(400).json({ error: '缺少素材下载链接' });

    const localFile = await downloadStockToDDrive({ url, title, ext });
    const media = await ingestMediaIntoProject(project, localFile, title || path.basename(localFile));
    let finalProj = project;
    if (addToTimeline) {
      const { project: updated } = applyActions(project, [{ type: 'add_clip', mediaId: media.id, start: Number(playhead || 0) }]);
      finalProj = saveProject(updated, { recordUndo: true, prevSnapshot: project });
    }
    broadcast({ type: 'project:updated', projectId: finalProj.id, project: finalProj, source: 'stock-download' });
    res.json({ ok: true, media, localFile, project: finalProj });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------- Text-to-Speech (文字转朗读 · 硅基流动 CosyVoice2 + 声音克隆 + 本机离线保底) ----------------

app.get('/api/tts/voices', async (req, res) => {
  try {
    const data = await listAllVoices(loadConfig());
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/tts/preview', async (req, res) => {
  const cfg = loadConfig();
  const tempDir = path.join(cfg.paths.cache, 'temp');
  ensureDir(tempDir);
  const previewWav = path.join(tempDir, `tts_preview_${uid('pv')}.wav`);
  try {
    const text = String(req.body?.text || '你好，欢迎使用 ClipForge 文字转朗读。').slice(0, 120);
    await synthesizeSpeech({
      text,
      voice: req.body?.voice,
      speed: req.body?.speed ?? 1.0,
      gain: req.body?.gain ?? 0,
      cfg,
      outPath: previewWav,
    });
    const buf = fs.readFileSync(previewWav);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    fs.rmSync(previewWav, { force: true });
  }
});

app.post('/api/tts/voices/clone', upload.single('audio'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '请上传 8–25 秒清晰的参考人声音频文件' });
    const voice = await cloneSiliconFlowVoice({
      audioFilePath: req.file.path,
      customName: req.body?.customName,
      referenceText: req.body?.referenceText,
      cfg: loadConfig(),
    });
    res.json({ ok: true, voice });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (req.file?.path) fs.rmSync(req.file.path, { force: true });
  }
});

app.delete('/api/tts/voices', async (req, res) => {
  try {
    const uri = req.body?.uri || req.query?.uri;
    const out = await deleteSiliconFlowVoice({ uri, cfg: loadConfig() });
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects/:id/tts/speak', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });

    const cfg = loadConfig();
    const {
      text: rawText,
      clipId,
      voice,
      speed = 1.0,
      gain = 0,
      startTime,
      addSubtitle = false,
      syncSubtitleDuration = true,
    } = req.body || {};

    let targetText = String(rawText || '').trim();
    let targetStart = Math.max(0, Number(startTime ?? 0));
    let sourceSubtitleClip = null;

    if (clipId) {
      const found = findClip(project, clipId);
      if (!found) return res.status(404).json({ error: '未找到指定字幕片段' });
      sourceSubtitleClip = found.clip;
      if (!targetText) targetText = String(found.clip.text?.content || '').trim();
      if (startTime === undefined) targetStart = Math.max(0, Number(found.clip.start || 0));
    }

    if (!targetText) return res.status(400).json({ error: '请输入要朗读的文字内容' });

    const stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false }).replace(/:/g, '');
    const shortLabel = targetText.replace(/[\\/:*?"<>|\r\n]/g, '').slice(0, 12) || '朗读';
    const wavPath = path.join(cfg.paths.media, `tts_${stamp}_${uid('tts')}.wav`);
    const synth = await synthesizeSpeech({
      text: targetText,
      voice,
      speed,
      gain,
      cfg,
      outPath: wavPath,
    });

    const displayName = `朗读_${shortLabel}.wav`;
    const media = await ingestMediaIntoProject(project, wavPath, displayName);

    const dialogueTrack = project.tracks.find((t) => t.id === 'track_a1')
      || project.tracks.find((t) => t.type === 'audio' && t.role === 'dialogue')
      || project.tracks.find((t) => t.type === 'audio');

    const prevIds = new Set((dialogueTrack?.clips || []).map((c) => c.id));
    const actions = [{
      type: 'add_clip',
      mediaId: media.id,
      trackId: dialogueTrack?.id,
      clipType: 'audio',
      name: `朗读 · ${shortLabel}`,
      start: targetStart,
      duration: media.duration,
    }];

    if (addSubtitle && !sourceSubtitleClip) {
      actions.push({
        type: 'add_subtitle',
        text: targetText,
        start: targetStart,
        duration: media.duration,
      });
    }

    const { project: updated, log } = applyActions(project, actions);

    // Optionally align the source subtitle clip duration to match the generated speech cleanly
    if (sourceSubtitleClip && syncSubtitleDuration) {
      for (const tr of updated.tracks) {
        const sub = tr.clips.find((c) => c.id === sourceSubtitleClip.id);
        if (sub) {
          sub.duration = Number(Math.max(0.3, media.duration).toFixed(3));
          break;
        }
      }
    }

    const finalProject = saveProject(updated, { recordUndo: true, prevSnapshot: project });
    const newClip = finalProject.tracks.find((t) => t.id === dialogueTrack?.id)?.clips.find((c) => !prevIds.has(c.id));
    broadcast({ type: 'project:updated', projectId: finalProject.id, project: finalProject, source: 'tts' });

    res.json({
      ok: true,
      media,
      clipId: newClip?.id,
      providerUsed: synth.providerUsed,
      voiceUsed: synth.voiceUsed,
      log,
      project: finalProject,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects/:id/tts/batch-subtitles', async (req, res) => {
  try {
    const project = loadProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found' });

    const cfg = loadConfig();
    const { voice, speed = 1.0, gain = 0, syncSubtitleDuration = true } = req.body || {};

    const textClips = project.tracks
      .filter((t) => t.type === 'text' && !t.hidden)
      .flatMap((t) => t.clips)
      .filter((c) => c.text?.content?.trim())
      .sort((a, b) => a.start - b.start);

    if (textClips.length === 0) {
      return res.status(400).json({ error: '时间线上还没有字幕片段，请先添加或识别字幕' });
    }

    const dialogueTrack = project.tracks.find((t) => t.id === 'track_a1')
      || project.tracks.find((t) => t.type === 'audio' && t.role === 'dialogue')
      || project.tracks.find((t) => t.type === 'audio');

    const prevSnapshot = structuredClone(project);
    let working = project;
    let cursor = 0;
    let count = 0;
    let providerUsed = 'siliconflow';

    for (const sub of textClips) {
      const content = sub.text.content.trim();
      const stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false }).replace(/:/g, '');
      const shortLabel = content.replace(/[\\/:*?"<>|\r\n]/g, '').slice(0, 12) || `字幕${count + 1}`;
      const wavPath = path.join(cfg.paths.media, `tts_batch_${stamp}_${uid('tts')}.wav`);
      const synth = await synthesizeSpeech({ text: content, voice, speed, gain, cfg, outPath: wavPath });
      providerUsed = synth.providerUsed;

      const media = await ingestMediaIntoProject(working, wavPath, `朗读_${shortLabel}.wav`);
      const placeAt = Number(Math.max(sub.start, cursor).toFixed(3));
      const { project: nextProj } = applyActions(working, [{
        type: 'add_clip',
        mediaId: media.id,
        trackId: dialogueTrack?.id,
        clipType: 'audio',
        name: `朗读 · ${shortLabel}`,
        start: placeAt,
        duration: media.duration,
      }]);
      working = nextProj;

      if (syncSubtitleDuration) {
        for (const tr of working.tracks) {
          const targetSub = tr.clips.find((c) => c.id === sub.id);
          if (targetSub) {
            targetSub.start = placeAt;
            targetSub.duration = Number(Math.max(0.3, media.duration).toFixed(3));
            break;
          }
        }
      }
      cursor = placeAt + media.duration + 0.08;
      count += 1;
    }

    const finalProject = saveProject(working, { recordUndo: true, prevSnapshot });
    broadcast({ type: 'project:updated', projectId: finalProject.id, project: finalProject, source: 'tts-batch' });

    res.json({
      ok: true,
      count,
      providerUsed,
      project: finalProject,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve built React frontend in production mode (immutable caching for hashed assets)
const clientDist = process.env.CLIPFORGE_CLIENT_DIST || path.join(ROOT_DIR, 'app', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  const assetsDir = path.join(clientDist, 'assets');
  if (fs.existsSync(assetsDir)) {
    app.use('/assets', express.static(assetsDir, { maxAge: '1y', immutable: true }));
  }
  app.use(express.static(clientDist, { maxAge: 0 }));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

export function startClipForgeServer(listenPort = PORT) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, '127.0.0.1', () => {
      server.removeListener('error', reject);
      console.log(`[ClipForge Engine] Listening on http://127.0.0.1:${listenPort}`);
      console.log(`[ClipForge Storage] All data locked to ${loadConfig().storageRoot}`);
      warmBackgroundProbes();
      resolve({ server, port: listenPort });
    });
  });
}

if (process.env.CLIPFORGE_EMBEDDED !== '1') {
  startClipForgeServer(PORT);
}

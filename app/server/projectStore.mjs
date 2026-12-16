import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, loadConfig } from './paths.mjs';

export const ASPECT_PRESETS = {
  '16:9': { width: 1920, height: 1080, label: '16:9 横屏 (1080p)' },
  '9:16': { width: 1080, height: 1920, label: '9:16 抖音/Reels 竖屏' },
  '3:4': { width: 1080, height: 1440, label: '3:4 小红书' },
  '1:1': { width: 1080, height: 1080, label: '1:1 方形' },
  '21:9': { width: 2560, height: 1080, label: '21:9 电影宽银幕' },
};

export const COLOR_PRESETS = {
  none: { label: '原片', exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, vignette: 0, sharpness: 0 },
  tealOrange: { label: '青橙电影', exposure: 0.04, contrast: 18, saturation: 14, temperature: 12, tint: -8, highlights: 8, shadows: -10, vignette: 24, sharpness: 12 },
  kodakWarm: { label: '柯达暖胶片', exposure: 0.06, contrast: 12, saturation: 10, temperature: 18, tint: 6, highlights: 10, shadows: -6, vignette: 18, sharpness: 6 },
  nordicCool: { label: '北欧冷调', exposure: 0.02, contrast: 14, saturation: -12, temperature: -20, tint: -4, highlights: 6, shadows: -8, vignette: 15, sharpness: 10 },
  noir: { label: '黑白胶片', exposure: 0.03, contrast: 28, saturation: -100, temperature: 0, tint: 0, highlights: 12, shadows: -14, vignette: 32, sharpness: 18 },
  vividVlog: { label: '通透口播', exposure: 0.08, contrast: 10, saturation: 18, temperature: 5, tint: 2, highlights: 4, shadows: 8, vignette: 0, sharpness: 14 },
  cyberNight: { label: '霓虹夜景', exposure: -0.02, contrast: 22, saturation: 24, temperature: -16, tint: 16, highlights: 14, shadows: -12, vignette: 28, sharpness: 15 },
};

export function uid(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

export function createDefaultClipBase(overrides = {}) {
  return {
    id: uid('clip'),
    mediaId: null,
    name: 'Clip',
    type: 'video', // 'video' | 'image' | 'audio' | 'text' | 'adjustment'
    start: 0,
    duration: 5,
    sourceStart: 0,
    sourceDuration: 5,
    speed: 1,
    reversed: false,
    transform: {
      x: 0,
      y: 0,
      scale: 100,
      rotation: 0,
      opacity: 100,
      flipH: false,
      flipV: false,
      cropTop: 0,
      cropBottom: 0,
      cropLeft: 0,
      cropRight: 0,
      borderRadius: 0,
    },
    color: {
      preset: 'none',
      exposure: 0,     // -1 .. 1
      contrast: 0,     // -50 .. 50
      saturation: 0,   // -100 .. 100
      temperature: 0,  // -50 .. 50
      tint: 0,         // -50 .. 50
      highlights: 0,   // -50 .. 50
      shadows: 0,      // -50 .. 50
      vignette: 0,     // 0 .. 100
      sharpness: 0,    // 0 .. 100
      skinSmooth: 0,   // 0 .. 100 (natural portrait beauty)
      skinBright: 0,   // 0 .. 100 (warm skin luminance lift)
    },
    chromaKey: {
      enabled: false,
      color: '#00ff00',
      similarity: 28,  // 1..100
      smoothness: 12,  // 0..100
    },
    audio: {
      volume: 100,     // 0..200
      muted: false,
      fadeIn: 0,
      fadeOut: 0,
      denoise: false,
      voiceEnhance: false,
      pan: 0,          // -100..100
    },
    transitionIn: {
      type: 'none', // 'none' | 'dissolve' | 'fadeblack' | 'fadewhite' | 'slideleft' | 'slideright' | 'zoom'
      duration: 0.5,
    },
    text: {
      content: '',
      fontFamily: 'Microsoft YaHei',
      fontSize: 48,
      fontWeight: 700,
      color: '#FFFFFF',
      strokeColor: '#000000',
      strokeWidth: 3,
      bgColor: '#000000',
      bgOpacity: 45,
      shadow: true,
      align: 'center',
      yPercent: 84,
      animation: 'fade', // 'none' | 'fade' | 'pop' | 'slideup' | 'typewriter'
    },
    keyframes: {
      // propertyName: [{ time: relativeSec, value: number, easing: 'linear'|'easeInOut'|'easeOut' }]
    },
    ...overrides,
  };
}

export function createEmptyProject(name = '未命名工程') {
  const now = new Date().toISOString();
  return {
    schemaVersion: 'clipforge.project.v1',
    id: uid('proj'),
    name,
    createdAt: now,
    updatedAt: now,
    settings: {
      width: 1920,
      height: 1080,
      aspectRatio: '16:9',
      fps: 30,
      backgroundColor: '#000000',
      autoDucking: {
        enabled: false,
        duckAmountDb: -12,
        thresholdDb: -24,
        attackMs: 80,
        releaseMs: 350,
      },
    },
    media: [],
    tracks: [
      { id: 'track_t1', name: '字幕 T1', type: 'text', role: 'subtitle', muted: false, hidden: false, locked: false, clips: [] },
      { id: 'track_v2', name: '画中画 V2', type: 'video', role: 'overlay', muted: false, hidden: false, locked: false, clips: [] },
      { id: 'track_v1', name: '主视频 V1', type: 'video', role: 'dialogue', muted: false, hidden: false, locked: false, clips: [] },
      { id: 'track_a1', name: '人声 A1', type: 'audio', role: 'dialogue', muted: false, hidden: false, locked: false, clips: [] },
      { id: 'track_a2', name: '配乐 A2', type: 'audio', role: 'music', muted: false, hidden: false, locked: false, clips: [] },
    ],
    markers: [],
  };
}

// In-memory undo/redo stack per project id
const historyStacks = new Map();

function pushHistory(projectId, snapshot) {
  let stack = historyStacks.get(projectId);
  if (!stack) {
    stack = { past: [], future: [] };
    historyStacks.set(projectId, stack);
  }
  stack.past.push(JSON.stringify(snapshot));
  if (stack.past.length > 50) stack.past.shift();
  stack.future = [];
}

export function getProjectPath(projectId, cfg = loadConfig()) {
  ensureDir(cfg.paths.projects);
  return path.join(cfg.paths.projects, `${projectId}.json`);
}

export function listProjects(cfg = loadConfig()) {
  ensureDir(cfg.paths.projects);
  const files = fs.readdirSync(cfg.paths.projects).filter((f) => f.endsWith('.json') && !f.includes('.snap.'));
  const items = [];
  for (const file of files) {
    try {
      const full = path.join(cfg.paths.projects, file);
      const data = JSON.parse(fs.readFileSync(full, 'utf-8'));
      items.push({
        id: data.id,
        name: data.name,
        updatedAt: data.updatedAt,
        aspectRatio: data.settings?.aspectRatio || '16:9',
        clipCount: (data.tracks || []).reduce((acc, t) => acc + (t.clips?.length || 0), 0),
        mediaCount: (data.media || []).length,
      });
    } catch {
      // skip invalid file
    }
  }
  items.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  return items;
}

export function loadProject(projectId, cfg = loadConfig()) {
  const file = getProjectPath(projectId, cfg);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

export function saveProject(project, { recordUndo = false, prevSnapshot = null } = {}, cfg = loadConfig()) {
  if (recordUndo && prevSnapshot) {
    pushHistory(project.id, prevSnapshot);
  }
  project.updatedAt = new Date().toISOString();
  const file = getProjectPath(project.id, cfg);
  fs.writeFileSync(file, JSON.stringify(project, null, 2), 'utf-8');
  return project;
}

export function createSnapshot(project, label = 'auto', cfg = loadConfig()) {
  const snapDir = path.join(cfg.paths.projects, 'snapshots', project.id);
  ensureDir(snapDir);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapFile = path.join(snapDir, `${stamp}_${label}.snap.json`);
  fs.writeFileSync(snapFile, JSON.stringify(project, null, 2), 'utf-8');
  return snapFile;
}

export function undoProject(projectId, cfg = loadConfig()) {
  const stack = historyStacks.get(projectId);
  if (!stack || stack.past.length === 0) return null;
  const current = loadProject(projectId, cfg);
  if (current) stack.future.push(JSON.stringify(current));
  const prev = JSON.parse(stack.past.pop());
  saveProject(prev, { recordUndo: false }, cfg);
  return prev;
}

export function redoProject(projectId, cfg = loadConfig()) {
  const stack = historyStacks.get(projectId);
  if (!stack || stack.future.length === 0) return null;
  const current = loadProject(projectId, cfg);
  if (current) stack.past.push(JSON.stringify(current));
  const next = JSON.parse(stack.future.pop());
  saveProject(next, { recordUndo: false }, cfg);
  return next;
}

export function findClip(project, clipId) {
  for (const track of project.tracks) {
    const idx = track.clips.findIndex((c) => c.id === clipId);
    if (idx !== -1) {
      return { track, clip: track.clips[idx], index: idx };
    }
  }
  return null;
}

export function computeProjectDuration(project) {
  let maxEnd = 0;
  for (const t of project.tracks || []) {
    for (const c of t.clips || []) {
      maxEnd = Math.max(maxEnd, (c.start || 0) + (c.duration || 0));
    }
  }
  return Number(maxEnd.toFixed(3));
}

/**
 * Unified Declarative Action Engine
 * Every UI operation, local AI command, GPT tool call, and MCP tool executes through these atomic actions.
 */
export function applyActions(project, actions = []) {
  const next = structuredClone(project);
  const log = [];

  for (const action of actions) {
    const type = action?.type;
    if (!type) continue;

    switch (type) {
      case 'set_aspect_ratio': {
        const preset = ASPECT_PRESETS[action.aspectRatio];
        if (preset) {
          next.settings.aspectRatio = action.aspectRatio;
          next.settings.width = preset.width;
          next.settings.height = preset.height;
          log.push(`画幅已切换为 ${preset.label}`);
        }
        break;
      }

      case 'set_fps': {
        const allowed = [24, 25, 30, 50, 60, 120];
        const fps = Number(action.fps);
        if (allowed.includes(fps)) {
          next.settings.fps = fps;
          log.push(`项目帧率已切换为 ${fps} fps`);
        }
        break;
      }

      case 'add_track': {
        const tType = action.trackType || 'video';
        const prefix = tType === 'video' ? 'V' : tType === 'audio' ? 'A' : tType === 'text' ? 'T' : 'FX';
        const count = next.tracks.filter((t) => t.type === tType).length + 1;
        const newTrack = {
          id: uid('track'),
          name: action.name || `${prefix}${count}`,
          type: tType,
          role: action.role || (tType === 'audio' ? 'music' : tType === 'text' ? 'subtitle' : 'overlay'),
          muted: false,
          hidden: false,
          locked: false,
          clips: [],
        };
        if (tType === 'audio') next.tracks.push(newTrack);
        else next.tracks.unshift(newTrack);
        log.push(`新增轨道 ${newTrack.name}`);
        break;
      }

      case 'add_clip': {
        const media = action.mediaId ? next.media.find((m) => m.id === action.mediaId) : null;
        let targetTrack = action.trackId ? next.tracks.find((t) => t.id === action.trackId) : null;
        const clipType = action.clipType || media?.type || 'video';
        if (!targetTrack) {
          if (clipType === 'audio') {
            targetTrack = next.tracks.find((t) => t.type === 'audio' && t.role === 'music') || next.tracks.find((t) => t.type === 'audio');
          } else if (clipType === 'text') {
            targetTrack = next.tracks.find((t) => t.type === 'text');
          } else {
            targetTrack = next.tracks.find((t) => t.id === 'track_v1') || next.tracks.find((t) => t.type === 'video');
          }
        }
        if (!targetTrack) break;

        let start = typeof action.start === 'number' ? action.start : null;
        if (start === null) {
          start = targetTrack.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
        }
        const dur = typeof action.duration === 'number'
          ? action.duration
          : (media ? media.duration : (clipType === 'text' ? 3 : 5));
        const clip = createDefaultClipBase({
          mediaId: media?.id || null,
          name: action.name || media?.name || (clipType === 'text' ? (action.text?.slice(0, 12) || '字幕') : '素材'),
          type: clipType,
          start: Number(Math.max(0, start).toFixed(3)),
          duration: Number(Math.max(0.1, dur).toFixed(3)),
          sourceStart: Number(action.sourceStart || 0),
          sourceDuration: media ? media.duration : dur,
          text: action.text ? { ...createDefaultClipBase().text, content: action.text, ...(action.textStyle || {}) } : createDefaultClipBase().text,
        });
        targetTrack.clips.push(clip);
        targetTrack.clips.sort((a, b) => a.start - b.start);
        log.push(`在 ${targetTrack.name} 添加片段「${clip.name}」(${clip.start.toFixed(1)}s)`);
        break;
      }

      case 'split_clip': {
        const found = findClip(next, action.clipId);
        if (!found) break;
        const { track, clip, index } = found;
        const t = Number(action.time);
        if (t <= clip.start + 0.08 || t >= clip.start + clip.duration - 0.08) break;
        const leftDur = Number((t - clip.start).toFixed(3));
        const rightDur = Number((clip.duration - leftDur).toFixed(3));
        const speed = clip.speed || 1;
        const rightClip = structuredClone(clip);
        rightClip.id = uid('clip');
        rightClip.start = Number(t.toFixed(3));
        rightClip.duration = rightDur;
        rightClip.sourceStart = Number((clip.sourceStart + leftDur * speed).toFixed(3));
        rightClip.transitionIn = { type: 'none', duration: 0.5 };
        clip.duration = leftDur;
        track.clips.splice(index + 1, 0, rightClip);
        log.push(`在 ${t.toFixed(2)}s 处分割片段「${clip.name}」`);
        break;
      }

      case 'delete_clip':
      case 'ripple_delete': {
        const found = findClip(next, action.clipId);
        if (!found) break;
        const { track, clip, index } = found;
        const gap = clip.duration;
        const cutPos = clip.start;
        track.clips.splice(index, 1);
        if (type === 'ripple_delete' || action.ripple) {
          for (const c of track.clips) {
            if (c.start >= cutPos - 0.001) {
              c.start = Number(Math.max(0, c.start - gap).toFixed(3));
            }
          }
          // Also optionally ripple linked subtitles if requested
          if (action.rippleSubtitles) {
            for (const subTrack of next.tracks.filter((tr) => tr.type === 'text')) {
              subTrack.clips = subTrack.clips.filter((sc) => !(sc.start >= cutPos - 0.05 && sc.start + sc.duration <= cutPos + gap + 0.05));
              for (const sc of subTrack.clips) {
                if (sc.start >= cutPos) sc.start = Number(Math.max(0, sc.start - gap).toFixed(3));
              }
            }
          }
        }
        log.push(`${type === 'ripple_delete' ? '波纹删除' : '删除'}片段「${clip.name}」`);
        break;
      }

      case 'move_clip': {
        const found = findClip(next, action.clipId);
        if (!found) break;
        const { track, clip, index } = found;
        if (action.targetTrackId && action.targetTrackId !== track.id) {
          const dest = next.tracks.find((t) => t.id === action.targetTrackId);
          if (dest) {
            track.clips.splice(index, 1);
            clip.start = Number(Math.max(0, action.start ?? clip.start).toFixed(3));
            dest.clips.push(clip);
            dest.clips.sort((a, b) => a.start - b.start);
          }
        } else {
          clip.start = Number(Math.max(0, action.start ?? clip.start).toFixed(3));
          track.clips.sort((a, b) => a.start - b.start);
        }
        log.push(`移动片段「${clip.name}」至 ${clip.start.toFixed(2)}s`);
        break;
      }

      case 'trim_clip': {
        const found = findClip(next, action.clipId);
        if (!found) break;
        const { clip } = found;
        if (typeof action.start === 'number') clip.start = Number(Math.max(0, action.start).toFixed(3));
        if (typeof action.duration === 'number') clip.duration = Number(Math.max(0.1, action.duration).toFixed(3));
        if (typeof action.sourceStart === 'number') clip.sourceStart = Number(Math.max(0, action.sourceStart).toFixed(3));
        log.push(`修剪片段「${clip.name}」时长为 ${clip.duration.toFixed(2)}s`);
        break;
      }

      case 'set_speed': {
        const targets = resolveTargetClips(next, action.clipId, ['video', 'audio']);
        const newSpeed = Math.max(0.25, Math.min(8, Number(action.speed || 1)));
        for (const clip of targets) {
          const oldSpeed = clip.speed || 1;
          clip.speed = newSpeed;
          clip.duration = Number(Math.max(0.1, (clip.duration * oldSpeed) / newSpeed).toFixed(3));
        }
        log.push(`已将 ${targets.length} 个片段变速为 ${newSpeed}x`);
        break;
      }

      case 'set_color': {
        const targets = resolveTargetClips(next, action.clipId, ['video', 'image', 'adjustment']);
        const presetData = action.preset && COLOR_PRESETS[action.preset] ? COLOR_PRESETS[action.preset] : null;
        for (const clip of targets) {
          if (presetData) {
            clip.color = { ...clip.color, ...presetData, preset: action.preset };
          }
          if (action.values && typeof action.values === 'object') {
            clip.color = { ...clip.color, ...action.values };
          }
        }
        log.push(`已为 ${targets.length} 个画面片段应用调色${presetData ? `「${presetData.label}」` : ''}`);
        break;
      }

      case 'set_transform': {
        const targets = resolveTargetClips(next, action.clipId, ['video', 'image', 'text']);
        for (const clip of targets) {
          clip.transform = { ...clip.transform, ...(action.transform || {}) };
        }
        log.push(`已更新 ${targets.length} 个片段的变换参数`);
        break;
      }

      case 'set_chroma_key': {
        const targets = resolveTargetClips(next, action.clipId, ['video', 'image']);
        for (const clip of targets) {
          clip.chromaKey = { ...clip.chromaKey, ...(action.chromaKey || {}) };
        }
        log.push(`已更新绿幕抠像设置`);
        break;
      }

      case 'set_audio': {
        const targets = resolveTargetClips(next, action.clipId, ['video', 'audio']);
        for (const clip of targets) {
          clip.audio = { ...clip.audio, ...(action.audio || {}) };
        }
        log.push(`已更新 ${targets.length} 个片段的音频参数`);
        break;
      }

      case 'add_transition': {
        const transitionType = action.transitionType || 'dissolve';
        const duration = Math.max(0.15, Math.min(2.5, Number(action.duration || 0.5)));
        if (action.clipId) {
          const found = findClip(next, action.clipId);
          if (found) {
            found.clip.transitionIn = { type: transitionType, duration };
            log.push(`为片段「${found.clip.name}」添加 ${transitionType} 转场 (${duration}s)`);
          }
        } else {
          // Apply between all adjacent clips on all video tracks that have >= 2 clips
          let count = 0;
          for (const vt of next.tracks.filter((t) => t.type === 'video' && t.clips.length >= 2)) {
            vt.clips.sort((a, b) => a.start - b.start);
            for (let i = 1; i < vt.clips.length; i++) {
              vt.clips[i].transitionIn = { type: transitionType, duration };
              count++;
            }
          }
          log.push(`为时间轴 ${count} 处接缝批量添加 ${transitionType} 转场`);
        }
        break;
      }

      case 'add_keyframe': {
        const found = findClip(next, action.clipId);
        if (!found) break;
        const { clip } = found;
        const prop = action.property || 'scale';
        const time = Number(Math.max(0, Math.min(clip.duration, Number(action.time || 0))).toFixed(3));
        const value = Number(action.value);
        const easing = action.easing || 'easeInOut';
        if (!clip.keyframes) clip.keyframes = {};
        if (!Array.isArray(clip.keyframes[prop])) clip.keyframes[prop] = [];
        const existingIdx = clip.keyframes[prop].findIndex((k) => Math.abs(k.time - time) < 0.04);
        if (existingIdx >= 0) {
          clip.keyframes[prop][existingIdx] = { time, value, easing };
        } else {
          clip.keyframes[prop].push({ time, value, easing });
          clip.keyframes[prop].sort((a, b) => a.time - b.time);
        }
        log.push(`在「${clip.name}」${time}s 处添加 ${prop}=${value} 关键帧`);
        break;
      }

      case 'add_subtitle': {
        let subTrack = next.tracks.find((t) => t.type === 'text');
        if (!subTrack) {
          subTrack = { id: 'track_t1', name: '字幕 T1', type: 'text', role: 'subtitle', muted: false, hidden: false, locked: false, clips: [] };
          next.tracks.unshift(subTrack);
        }
        const clip = createDefaultClipBase({
          type: 'text',
          name: (action.content || '字幕').slice(0, 14),
          start: Number(Math.max(0, action.start ?? 0).toFixed(3)),
          duration: Number(Math.max(0.2, action.duration ?? 2.5).toFixed(3)),
          text: {
            ...createDefaultClipBase().text,
            content: action.content || '双击编辑字幕',
            ...(action.style || {}),
          },
        });
        subTrack.clips.push(clip);
        subTrack.clips.sort((a, b) => a.start - b.start);
        log.push(`添加字幕「${clip.text.content}」`);
        break;
      }

      case 'style_all_subtitles': {
        let count = 0;
        for (const t of next.tracks.filter((tr) => tr.type === 'text')) {
          for (const c of t.clips) {
            c.text = { ...c.text, ...(action.style || {}) };
            count++;
          }
        }
        log.push(`已统一修改 ${count} 条字幕样式`);
        break;
      }

      case 'enable_ducking': {
        next.settings.autoDucking = {
          ...next.settings.autoDucking,
          enabled: action.enabled !== undefined ? Boolean(action.enabled) : true,
          ...(action.duckAmountDb !== undefined ? { duckAmountDb: Number(action.duckAmountDb) } : {}),
        };
        log.push(`${next.settings.autoDucking.enabled ? '已开启' : '已关闭'} BGM 智能人声闪避`);
        break;
      }

      case 'add_marker': {
        next.markers.push({
          id: uid('mk'),
          time: Number(Math.max(0, action.time || 0).toFixed(3)),
          label: action.label || '标记点',
          color: action.color || '#E5A038',
        });
        next.markers.sort((a, b) => a.time - b.time);
        log.push(`在 ${(action.time || 0).toFixed(2)}s 添加标记点`);
        break;
      }

      case 'cut_intervals': {
        // Remove specified intervals (e.g. from silence detection) from a clip and ripple close gaps!
        const found = findClip(next, action.clipId);
        if (!found || !Array.isArray(action.intervals) || action.intervals.length === 0) break;
        const { track, clip, index } = found;
        const pad = Number(action.paddingSec ?? 0.08);
        const speed = clip.speed || 1;
        const clipSourceEnd = clip.sourceStart + clip.duration * speed;

        // Convert silence intervals (in source file seconds) to kept ranges
        const silences = action.intervals
          .map((iv) => ({ start: Math.max(clip.sourceStart, iv.start + pad), end: Math.min(clipSourceEnd, iv.end - pad) }))
          .filter((iv) => iv.end - iv.start > 0.08)
          .sort((a, b) => a.start - b.start);

        if (silences.length === 0) break;

        const kept = [];
        let cursor = clip.sourceStart;
        for (const s of silences) {
          if (s.start > cursor + 0.06) {
            kept.push({ sourceStart: cursor, sourceEnd: s.start });
          }
          cursor = Math.max(cursor, s.end);
        }
        if (cursor < clipSourceEnd - 0.06) {
          kept.push({ sourceStart: cursor, sourceEnd: clipSourceEnd });
        }

        if (kept.length === 0) break;

        let timelineCursor = clip.start;
        const newClips = kept.map((seg, i) => {
          const c = structuredClone(clip);
          c.id = i === 0 ? clip.id : uid('clip');
          c.sourceStart = Number(seg.sourceStart.toFixed(3));
          c.duration = Number(((seg.sourceEnd - seg.sourceStart) / speed).toFixed(3));
          c.start = Number(timelineCursor.toFixed(3));
          timelineCursor += c.duration;
          return c;
        });

        const savedTime = Number((clip.duration - (timelineCursor - clip.start)).toFixed(2));
        track.clips.splice(index, 1, ...newClips);
        // Shift subsequent clips left by savedTime
        for (let i = index + newClips.length; i < track.clips.length; i++) {
          track.clips[i].start = Number(Math.max(0, track.clips[i].start - savedTime).toFixed(3));
        }
        log.push(`智能去气口完成：切除 ${silences.length} 处静音，共省去 ${savedTime}s，保留 ${newClips.length} 段精华`);
        break;
      }

      case 'freeze_frame': {
        const found = findClip(next, action.clipId);
        if (!found) break;
        const { track, clip, index } = found;
        const freezeDur = Math.max(0.5, Number(action.duration || 2));
        const freezeClip = structuredClone(clip);
        freezeClip.id = uid('clip');
        freezeClip.name = `${clip.name} (定格)`;
        freezeClip.start = Number((clip.start + clip.duration).toFixed(3));
        freezeClip.duration = freezeDur;
        freezeClip.speed = 0.001;
        freezeClip.audio.muted = true;
        // Shift subsequent clips right
        for (let i = index + 1; i < track.clips.length; i++) {
          track.clips[i].start = Number((track.clips[i].start + freezeDur).toFixed(3));
        }
        track.clips.splice(index + 1, 0, freezeClip);
        log.push(`在「${clip.name}」后插入 ${freezeDur}s 定格帧`);
        break;
      }

      default:
        break;
    }
  }

  return { project: next, log };
}

function resolveTargetClips(project, clipId, allowedTypes) {
  if (clipId && clipId !== 'all') {
    const found = findClip(project, clipId);
    return found ? [found.clip] : [];
  }
  const out = [];
  for (const t of project.tracks) {
    for (const c of t.clips) {
      if (allowedTypes.includes(c.type)) out.push(c);
    }
  }
  return out;
}

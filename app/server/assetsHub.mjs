import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ensureDir, loadConfig, ROOT_DIR } from './paths.mjs';
import { uid } from './projectStore.mjs';

export const ASSETS_ROOT = path.join(ROOT_DIR, 'data', 'assets');
export const SFX_DIR = path.join(ASSETS_ROOT, 'sfx');
export const STICKERS_DIR = path.join(ASSETS_ROOT, 'stickers');

/* =========================================================================
 * 1. Curated Fancy Text Styles (网红花字 & 标题预设)
 * ========================================================================= */
export const FANCY_TEXT_PRESETS = [
  { id: 'variety_yellow', name: '综艺黄字黑边', sample: '高能重点', style: { fontFamily: 'Microsoft YaHei', fontSize: 56, fontWeight: 800, color: '#FFE03B', strokeColor: '#111111', strokeWidth: 5, bgColor: '#000000', bgOpacity: 0, shadow: true, yPercent: 82, animation: 'pop' } },
  { id: 'xhs_cream', name: '小红书奶油框', sample: '今日分享', style: { fontFamily: 'Microsoft YaHei', fontSize: 44, fontWeight: 700, color: '#3A2E28', strokeColor: '#FFF7EA', strokeWidth: 0, bgColor: '#FFF3DF', bgOpacity: 92, shadow: false, yPercent: 84, animation: 'fade' } },
  { id: 'douyin_cyan', name: '抖音青光高反差', sample: '干货满满', style: { fontFamily: 'Microsoft YaHei', fontSize: 54, fontWeight: 800, color: '#46E3D2', strokeColor: '#0A1719', strokeWidth: 5, bgColor: '#0D1418', bgOpacity: 55, shadow: true, yPercent: 80, animation: 'pop' } },
  { id: 'viral_red_box', name: '爆款红底白字', sample: '必看技巧', style: { fontFamily: 'SimHei', fontSize: 50, fontWeight: 800, color: '#FFFFFF', strokeColor: '#991B1B', strokeWidth: 2, bgColor: '#DC2626', bgOpacity: 92, shadow: true, yPercent: 78, animation: 'pop' } },
  { id: 'cinema_sub', name: '电影叙事底字', sample: '光影之间 皆是故事', style: { fontFamily: 'Microsoft YaHei', fontSize: 38, fontWeight: 500, color: '#F5F5F4', strokeColor: '#000000', strokeWidth: 2, bgColor: '#000000', bgOpacity: 0, shadow: true, yPercent: 89, animation: 'fade' } },
  { id: 'black_gold', name: '黑金高级标题', sample: 'STUDIO EDITION', style: { fontFamily: 'Microsoft YaHei', fontSize: 52, fontWeight: 700, color: '#F5C96B', strokeColor: '#1F170A', strokeWidth: 3, bgColor: '#12100C', bgOpacity: 82, shadow: true, yPercent: 76, animation: 'slideup' } },
  { id: 'news_lower', name: '播报蓝底条', sample: '深度解析 · 实测报告', style: { fontFamily: 'Microsoft YaHei', fontSize: 40, fontWeight: 700, color: '#FFFFFF', strokeColor: '#0F172A', strokeWidth: 0, bgColor: '#1D4ED8', bgOpacity: 90, shadow: false, yPercent: 86, animation: 'slideup' } },
  { id: 'warm_orange', name: '活力暖橙字', sample: '超好用推荐', style: { fontFamily: 'Microsoft YaHei', fontSize: 54, fontWeight: 800, color: '#FF8A3D', strokeColor: '#FFFFFF', strokeWidth: 4, bgColor: '#000000', bgOpacity: 0, shadow: true, yPercent: 80, animation: 'pop' } },
  { id: 'mint_fresh', name: '清透薄荷白框', sample: '日常 Vlog', style: { fontFamily: 'Microsoft YaHei', fontSize: 44, fontWeight: 700, color: '#0F3D38', strokeColor: '#FFFFFF', strokeWidth: 0, bgColor: '#B5F5EC', bgOpacity: 90, shadow: false, yPercent: 84, animation: 'fade' } },
  { id: 'retro_type', name: '复古打字机', sample: 'REC // 2026', style: { fontFamily: 'Consolas', fontSize: 42, fontWeight: 700, color: '#E2E8F0', strokeColor: '#000000', strokeWidth: 2, bgColor: '#0F1115', bgOpacity: 72, shadow: false, yPercent: 85, animation: 'typewriter' } },
  { id: 'kaiti_poem', name: '国风楷体字幕', sample: '山高水长 步履不停', style: { fontFamily: 'KaiTi', fontSize: 48, fontWeight: 700, color: '#FDF6E3', strokeColor: '#2B2118', strokeWidth: 3, bgColor: '#000000', bgOpacity: 0, shadow: true, yPercent: 86, animation: 'fade' } },
  { id: 'neon_pink', name: '霓虹洋红高亮', sample: '一键出片', style: { fontFamily: 'Microsoft YaHei', fontSize: 54, fontWeight: 800, color: '#FF5CA8', strokeColor: '#1B0718', strokeWidth: 4, bgColor: '#180B1A', bgOpacity: 40, shadow: true, yPercent: 80, animation: 'pop' } },
  { id: 'alert_warn', name: '避坑警示黄黑', sample: '千万别踩坑', style: { fontFamily: 'SimHei', fontSize: 52, fontWeight: 800, color: '#111111', strokeColor: '#FACC15', strokeWidth: 0, bgColor: '#FACC15', bgOpacity: 96, shadow: true, yPercent: 78, animation: 'pop' } },
  { id: 'minimal_clean', name: '极简无框白字', sample: '纯净极简字幕', style: { fontFamily: 'Microsoft YaHei', fontSize: 42, fontWeight: 600, color: '#FFFFFF', strokeColor: '#000000', strokeWidth: 1.5, bgColor: '#000000', bgOpacity: 0, shadow: true, yPercent: 87, animation: 'fade' } },
  { id: 'quote_center', name: '居中金句大字', sample: '让创作回归本身', style: { fontFamily: 'Microsoft YaHei', fontSize: 64, fontWeight: 800, color: '#FFFFFF', strokeColor: '#000000', strokeWidth: 3, bgColor: '#000000', bgOpacity: 35, shadow: true, yPercent: 50, animation: 'slideup' } },
  { id: 'tutorial_tag', name: '教程步骤角标', sample: 'STEP 01 · 核心设置', style: { fontFamily: 'Microsoft YaHei', fontSize: 38, fontWeight: 700, color: '#46E3D2', strokeColor: '#000000', strokeWidth: 0, bgColor: '#15171A', bgOpacity: 88, shadow: true, yPercent: 18, animation: 'slideup' } },
];

/* =========================================================================
 * 2. One-Click Short-Video Templates (一键成片模板)
 * ========================================================================= */
export const VIDEO_TEMPLATES = [
  {
    id: 'talk_viral_916',
    name: '口播干货爆款',
    badge: '9:16 竖屏',
    desc: '通透口播调色 + 轻美颜 + 综艺黄字黑边 + BGM 人声闪避',
    actions: [
      { type: 'set_aspect_ratio', aspectRatio: '9:16' },
      { type: 'set_color', clipId: 'all', preset: 'vividVlog', values: { skinSmooth: 32, skinBright: 18 } },
      { type: 'enable_ducking', enabled: true },
      { type: 'style_all_subtitles', style: FANCY_TEXT_PRESETS[0].style },
    ],
  },
  {
    id: 'cinema_vlog_169',
    name: '青橙电影 Vlog',
    badge: '16:9 横屏',
    desc: '青橙电影调色 + 0.5s 叠化转场 + 电影叙事底字',
    actions: [
      { type: 'set_aspect_ratio', aspectRatio: '16:9' },
      { type: 'set_color', clipId: 'all', preset: 'tealOrange' },
      { type: 'add_transition', transitionType: 'dissolve', duration: 0.5 },
      { type: 'style_all_subtitles', style: FANCY_TEXT_PRESETS[4].style },
    ],
  },
  {
    id: 'xhs_warm_34',
    name: '小红书奶油图文',
    badge: '3:4 竖版',
    desc: '柯达暖胶片调色 + 奶油气泡底框花字 + 柔肤美颜',
    actions: [
      { type: 'set_aspect_ratio', aspectRatio: '3:4' },
      { type: 'set_color', clipId: 'all', preset: 'kodakWarm', values: { skinSmooth: 28, skinBright: 15 } },
      { type: 'add_transition', transitionType: 'dissolve', duration: 0.4 },
      { type: 'style_all_subtitles', style: FANCY_TEXT_PRESETS[1].style },
    ],
  },
  {
    id: 'hype_cut_fast',
    name: '高能节奏卡点',
    badge: '1.15x 节奏',
    desc: '霓虹夜景调色 + 0.3s 闪黑转场 + 抖音青光花字',
    actions: [
      { type: 'set_color', clipId: 'all', preset: 'cyberNight' },
      { type: 'add_transition', transitionType: 'fadeblack', duration: 0.3 },
      { type: 'style_all_subtitles', style: FANCY_TEXT_PRESETS[2].style },
    ],
  },
  {
    id: 'noir_story',
    name: '黑白胶片叙事',
    badge: '电影感',
    desc: '高反差黑白胶片 + 暗角 + 国风/极简白字',
    actions: [
      { type: 'set_aspect_ratio', aspectRatio: '16:9' },
      { type: 'set_color', clipId: 'all', preset: 'noir' },
      { type: 'add_transition', transitionType: 'fadeblack', duration: 0.6 },
      { type: 'style_all_subtitles', style: FANCY_TEXT_PRESETS[13].style },
    ],
  },
  {
    id: 'tutorial_clean',
    name: '横屏知识教程',
    badge: '16:9 清晰',
    desc: '清透提亮 + 播报蓝底标题条 + BGM 自动闪避',
    actions: [
      { type: 'set_aspect_ratio', aspectRatio: '16:9' },
      { type: 'set_color', clipId: 'all', preset: 'vividVlog' },
      { type: 'enable_ducking', enabled: true },
      { type: 'style_all_subtitles', style: FANCY_TEXT_PRESETS[6].style },
    ],
  },
];

/* =========================================================================
 * 3. Pure-Node Studio WAV SFX Generator (10 Royalty-Free SFX on D drive)
 * ========================================================================= */
const SFX_CATALOG = [
  { id: 'whoosh_transition', name: '转场划过 Whoosh', category: '转场', duration: 0.75, fn: (t, d) => {
    const env = Math.sin(Math.PI * Math.pow(t / d, 0.75));
    const noise = (Math.random() * 2 - 1) * 0.55;
    const sweep = Math.sin(2 * Math.PI * (140 + 620 * Math.sin(Math.PI * (t / d))) * t) * 0.25;
    return (noise + sweep) * env * 0.85;
  }},
  { id: 'swoosh_fast', name: '快速切镜 Swoosh', category: '转场', duration: 0.38, fn: (t, d) => {
    const env = Math.sin(Math.PI * (t / d));
    const freq = 900 - 650 * (t / d);
    return ((Math.random() * 2 - 1) * 0.45 + Math.sin(2 * Math.PI * freq * t) * 0.35) * env * 0.9;
  }},
  { id: 'pop_bubble', name: '弹窗冒泡 Pop', category: '提示', duration: 0.22, fn: (t, d) => {
    const env = Math.exp(-t * 22);
    const freq = 260 + 520 * Math.min(1, t / 0.06);
    return Math.sin(2 * Math.PI * freq * t) * env * 0.95;
  }},
  { id: 'ding_highlight', name: '重点叮咚 Ding', category: '提示', duration: 0.9, fn: (t) => {
    const env = Math.exp(-t * 4.5);
    return (Math.sin(2 * Math.PI * 1046.5 * t) * 0.65 + Math.sin(2 * Math.PI * 2093 * t) * 0.25) * env * 0.85;
  }},
  { id: 'boom_cinematic', name: '电影低音 Boom', category: '氛围', duration: 1.4, fn: (t) => {
    const env = Math.exp(-t * 2.6);
    const freq = 110 * Math.exp(-t * 2.8) + 36;
    const sub = Math.sin(2 * Math.PI * freq * t);
    const punch = t < 0.04 ? (Math.random() * 2 - 1) * (1 - t / 0.04) * 0.4 : 0;
    return Math.tanh((sub * 1.4 + punch) * env) * 0.9;
  }},
  { id: 'shutter_camera', name: '相机快门 Shutter', category: '拟音', duration: 0.24, fn: (t) => {
    const c1 = t < 0.04 ? (Math.random() * 2 - 1) * Math.exp(-t * 90) : 0;
    const c2 = (t > 0.09 && t < 0.14) ? (Math.random() * 2 - 1) * Math.exp(-(t - 0.09) * 80) * 0.8 : 0;
    return (c1 + c2) * 0.95;
  }},
  { id: 'typing_mech', name: '机械键盘敲击', category: '拟音', duration: 0.72, fn: (t) => {
    const slot = t % 0.12;
    const hit = slot < 0.025 ? ((Math.random() * 2 - 1) * 0.6 + Math.sin(2 * Math.PI * 1800 * slot) * 0.3) * Math.exp(-slot * 140) : 0;
    return hit * 0.9;
  }},
  { id: 'glitch_zap', name: '故障电流 Glitch', category: '特效', duration: 0.42, fn: (t, d) => {
    const gate = Math.floor(t * 28) % 2 === 0 ? 1 : 0.2;
    const fm = Math.sin(2 * Math.PI * (300 + 800 * Math.sin(2 * Math.PI * 42 * t)) * t);
    return (fm * 0.5 + (Math.random() * 2 - 1) * 0.35) * gate * (1 - t / d) * 0.85;
  }},
  { id: 'riser_tension', name: '高能上升 Riser', category: '氛围', duration: 1.8, fn: (t, d) => {
    const p = t / d;
    const freq = 120 + 980 * p * p;
    const env = Math.pow(p, 1.4) * (t > d - 0.05 ? (d - t) / 0.05 : 1);
    return (Math.sin(2 * Math.PI * freq * t) * 0.55 + (Math.random() * 2 - 1) * 0.25) * env * 0.85;
  }},
  { id: 'chime_outro', name: '柔和收尾 Chime', category: '提示', duration: 1.25, fn: (t) => {
    const e1 = Math.exp(-t * 3.2);
    const e2 = t > 0.12 ? Math.exp(-(t - 0.12) * 3.2) : 0;
    const e3 = t > 0.24 ? Math.exp(-(t - 0.24) * 3.0) : 0;
    return (Math.sin(2 * Math.PI * 523.25 * t) * e1 * 0.4 + Math.sin(2 * Math.PI * 659.25 * t) * e2 * 0.4 + Math.sin(2 * Math.PI * 783.99 * t) * e3 * 0.45);
  }},
];

function writeWavFile(filePath, durationSec, sampleFn) {
  const sampleRate = 48000;
  const numChannels = 2;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * numChannels * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * 2, 28);
  buf.writeUInt16LE(numChannels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  // Simple 1-pole low-pass smoother to make noise sweeps sound silky instead of harsh
  let prev = 0;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const raw = sampleFn(t, durationSec);
    const smooth = prev * 0.35 + raw * 0.65;
    prev = smooth;
    const clamped = Math.max(-1, Math.min(1, smooth));
    const s16 = Math.round(clamped * 30000);
    const off = 44 + i * 4;
    buf.writeInt16LE(s16, off);
    buf.writeInt16LE(s16, off + 2);
  }
  fs.writeFileSync(filePath, buf);
}

/* =========================================================================
 * 4. Pure-Node Transparent RGBA PNG Sticker & Overlay Generator (10 items)
 * ========================================================================= */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function encodePng(w, h, rgba) {
  const chunk = (type, data) => {
    const tBuf = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([tBuf, data])), 0);
    return Buffer.concat([len, tBuf, data, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeCanvas(w, h) {
  const buf = Buffer.alloc(w * h * 4);
  const blend = (x, y, r, g, b, a) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h || a <= 0) return;
    const i = (iy * w + ix) * 4;
    const srcA = Math.min(255, a) / 255;
    const dstA = buf[i + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 0) return;
    buf[i] = Math.round((r * srcA + buf[i] * dstA * (1 - srcA)) / outA);
    buf[i + 1] = Math.round((g * srcA + buf[i + 1] * dstA * (1 - srcA)) / outA);
    buf[i + 2] = Math.round((b * srcA + buf[i + 2] * dstA * (1 - srcA)) / outA);
    buf[i + 3] = Math.round(outA * 255);
  };
  const rect = (x0, y0, rw, rh, r, g, b, a = 255) => {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y0 + rh)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(w, Math.ceil(x0 + rw)); x++) {
        blend(x, y, r, g, b, a);
      }
    }
  };
  const ring = (cx, cy, rad, thick, r, g, b, a = 255) => {
    for (let y = Math.max(0, Math.floor(cy - rad - thick)); y <= Math.min(h - 1, Math.ceil(cy + rad + thick)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rad - thick)); x <= Math.min(w - 1, Math.ceil(cx + rad + thick)); x++) {
        const d = Math.abs(Math.hypot(x - cx, y - cy) - rad);
        if (d <= thick / 2 + 1) {
          const aa = d <= thick / 2 ? 1 : Math.max(0, 1 - (d - thick / 2));
          blend(x, y, r, g, b, Math.round(a * aa));
        }
      }
    }
  };
  const disc = (cx, cy, rad, r, g, b, a = 255) => {
    for (let y = Math.max(0, Math.floor(cy - rad - 1)); y <= Math.min(h - 1, Math.ceil(cy + rad + 1)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rad - 1)); x <= Math.min(w - 1, Math.ceil(cx + rad + 1)); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= rad + 1) {
          const aa = d <= rad ? 1 : Math.max(0, 1 - (d - rad));
          blend(x, y, r, g, b, Math.round(a * aa));
        }
      }
    }
  };
  const line = (x1, y1, x2, y2, thick, r, g, b, a = 255) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 1.5));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      disc(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, thick / 2, r, g, b, a);
    }
  };
  return { buf, rect, ring, disc, line };
}

const STICKER_CATALOG = [
  { id: 'cinema_bars', name: '2.35:1 电影遮幅', category: '遮幅', w: 960, h: 540, draw: (c, w, h) => {
    c.rect(0, 0, w, Math.round(h * 0.125), 0, 0, 0, 255);
    c.rect(0, Math.round(h * 0.875), w, Math.round(h * 0.125), 0, 0, 0, 255);
  }},
  { id: 'rec_frame', name: 'REC 录屏取景框', category: '边框', w: 960, h: 540, draw: (c, w, h) => {
    const m = 34; const arm = 48; const th = 4;
    c.rect(m, m, arm, th, 240, 244, 248, 220); c.rect(m, m, th, arm, 240, 244, 248, 220);
    c.rect(w - m - arm, m, arm, th, 240, 244, 248, 220); c.rect(w - m - th, m, th, arm, 240, 244, 248, 220);
    c.rect(m, h - m - th, arm, th, 240, 244, 248, 220); c.rect(m, h - m - arm, th, arm, 240, 244, 248, 220);
    c.rect(w - m - arm, h - m - th, arm, th, 240, 244, 248, 220); c.rect(w - m - th, h - m - arm, th, arm, 240, 244, 248, 220);
    // Red REC dot
    c.disc(m + 24, m + 28, 10, 239, 68, 68, 255);
    c.ring(m + 24, m + 28, 15, 2, 239, 68, 68, 150);
  }},
  { id: 'circle_red', name: '红色强调圆圈', category: '标注', w: 420, h: 420, draw: (c, w, h) => {
    c.ring(w / 2, h / 2, 155, 16, 239, 68, 68, 245);
    c.ring(w / 2 + 4, h / 2 - 4, 150, 7, 252, 165, 165, 140);
  }},
  { id: 'arrow_cyan', name: '青色指引箭头', category: '标注', w: 480, h: 280, draw: (c) => {
    c.line(48, 140, 390, 140, 18, 70, 227, 210, 255);
    c.line(390, 140, 310, 68, 18, 70, 227, 210, 255);
    c.line(390, 140, 310, 212, 18, 70, 227, 210, 255);
  }},
  { id: 'arrow_amber', name: '琥珀重点箭头', category: '标注', w: 480, h: 280, draw: (c) => {
    c.line(54, 220, 385, 76, 18, 245, 180, 58, 255);
    c.line(385, 76, 290, 66, 18, 245, 180, 58, 255);
    c.line(385, 76, 344, 166, 18, 245, 180, 58, 255);
  }},
  { id: 'highlight_bar', name: '青光高亮底条', category: '装饰', w: 800, h: 140, draw: (c, w, h) => {
    c.rect(20, 30, w - 40, h - 60, 20, 24, 30, 215);
    c.rect(20, 30, 10, h - 60, 70, 227, 210, 255);
    c.rect(20, h - 32, w - 40, 3, 70, 227, 210, 175);
  }},
  { id: 'lower_third_gold', name: '黑金下三分之一条', category: '装饰', w: 800, h: 140, draw: (c, w, h) => {
    c.rect(24, 28, w - 48, h - 56, 16, 14, 11, 225);
    c.rect(24, 28, w - 48, 4, 232, 178, 72, 255);
    c.rect(24, h - 30, 180, 4, 232, 178, 72, 255);
  }},
  { id: 'focus_crosshair', name: '镜头焦点准星', category: '边框', w: 500, h: 500, draw: (c, w, h) => {
    c.ring(w / 2, h / 2, 130, 5, 70, 227, 210, 220);
    c.line(w / 2 - 190, h / 2, w / 2 - 90, h / 2, 5, 70, 227, 210, 220);
    c.line(w / 2 + 90, h / 2, w / 2 + 190, h / 2, 5, 70, 227, 210, 220);
    c.line(w / 2, h / 2 - 190, w / 2, h / 2 - 90, 5, 70, 227, 210, 220);
    c.line(w / 2, h / 2 + 90, w / 2, h / 2 + 190, 5, 70, 227, 210, 220);
    c.disc(w / 2, h / 2, 7, 245, 180, 58, 255);
  }},
  { id: 'border_minimal', name: '极简白细画框', category: '边框', w: 960, h: 540, draw: (c, w, h) => {
    const m = 24; const th = 3;
    c.rect(m, m, w - m * 2, th, 255, 255, 255, 195);
    c.rect(m, h - m - th, w - m * 2, th, 255, 255, 255, 195);
    c.rect(m, m, th, h - m * 2, 255, 255, 255, 195);
    c.rect(w - m - th, m, th, h - m * 2, 255, 255, 255, 195);
  }},
  { id: 'badge_alert', name: '高能圆点徽标', category: '标注', w: 360, h: 360, draw: (c, w, h) => {
    c.disc(w / 2, h / 2, 136, 220, 38, 38, 240);
    c.ring(w / 2, h / 2, 152, 8, 255, 255, 255, 210);
    c.rect(w / 2 - 14, h / 2 - 76, 28, 92, 255, 255, 255, 255);
    c.disc(w / 2, h / 2 + 54, 16, 255, 255, 255, 255);
  }},
];

let initialized = false;
export function ensureBuiltInAssets() {
  if (initialized) return;
  ensureDir(SFX_DIR);
  ensureDir(STICKERS_DIR);

  for (const sfx of SFX_CATALOG) {
    const outPath = path.join(SFX_DIR, `${sfx.id}.wav`);
    if (!fs.existsSync(outPath)) {
      writeWavFile(outPath, sfx.duration, sfx.fn);
    }
  }

  for (const st of STICKER_CATALOG) {
    const outPath = path.join(STICKERS_DIR, `${st.id}.png`);
    if (!fs.existsSync(outPath)) {
      const c = makeCanvas(st.w, st.h);
      st.draw(c, st.w, st.h);
      fs.writeFileSync(outPath, encodePng(st.w, st.h, c.buf));
    }
  }
  initialized = true;
}

export function getBuiltInLibrary() {
  ensureBuiltInAssets();
  return {
    fancyTexts: FANCY_TEXT_PRESETS,
    templates: VIDEO_TEMPLATES,
    sfx: SFX_CATALOG.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      duration: s.duration,
      filePath: path.join(SFX_DIR, `${s.id}.wav`),
      previewUrl: `/api/assets/file/sfx/${s.id}.wav`,
    })),
    stickers: STICKER_CATALOG.map((st) => ({
      id: st.id,
      name: st.name,
      category: st.category,
      width: st.w,
      height: st.h,
      filePath: path.join(STICKERS_DIR, `${st.id}.png`),
      previewUrl: `/api/assets/file/stickers/${st.id}.png`,
    })),
  };
}

/* =========================================================================
 * 5. Online Royalty-Free Stock Media Search (Wikimedia Zero-Key + Pexels + Pixabay)
 * ========================================================================= */
export async function searchStockMedia({ query = 'nature', type = 'image', source = 'auto' } = {}) {
  const cfg = loadConfig();
  const q = String(query || 'nature').trim();
  const pexelsKey = cfg.stock?.pexelsApiKey || '';
  const pixabayKey = cfg.stock?.pixabayApiKey || '';

  // Route to Pexels if requested or available for video/image
  if ((source === 'pexels' || (source === 'auto' && pexelsKey)) && pexelsKey && (type === 'video' || type === 'image')) {
    const endpoint = type === 'video'
      ? `https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=12`
      : `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=12`;
    const resp = await fetch(endpoint, { headers: { Authorization: pexelsKey } });
    if (!resp.ok) throw new Error(`Pexels API 错误 (${resp.status})`);
    const data = await resp.json();
    if (type === 'video') {
      return {
        provider: 'pexels',
        items: (data.videos || []).map((v) => {
          const hd = v.video_files?.find((f) => f.quality === 'hd' && f.width <= 1920) || v.video_files?.[0];
          return {
            id: `pexels_v_${v.id}`,
            title: `Pexels Video #${v.id}`,
            type: 'video',
            thumbUrl: v.image,
            downloadUrl: hd?.link,
            duration: v.duration || 5,
            width: hd?.width || v.width,
            height: hd?.height || v.height,
            license: 'Pexels Free License',
            ext: '.mp4',
          };
        }).filter((x) => x.downloadUrl),
      };
    }
    return {
      provider: 'pexels',
      items: (data.photos || []).map((p) => ({
        id: `pexels_i_${p.id}`,
        title: p.alt || `Pexels Photo #${p.id}`,
        type: 'image',
        thumbUrl: p.src?.medium || p.src?.small,
        downloadUrl: p.src?.large2x || p.src?.original,
        width: p.width,
        height: p.height,
        license: 'Pexels Free License',
        ext: '.jpg',
      })).filter((x) => x.downloadUrl),
    };
  }

  // Route to Pixabay if requested or key configured
  if ((source === 'pixabay' || (source === 'auto' && pixabayKey)) && pixabayKey) {
    const base = type === 'video' ? 'https://pixabay.com/api/videos/' : 'https://pixabay.com/api/';
    const resp = await fetch(`${base}?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(q)}&per_page=12`);
    if (!resp.ok) throw new Error(`Pixabay API 错误 (${resp.status})`);
    const data = await resp.json();
    if (type === 'video') {
      return {
        provider: 'pixabay',
        items: (data.hits || []).map((v) => {
          const vid = v.videos?.medium || v.videos?.small || v.videos?.large;
          return {
            id: `pixabay_v_${v.id}`,
            title: v.tags || `Pixabay Video #${v.id}`,
            type: 'video',
            thumbUrl: vid?.thumbnail || '',
            downloadUrl: vid?.url,
            duration: v.duration || 5,
            width: vid?.width || 1280,
            height: vid?.height || 720,
            license: 'Pixabay Free License',
            ext: '.mp4',
          };
        }).filter((x) => x.downloadUrl),
      };
    }
    return {
      provider: 'pixabay',
      items: (data.hits || []).map((p) => ({
        id: `pixabay_i_${p.id}`,
        title: p.tags || `Pixabay Image #${p.id}`,
        type: 'image',
        thumbUrl: p.webformatURL || p.previewURL,
        downloadUrl: p.largeImageURL || p.webformatURL,
        width: p.imageWidth,
        height: p.imageHeight,
        license: 'Pixabay Free License',
        ext: '.jpg',
      })).filter((x) => x.downloadUrl),
    };
  }

  // Default Zero-Key Public Domain / CC-BY Search via Wikimedia Commons API!
  const fileTypeHint = type === 'audio' ? 'filetype:audio' : type === 'video' ? 'filetype:video' : 'filetype:bitmap';
  const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`${q} ${fileTypeHint}`)}&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=360&format=json`;
  const resp = await fetch(apiUrl, { headers: { 'User-Agent': 'ClipForgeStudio/1.0 (local desktop editor)' } });
  if (!resp.ok) throw new Error(`免版权检索失败 (${resp.status})`);
  const data = await resp.json();
  const pages = Object.values(data?.query?.pages || {});
  const items = [];
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    if (!info?.url) continue;
    const mime = info.mime || '';
    const inferredType = mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image';
    if (type === 'image' && inferredType !== 'image') continue;
    if (type === 'audio' && inferredType !== 'audio') continue;
    if (type === 'video' && inferredType !== 'video') continue;
    const ext = path.extname(new URL(info.url).pathname) || (inferredType === 'audio' ? '.ogg' : inferredType === 'video' ? '.webm' : '.jpg');
    items.push({
      id: `wm_${p.pageid}`,
      title: (p.title || '').replace(/^File:/, '').replace(/\.[^.]+$/, ''),
      type: inferredType,
      thumbUrl: info.thumburl || (inferredType === 'image' ? info.url : ''),
      downloadUrl: info.url,
      width: info.width || 0,
      height: info.height || 0,
      duration: info.duration || 5,
      license: info.extmetadata?.LicenseShortName?.value || 'Wikimedia Free Media',
      ext,
    });
  }
  return { provider: 'wikimedia', items };
}

export async function downloadStockToDDrive({ url, title = 'stock_asset', ext = '.mp4' }) {
  const cfg = loadConfig();
  const stockDir = path.join(cfg.paths.downloads, 'stock');
  ensureDir(stockDir);

  const safeBase = String(title).replace(/[\\/:*?"<>|]/g, '_').slice(0, 50) || 'stock';
  const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
  const outPath = path.join(stockDir, `${safeBase}_${uid('st')}${safeExt}`);

  const resp = await fetch(url, { headers: { 'User-Agent': 'ClipForgeStudio/1.0' } });
  if (!resp.ok) throw new Error(`下载素材失败 (HTTP ${resp.status})`);
  const arrBuf = await resp.arrayBuffer();
  fs.writeFileSync(outPath, Buffer.from(arrBuf));
  return outPath;
}

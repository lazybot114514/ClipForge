import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { detectHardwareEncoder } from './ffmpeg.mjs';
import { ENGINE_PATHS, ensureDir, loadConfig } from './paths.mjs';
import { computeProjectDuration, uid } from './projectStore.mjs';

const activeJobs = new Map();

export function getExportJob(jobId) {
  return activeJobs.get(jobId) || null;
}

export function listExportJobs() {
  return Array.from(activeJobs.values()).sort((a, b) => b.createdAt - a.createdAt);
}

function hexToAssColor(hex = '#FFFFFF', alphaPercent = 100) {
  const clean = (hex || '#FFFFFF').replace('#', '');
  const r = clean.slice(0, 2) || 'FF';
  const g = clean.slice(2, 4) || 'FF';
  const b = clean.slice(4, 6) || 'FF';
  // ASS alpha: 00 = opaque, FF = transparent
  const aVal = Math.round((1 - Math.max(0, Math.min(100, alphaPercent)) / 100) * 255);
  const a = aVal.toString(16).padStart(2, '0').toUpperCase();
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

function secToAssTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const whole = Math.floor(r);
  const cs = Math.floor((r - whole) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function generateSrtContent(project) {
  const textClips = [];
  for (const t of project.tracks) {
    if (t.type !== 'text' || t.hidden) continue;
    for (const c of t.clips) {
      if (c.text?.content?.trim()) textClips.push(c);
    }
  }
  textClips.sort((a, b) => a.start - b.start);

  const fmt = (sec) => {
    const s = Math.max(0, sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const whole = Math.floor(s % 60);
    const ms = Math.round((s - Math.floor(s)) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };

  return textClips
    .map((c, i) => `${i + 1}\n${fmt(c.start)} --> ${fmt(c.start + c.duration)}\n${c.text.content.trim()}\n`)
    .join('\n');
}

function generateAssFile(project, outAssPath) {
  const W = project.settings.width || 1920;
  const H = project.settings.height || 1080;
  const textClips = [];
  for (const t of project.tracks) {
    if (t.type !== 'text' || t.hidden) continue;
    for (const c of t.clips) {
      if (c.text?.content?.trim()) textClips.push(c);
    }
  }
  if (textClips.length === 0) return null;

  textClips.sort((a, b) => a.start - b.start);

  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,Microsoft YaHei,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,2,2,40,40,80,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  for (const clip of textClips) {
    const tx = clip.text || {};
    const fontName = tx.fontFamily || 'Microsoft YaHei';
    const fontSize = Math.round(Number(tx.fontSize || 48) * (H / 1080));
    const primary = hexToAssColor(tx.color || '#FFFFFF', clip.transform?.opacity ?? 100);
    const outlineCol = hexToAssColor(tx.strokeColor || '#000000', 100);
    const borderW = Math.max(0, Number(tx.strokeWidth ?? 3));
    const posX = Math.round(W / 2 + ((clip.transform?.x || 0) / 100) * (W / 2));
    const posY = Math.round(((tx.yPercent ?? 84) / 100) * H + ((clip.transform?.y || 0) / 100) * (H / 2));
    const anim = tx.animation || 'fade';

    let animTag = '';
    if (anim === 'fade') animTag = '\\fad(180,180)';
    else if (anim === 'pop') animTag = '\\fscx75\\fscy75\\t(0,180,\\fscx100\\fscy100)';
    else if (anim === 'slideup') animTag = `\\move(${posX},${posY + 32},${posX},${posY},0,220)\\fad(160,140)`;

    const posTag = anim === 'slideup' ? '' : `\\pos(${posX},${posY})`;
    const escapedText = tx.content.replace(/\r?\n/g, '\\N').replace(/[{}]/g, '');
    const override = `{\\an5\\fn${fontName}\\fs${fontSize}\\c${primary}\\3c${outlineCol}\\bord${borderW}\\shad${tx.shadow ? 2 : 0}${posTag}${animTag}}`;

    lines.push(`Dialogue: 0,${secToAssTime(clip.start)},${secToAssTime(clip.start + clip.duration)},Default,,0,0,0,,${override}${escapedText}`);
  }

  ensureDir(path.dirname(outAssPath));
  fs.writeFileSync(outAssPath, '\uFEFF' + lines.join('\r\n'), 'utf-8');
  return outAssPath;
}

function buildAtempoChain(speed) {
  let s = Math.max(0.25, Math.min(8, Number(speed || 1)));
  if (Math.abs(s - 1) < 0.01) return [];
  const parts = [];
  while (s > 2.0) {
    parts.push('atempo=2.0');
    s /= 2.0;
  }
  while (s < 0.5) {
    parts.push('atempo=0.5');
    s /= 0.5;
  }
  parts.push(`atempo=${s.toFixed(4)}`);
  return parts;
}

function buildColorFilters(color = {}) {
  const filters = [];
  // Natural portrait skin beauty (edge-preserving bilateral smooth + subtle warm skin lift)
  if (Number(color.skinSmooth || 0) > 2) {
    const sigmaS = (1.2 + (Number(color.skinSmooth) / 100) * 3.8).toFixed(2);
    const sigmaR = (0.04 + (Number(color.skinSmooth) / 100) * 0.08).toFixed(3);
    filters.push(`bilateral=sigmaS=${sigmaS}:sigmaR=${sigmaR}`);
  }
  const skinLift = Number(color.skinBright || 0) * 0.0012;
  const brightness = Number(color.exposure || 0) * 0.45 + skinLift; // -0.45..0.57
  const contrast = 1 + Number(color.contrast || 0) / 100;
  const saturation = Math.max(0, 1 + Number(color.saturation || 0) / 100);
  if (Math.abs(brightness) > 0.005 || Math.abs(contrast - 1) > 0.005 || Math.abs(saturation - 1) > 0.005) {
    filters.push(`eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}`);
  }
  const temp = Number(color.temperature || 0) / 120; // warm => +R, -B
  const tint = Number(color.tint || 0) / 150;        // +tint => -G
  if (Math.abs(temp) > 0.01 || Math.abs(tint) > 0.01) {
    const rs = Math.max(-0.5, Math.min(0.5, temp)).toFixed(3);
    const bs = Math.max(-0.5, Math.min(0.5, -temp)).toFixed(3);
    const gs = Math.max(-0.5, Math.min(0.5, -tint)).toFixed(3);
    filters.push(`colorbalance=rm=${rs}:gm=${gs}:bm=${bs}`);
  }
  if (Number(color.sharpness || 0) > 2) {
    const amt = (Number(color.sharpness) / 60).toFixed(2);
    filters.push(`unsharp=5:5:${amt}:5:5:0.0`);
  }
  if (Number(color.vignette || 0) > 2) {
    const angle = (Math.PI / 5 + (Number(color.vignette) / 100) * (Math.PI / 3.5)).toFixed(3);
    filters.push(`vignette=angle=${angle}`);
  }
  return filters;
}

function escapeFfmpegFilterPath(p) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

export function startExportJob(project, options = {}, broadcast = () => {}) {
  const cfg = loadConfig();
  const jobId = uid('exp');
  const format = (options.format || 'mp4').toLowerCase();
  const fps = Number(options.fps || project.settings.fps || 30);
  const scaleFactor = options.resolution === '4k' ? 2 : options.resolution === '720p' ? (720 / Math.max(720, project.settings.height)) : 1;
  const outW = Math.max(2, Math.round((project.settings.width * scaleFactor) / 2) * 2);
  const outH = Math.max(2, Math.round((project.settings.height * scaleFactor) / 2) * 2);
  const totalDuration = Math.max(0.5, computeProjectDuration(project));

  const safeName = (options.filename || project.name || 'ClipForge_Export').replace(/[\\/:*?"<>|]/g, '_');
  const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const outDir = options.outputDir || cfg.paths.exports;
  ensureDir(outDir);
  const outputPath = path.join(outDir, `${safeName}_${timestamp}.${format}`);

  const job = {
    id: jobId,
    projectId: project.id,
    format,
    width: outW,
    height: outH,
    fps,
    totalDuration,
    outputPath,
    encoder: 'libx264',
    hardwareAccel: options.hardwareAccel !== false,
    status: 'running',
    percent: 0,
    speed: '0x',
    currentTime: 0,
    error: null,
    createdAt: Date.now(),
    finishedAt: null,
  };
  activeJobs.set(jobId, job);

  // Pure SRT export shortcut
  if (format === 'srt') {
    const srt = generateSrtContent(project);
    fs.writeFileSync(outputPath, srt, 'utf-8');
    job.status = 'completed';
    job.percent = 100;
    job.finishedAt = Date.now();
    broadcast({ type: 'export:progress', job });
    return job;
  }

  // Build media lookup
  const mediaById = new Map((project.media || []).map((m) => [m.id, m]));
  const inputArgs = [];
  const filterParts = [];

  // Input 0: Black base canvas (video) + silent stereo audio bed
  inputArgs.push('-f', 'lavfi', '-i', `color=c=black:s=${outW}x${outH}:r=${fps}:d=${totalDuration.toFixed(3)}`);
  inputArgs.push('-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${totalDuration.toFixed(3)}`);
  let nextInputIdx = 2;

  // Video tracks rendered bottom-to-top (array order in UI is top-to-bottom, so reverse!)
  const videoTracks = [...project.tracks].filter((t) => t.type === 'video' && !t.hidden).reverse();
  let currentVideoLabel = '[0:v]';
  let vStep = 0;

  // Audio buses for dialogue vs music (for true sidechain ducking!)
  const dialogueAudioLabels = [];
  const musicAudioLabels = [];
  const otherAudioLabels = ['[1:a]'];
  let aStep = 0;

  for (const track of videoTracks) {
    const clips = [...track.clips].sort((a, b) => a.start - b.start);
    for (const clip of clips) {
      const media = mediaById.get(clip.mediaId);
      if (!media || !fs.existsSync(media.path)) continue;

      const idx = nextInputIdx++;
      const isImage = clip.type === 'image' || media.type === 'image';
      const speed = Math.max(0.25, Math.min(8, Number(clip.speed || 1)));
      const srcStart = Math.max(0, Number(clip.sourceStart || 0));
      const srcNeeded = Math.max(0.1, Number(clip.duration) * speed);

      if (isImage) {
        inputArgs.push('-loop', '1', '-t', clip.duration.toFixed(3), '-i', media.path);
      } else {
        inputArgs.push('-ss', srcStart.toFixed(3), '-t', (srcNeeded + 0.08).toFixed(3), '-i', media.path);
      }

      const tr = clip.transform || {};
      const scalePct = Math.max(5, Math.min(500, Number(tr.scale ?? 100))) / 100;
      const targetW = Math.max(2, Math.round((outW * scalePct) / 2) * 2);
      const targetH = Math.max(2, Math.round((outH * scalePct) / 2) * 2);

      const vChain = [];
      if (!isImage) {
        if (clip.reversed) vChain.push('reverse');
        if (Math.abs(speed - 1) > 0.01) {
          vChain.push(`setpts=PTS/${speed.toFixed(4)}`);
        }
        vChain.push(`trim=duration=${clip.duration.toFixed(3)}`);
      }
      vChain.push(`fps=${fps}`);
      vChain.push(`scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease`);
      vChain.push('format=rgba');

      if (tr.flipH) vChain.push('hflip');
      if (tr.flipV) vChain.push('vflip');

      // Chroma key (green screen)
      if (clip.chromaKey?.enabled) {
        const keyHex = (clip.chromaKey.color || '#00ff00').replace('#', '0x');
        const sim = Math.max(0.01, Math.min(0.9, (clip.chromaKey.similarity ?? 28) / 100)).toFixed(3);
        const blend = Math.max(0.0, Math.min(0.6, (clip.chromaKey.smoothness ?? 12) / 100)).toFixed(3);
        vChain.push(`colorkey=${keyHex}:${sim}:${blend}`);
      }

      // Color grading
      vChain.push(...buildColorFilters(clip.color));

      // Rotation
      if (tr.rotation && Math.abs(tr.rotation) > 0.1) {
        const rad = ((tr.rotation * Math.PI) / 180).toFixed(4);
        vChain.push(`rotate=${rad}:c=none:ow=rotw(${rad}):oh=roth(${rad})`);
      }

      // Opacity
      const opacity = Math.max(0, Math.min(100, Number(tr.opacity ?? 100))) / 100;
      if (opacity < 0.995) {
        vChain.push(`colorchannelmixer=aa=${opacity.toFixed(3)}`);
      }

      // Transition In (real smooth visual fade/dissolve/slide in!)
      const trIn = clip.transitionIn;
      if (trIn && trIn.type && trIn.type !== 'none') {
        const td = Math.min(clip.duration * 0.5, Number(trIn.duration || 0.5));
        if (trIn.type === 'dissolve' || trIn.type === 'fadeblack' || trIn.type === 'fadewhite' || trIn.type === 'zoom') {
          vChain.push(`fade=t=in:st=0:d=${td.toFixed(3)}:alpha=1`);
        }
      }

      // Shift PTS to timeline start
      vChain.push(`setpts=PTS-STARTPTS+${clip.start.toFixed(3)}/TB`);

      const clipLabel = `[vc${vStep}]`;
      filterParts.push(`[${idx}:v]${vChain.join(',')}${clipLabel}`);

      // Compute overlay X/Y position (supports slideleft/slideright transition animation too!)
      const offsetX = Math.round(((tr.x || 0) / 100) * (outW / 2));
      const offsetY = Math.round(((tr.y || 0) / 100) * (outH / 2));
      let xExpr = `(W-w)/2+${offsetX}`;
      let yExpr = `(H-h)/2+${offsetY}`;
      if (trIn && (trIn.type === 'slideleft' || trIn.type === 'slideright')) {
        const td = Math.min(clip.duration * 0.5, Number(trIn.duration || 0.5));
        const sign = trIn.type === 'slideleft' ? 1 : -1;
        xExpr = `if(lt(t-${clip.start.toFixed(3)},${td.toFixed(3)}),(W-w)/2+${offsetX}+${sign}*W*(1-(t-${clip.start.toFixed(3)})/${td.toFixed(3)}),(W-w)/2+${offsetX})`;
      }

      const outLabel = `[vo${vStep}]`;
      const endT = (clip.start + clip.duration).toFixed(3);
      filterParts.push(
        `${currentVideoLabel}${clipLabel}overlay=x='${xExpr}':y='${yExpr}':eof_action=pass:enable='between(t,${clip.start.toFixed(3)},${endT})'${outLabel}`
      );
      currentVideoLabel = outLabel;
      vStep++;

      // Embedded audio from video clip
      if (!isImage && media.hasAudio && !track.muted && !clip.audio?.muted) {
        const aLabel = `[va${aStep++}]`;
        const aChain = buildAudioClipFilters(clip, speed);
        filterParts.push(`[${idx}:a]${aChain.join(',')}${aLabel}`);
        if (track.role === 'dialogue') dialogueAudioLabels.push(aLabel);
        else if (track.role === 'music') musicAudioLabels.push(aLabel);
        else otherAudioLabels.push(aLabel);
      }
    }
  }

  // Dedicated audio tracks
  const audioTracks = project.tracks.filter((t) => t.type === 'audio' && !t.muted);
  for (const track of audioTracks) {
    for (const clip of track.clips) {
      const media = mediaById.get(clip.mediaId);
      if (!media || !fs.existsSync(media.path) || clip.audio?.muted) continue;
      const idx = nextInputIdx++;
      const speed = Math.max(0.25, Math.min(8, Number(clip.speed || 1)));
      const srcStart = Math.max(0, Number(clip.sourceStart || 0));
      const srcNeeded = Math.max(0.1, Number(clip.duration) * speed);
      inputArgs.push('-ss', srcStart.toFixed(3), '-t', (srcNeeded + 0.08).toFixed(3), '-i', media.path);

      const aLabel = `[aa${aStep++}]`;
      const aChain = buildAudioClipFilters(clip, speed);
      filterParts.push(`[${idx}:a]${aChain.join(',')}${aLabel}`);
      if (track.role === 'dialogue') dialogueAudioLabels.push(aLabel);
      else if (track.role === 'music') musicAudioLabels.push(aLabel);
      else otherAudioLabels.push(aLabel);
    }
  }

  // Burn in ASS subtitles if present and not audio-only
  const isAudioOnly = format === 'mp3' || format === 'wav';
  let assTempPath = null;
  if (!isAudioOnly) {
    assTempPath = path.join(cfg.paths.cache, 'temp', `${jobId}.ass`);
    const createdAss = generateAssFile(project, assTempPath);
    if (createdAss) {
      const subLabel = `[vsub]`;
      filterParts.push(`${currentVideoLabel}ass='${escapeFfmpegFilterPath(createdAss)}'${subLabel}`);
      currentVideoLabel = subLabel;
    }
  }

  // Final Audio Mix + True Sidechain Auto-Ducking
  let finalAudioLabel = '[1:a]';
  const duckEnabled = Boolean(project.settings?.autoDucking?.enabled);

  if (duckEnabled && dialogueAudioLabels.length > 0 && musicAudioLabels.length > 0) {
    // Mix dialogue bus
    if (dialogueAudioLabels.length === 1) {
      filterParts.push(`${dialogueAudioLabels[0]}asplit=2[dlg_main][dlg_sc]`);
    } else {
      filterParts.push(`${dialogueAudioLabels.join('')}amix=inputs=${dialogueAudioLabels.length}:duration=longest:normalize=0,asplit=2[dlg_main][dlg_sc]`);
    }
    // Mix music bus
    const musBus = musicAudioLabels.length === 1
      ? musicAudioLabels[0]
      : (filterParts.push(`${musicAudioLabels.join('')}amix=inputs=${musicAudioLabels.length}:duration=longest:normalize=0[mus_raw]`), '[mus_raw]');
    const attack = project.settings.autoDucking.attackMs || 80;
    const release = project.settings.autoDucking.releaseMs || 350;
    filterParts.push(`${musBus}[dlg_sc]sidechaincompress=threshold=0.03:ratio=5:attack=${attack}:release=${release}:makeup=1[mus_ducked]`);

    const finalInputs = [...otherAudioLabels, '[dlg_main]', '[mus_ducked]'];
    filterParts.push(`${finalInputs.join('')}amix=inputs=${finalInputs.length}:duration=longest:normalize=0,alimiter=limit=0.95[aout]`);
    finalAudioLabel = '[aout]';
  } else {
    const allAud = [...otherAudioLabels, ...dialogueAudioLabels, ...musicAudioLabels];
    if (allAud.length > 1) {
      filterParts.push(`${allAud.join('')}amix=inputs=${allAud.length}:duration=longest:normalize=0,alimiter=limit=0.95[aout]`);
      finalAudioLabel = '[aout]';
    }
  }

  const baseArgs = ['-y', ...inputArgs];
  if (filterParts.length > 0) {
    baseArgs.push('-filter_complex', filterParts.join(';'));
  }

  const buildCodecArgs = (useQsv) => {
    const args = [...baseArgs];
    if (format === 'mp3') {
      args.push('-map', finalAudioLabel, '-c:a', 'libmp3lame', '-b:a', '320k', '-t', totalDuration.toFixed(3), outputPath);
    } else if (format === 'wav') {
      args.push('-map', finalAudioLabel, '-c:a', 'pcm_s16le', '-t', totalDuration.toFixed(3), outputPath);
    } else if (format === 'gif') {
      args.push('-map', currentVideoLabel, '-r', String(Math.min(15, fps)), '-t', totalDuration.toFixed(3), outputPath);
    } else if (format === 'webm') {
      args.push(
        '-map', currentVideoLabel,
        '-map', finalAudioLabel,
        '-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0',
        '-c:a', 'libopus', '-b:a', '192k',
        '-t', totalDuration.toFixed(3),
        outputPath
      );
    } else if (useQsv) {
      // Intel QuickSync Hardware Accelerated H.264 Encoding
      const gq = options.quality === 'high' ? '18' : options.quality === 'draft' ? '26' : '21';
      args.push(
        '-map', currentVideoLabel,
        '-map', finalAudioLabel,
        '-c:v', 'h264_qsv',
        '-preset', options.quality === 'draft' ? 'veryfast' : 'medium',
        '-global_quality', gq,
        '-pix_fmt', 'nv12',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-movflags', '+faststart',
        '-t', totalDuration.toFixed(3),
        outputPath
      );
    } else {
      const crf = options.quality === 'high' ? '17' : options.quality === 'draft' ? '26' : '20';
      args.push(
        '-map', currentVideoLabel,
        '-map', finalAudioLabel,
        '-c:v', 'libx264',
        '-preset', options.quality === 'draft' ? 'ultrafast' : 'medium',
        '-crf', crf,
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-movflags', '+faststart',
        '-t', totalDuration.toFixed(3),
        outputPath
      );
    }
    return args;
  };

  const launchEncode = (useQsv, allowFallback = true) => {
    job.encoder = (format === 'mp4' || format === 'mov') ? (useQsv ? 'h264_qsv' : 'libx264') : format;
    broadcast({ type: 'export:progress', job });
    const proc = spawn(ENGINE_PATHS.ffmpeg, buildCodecArgs(useQsv), { windowsHide: true });
    let stderrLog = '';

    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderrLog += text;
      const mTime = text.match(/time=(\d+):(\d+):([0-9.]+)/);
      const mSpeed = text.match(/speed=\s*([0-9.]+x)/);
      if (mTime) {
        const sec = Number(mTime[1]) * 3600 + Number(mTime[2]) * 60 + Number(mTime[3]);
        job.currentTime = Number(sec.toFixed(2));
        job.percent = Math.min(99, Math.round((sec / totalDuration) * 100));
      }
      if (mSpeed) job.speed = mSpeed[1];
      broadcast({ type: 'export:progress', job });
    });

    proc.on('close', (code) => {
      // Seamless automatic fallback to libx264 if QSV ever rejects a stream configuration
      if (code !== 0 && useQsv && allowFallback) {
        job.percent = 0;
        job.speed = '0x';
        launchEncode(false, false);
        return;
      }
      if (assTempPath && fs.existsSync(assTempPath)) {
        fs.rmSync(assTempPath, { force: true });
      }
      if (code === 0 && fs.existsSync(outputPath)) {
        job.status = 'completed';
        job.percent = 100;
        job.sizeBytes = fs.statSync(outputPath).size;
        job.finishedAt = Date.now();
      } else {
        job.status = 'failed';
        job.error = stderrLog.slice(-1200);
        job.finishedAt = Date.now();
      }
      broadcast({ type: 'export:progress', job });
    });

    proc.on('error', (err) => {
      job.status = 'failed';
      job.error = err.message;
      job.finishedAt = Date.now();
      broadcast({ type: 'export:progress', job });
    });
  };

  if ((format === 'mp4' || format === 'mov') && options.hardwareAccel !== false) {
    detectHardwareEncoder()
      .then((hw) => launchEncode(hw === 'h264_qsv', true))
      .catch(() => launchEncode(false, false));
  } else {
    launchEncode(false, false);
  }

  return job;
}

function buildAudioClipFilters(clip, speed) {
  const chain = [];
  if (clip.reversed) chain.push('areverse');
  chain.push(...buildAtempoChain(speed));
  chain.push(`atrim=duration=${clip.duration.toFixed(3)}`, 'asetpts=PTS-STARTPTS');
  chain.push('aformat=sample_rates=48000:channel_layouts=stereo');

  if (clip.audio?.denoise) {
    chain.push('highpass=f=85', 'afftdn=nf=-25');
  }
  if (clip.audio?.voiceEnhance) {
    chain.push('equalizer=f=2800:width_type=o:width=1.5:g=3', 'acompressor=threshold=-18dB:ratio=3:attack=15:release=120');
  }
  const vol = Math.max(0, Math.min(2, Number(clip.audio?.volume ?? 100) / 100));
  if (Math.abs(vol - 1) > 0.01) {
    chain.push(`volume=${vol.toFixed(3)}`);
  }
  if (clip.audio?.fadeIn > 0.02) {
    chain.push(`afade=t=in:st=0:d=${Math.min(clip.duration / 2, clip.audio.fadeIn).toFixed(3)}`);
  }
  if (clip.audio?.fadeOut > 0.02) {
    const fd = Math.min(clip.duration / 2, clip.audio.fadeOut);
    chain.push(`afade=t=out:st=${Math.max(0, clip.duration - fd).toFixed(3)}:d=${fd.toFixed(3)}`);
  }
  const delayMs = Math.max(0, Math.round((clip.start || 0) * 1000));
  if (delayMs > 0) {
    chain.push(`adelay=${delayMs}|${delayMs}`);
  }
  return chain;
}

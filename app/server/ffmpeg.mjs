import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_PATHS, ensureDir } from './paths.mjs';

let cachedHwEncoder = null;

export function runProcess(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, {
      windowsHide: true,
      env: { ...process.env, ...(opts.env || {}) },
      cwd: opts.cwd,
    });
    let stdout = '';
    let stderr = '';
    if (proc.stdout) {
      proc.stdout.on('data', (d) => {
        const s = d.toString();
        stdout += s;
        if (opts.onStdout) opts.onStdout(s);
      });
    }
    if (proc.stderr) {
      proc.stderr.on('data', (d) => {
        const s = d.toString();
        stderr += s;
        if (opts.onStderr) opts.onStderr(s);
      });
    }
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0 || opts.allowNonZero) {
        resolve({ code, stdout, stderr });
      } else {
        reject(new Error(`${path.basename(bin)} exited with code ${code}:\n${stderr.slice(-1500)}`));
      }
    });
  });
}

export async function probeMedia(filePath) {
  const { stdout } = await runProcess(ENGINE_PATHS.ffprobe, [
    '-v', 'quiet',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  const info = JSON.parse(stdout);
  const videoStream = (info.streams || []).find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
  const audioStream = (info.streams || []).find((s) => s.codec_type === 'audio');
  const format = info.format || {};

  let fps = 30;
  if (videoStream?.r_frame_rate && videoStream.r_frame_rate.includes('/')) {
    const [num, den] = videoStream.r_frame_rate.split('/').map(Number);
    if (num > 0 && den > 0) fps = Math.round((num / den) * 100) / 100;
  }

  const ext = path.extname(filePath).toLowerCase();
  const isImageExt = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'].includes(ext);
  let mediaType = 'video';
  if (isImageExt && (!audioStream && (!format.duration || Number(format.duration) < 0.2 || ext !== '.gif'))) {
    mediaType = 'image';
  } else if (!videoStream && audioStream) {
    mediaType = 'audio';
  }

  const duration = mediaType === 'image'
    ? 5.0
    : Math.max(0.1, Number(format.duration || videoStream?.duration || audioStream?.duration || 0));

  return {
    type: mediaType,
    duration,
    width: videoStream?.width || 0,
    height: videoStream?.height || 0,
    fps: videoStream ? fps : 0,
    videoCodec: videoStream?.codec_name || null,
    audioCodec: audioStream?.codec_name || null,
    hasAudio: Boolean(audioStream),
    hasVideo: Boolean(videoStream),
    sampleRate: audioStream ? Number(audioStream.sample_rate || 48000) : 0,
    channels: audioStream ? Number(audioStream.channels || 2) : 0,
    bitrate: Number(format.bit_rate || 0),
    sizeBytes: Number(format.size || fs.statSync(filePath).size),
  };
}

export async function generateThumbnail(filePath, outPath, seekSec = 0.5) {
  ensureDir(path.dirname(outPath));
  await runProcess(ENGINE_PATHS.ffmpeg, [
    '-y',
    '-ss', String(Math.max(0, seekSec)),
    '-i', filePath,
    '-vframes', '1',
    '-vf', 'scale=320:-2:flags=fast_bilinear',
    '-q:v', '4',
    outPath,
  ]);
  return outPath;
}

export async function generateFilmstrip(filePath, outPath, duration, count = 10) {
  ensureDir(path.dirname(outPath));
  const safeCount = Math.max(1, Math.min(20, count));
  const interval = Math.max(0.1, duration / safeCount);
  const fpsExpr = `1/${interval.toFixed(4)}`;
  await runProcess(ENGINE_PATHS.ffmpeg, [
    '-y',
    '-i', filePath,
    '-vf', `fps=${fpsExpr},scale=160:90:force_original_aspect_ratio=increase,crop=160:90,tile=${safeCount}x1`,
    '-frames:v', '1',
    '-q:v', '5',
    outPath,
  ]);
  return outPath;
}

export async function generateWaveform(filePath, outJsonPath, bins = 240) {
  ensureDir(path.dirname(outJsonPath));
  return new Promise((resolve, reject) => {
    const proc = spawn(ENGINE_PATHS.ffmpeg, [
      '-v', 'error',
      '-i', filePath,
      '-ac', '1',
      '-ar', '4000',
      '-f', 'f32le',
      'pipe:1',
    ], { windowsHide: true });

    const chunks = [];
    proc.stdout.on('data', (c) => chunks.push(c));
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) {
        return reject(new Error(`Waveform extraction failed: ${stderr}`));
      }
      const buf = Buffer.concat(chunks);
      const sampleCount = Math.floor(buf.length / 4);
      if (sampleCount === 0) {
        const empty = { bins: new Array(bins).fill(0), sampleRate: 4000 };
        fs.writeFileSync(outJsonPath, JSON.stringify(empty));
        return resolve(empty);
      }
      const peaks = [];
      const samplesPerBin = Math.max(1, Math.floor(sampleCount / bins));
      let globalMax = 0.001;
      for (let b = 0; b < bins; b++) {
        const start = b * samplesPerBin;
        const end = Math.min(sampleCount, start + samplesPerBin);
        let maxAbs = 0;
        for (let i = start; i < end; i++) {
          const val = Math.abs(buf.readFloatLE(i * 4));
          if (val > maxAbs) maxAbs = val;
        }
        if (maxAbs > globalMax) globalMax = maxAbs;
        peaks.push(maxAbs);
      }
      const normalized = peaks.map((p) => Number((p / globalMax).toFixed(3)));
      const result = { bins: normalized, sampleRate: 4000 };
      fs.writeFileSync(outJsonPath, JSON.stringify(result));
      resolve(result);
    });
  });
}

export async function generateProxy(filePath, outPath, maxHeight = 720) {
  ensureDir(path.dirname(outPath));
  await runProcess(ENGINE_PATHS.ffmpeg, [
    '-y',
    '-i', filePath,
    '-vf', `scale=-2:'min(${maxHeight},ih)'`,
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-crf', '26',
    '-g', '15',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-movflags', '+faststart',
    outPath,
  ]);
  return outPath;
}

export async function detectSilences(filePath, { noiseDb = -32, minDuration = 0.45 } = {}) {
  const { stderr } = await runProcess(ENGINE_PATHS.ffmpeg, [
    '-i', filePath,
    '-af', `silencedetect=noise=${noiseDb}dB:d=${minDuration}`,
    '-f', 'null',
    '-',
  ], { allowNonZero: true });

  const silences = [];
  let currentStart = null;
  const lines = stderr.split(/\r?\n/);
  for (const line of lines) {
    const mStart = line.match(/silence_start:\s*([0-9.]+)/);
    if (mStart) {
      currentStart = parseFloat(mStart[1]);
    }
    const mEnd = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
    if (mEnd && currentStart !== null) {
      silences.push({
        start: Number(currentStart.toFixed(3)),
        end: Number(parseFloat(mEnd[1]).toFixed(3)),
        duration: Number(parseFloat(mEnd[2]).toFixed(3)),
      });
      currentStart = null;
    }
  }
  return silences;
}

export async function detectBeats(filePath, { minIntervalSec = 0.35, sensitivity = 1.45 } = {}) {
  return new Promise((resolve, reject) => {
    const sampleRate = 8000;
    const proc = spawn(ENGINE_PATHS.ffmpeg, [
      '-v', 'error',
      '-i', filePath,
      '-ac', '1',
      '-ar', String(sampleRate),
      '-f', 'f32le',
      'pipe:1',
    ], { windowsHide: true });

    const chunks = [];
    proc.stdout.on('data', (c) => chunks.push(c));
    proc.on('error', reject);
    proc.on('close', () => {
      const buf = Buffer.concat(chunks);
      const totalSamples = Math.floor(buf.length / 4);
      const hop = Math.floor(sampleRate * 0.02); // 20ms frames
      const energies = [];
      for (let i = 0; i + hop <= totalSamples; i += hop) {
        let sum = 0;
        for (let j = 0; j < hop; j++) {
          const s = buf.readFloatLE((i + j) * 4);
          sum += s * s;
        }
        energies.push(Math.sqrt(sum / hop));
      }
      const beats = [];
      const win = 25; // 500ms local energy average
      let lastBeatTime = -minIntervalSec;
      for (let i = 1; i < energies.length - 1; i++) {
        const start = Math.max(0, i - win);
        const end = Math.min(energies.length, i + win);
        let avg = 0;
        for (let k = start; k < end; k++) avg += energies[k];
        avg /= (end - start);
        const t = i * 0.02;
        if (
          energies[i] > avg * sensitivity &&
          energies[i] > 0.035 &&
          energies[i] >= energies[i - 1] &&
          energies[i] >= energies[i + 1] &&
          t - lastBeatTime >= minIntervalSec
        ) {
          beats.push({ time: Number(t.toFixed(3)), strength: Number(Math.min(1, energies[i] / (avg * 2.5)).toFixed(2)) });
          lastBeatTime = t;
        }
      }
      resolve(beats);
    });
  });
}

export async function detectHardwareEncoder() {
  if (cachedHwEncoder) return cachedHwEncoder;
  try {
    const { code } = await runProcess(ENGINE_PATHS.ffmpeg, [
      '-f', 'lavfi', '-i', 'color=c=black:s=128x128:d=0.1',
      '-c:v', 'h264_qsv',
      '-f', 'null', '-',
    ], { allowNonZero: true });
    cachedHwEncoder = code === 0 ? 'h264_qsv' : 'libx264';
  } catch {
    cachedHwEncoder = 'libx264';
  }
  return cachedHwEncoder;
}

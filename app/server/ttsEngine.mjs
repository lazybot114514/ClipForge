import fs from 'node:fs';
import path from 'node:path';
import { runProcess } from './ffmpeg.mjs';
import { ENGINE_PATHS, ensureDir, loadConfig } from './paths.mjs';

const httpFetch = (...args) => (globalThis.__clipforgeNetFetch || globalThis.fetch)(...args);

export const DEFAULT_SF_TTS_BASE = 'https://api.siliconflow.cn/v1';
export const DEFAULT_SF_TTS_MODEL = 'FunAudioLLM/CosyVoice2-0.5B';

export const SILICONFLOW_PRESET_VOICES = [
  { id: `${DEFAULT_SF_TTS_MODEL}:claire`, name: '温柔女声 · Claire', gender: '女', style: '温柔自然 / 日常口播', provider: 'siliconflow' },
  { id: `${DEFAULT_SF_TTS_MODEL}:alex`, name: '沉稳男声 · Alex', gender: '男', style: '沉稳大气 / 知识解说', provider: 'siliconflow' },
  { id: `${DEFAULT_SF_TTS_MODEL}:anna`, name: '沉稳女声 · Anna', gender: '女', style: '知性清晰 / 教程资讯', provider: 'siliconflow' },
  { id: `${DEFAULT_SF_TTS_MODEL}:charles`, name: '磁性男声 · Charles', gender: '男', style: '低沉磁性 / 纪录片', provider: 'siliconflow' },
  { id: `${DEFAULT_SF_TTS_MODEL}:bella`, name: '激情女声 · Bella', gender: '女', style: '活力感染力 / 种草推荐', provider: 'siliconflow' },
  { id: `${DEFAULT_SF_TTS_MODEL}:david`, name: '欢快男声 · David', gender: '男', style: '轻快幽默 / Vlog 吐槽', provider: 'siliconflow' },
  { id: `${DEFAULT_SF_TTS_MODEL}:diana`, name: '欢快女声 · Diana', gender: '女', style: '元气甜美 / 短视频', provider: 'siliconflow' },
  { id: `${DEFAULT_SF_TTS_MODEL}:benjamin`, name: '低沉男声 · Benjamin', gender: '男', style: '厚重叙事 / 电影旁白', provider: 'siliconflow' },
];

export const LOCAL_OFFLINE_VOICES = [
  { id: 'local:zh-default', name: '本机离线语音 (免 Key)', gender: '系统', style: 'Windows 离线保底 / 无需联网', provider: 'local' },
];

function getTtsConfig(cfg = loadConfig()) {
  const tts = cfg.tts || {};
  return {
    provider: tts.provider || 'siliconflow',
    baseUrl: (tts.baseUrl || DEFAULT_SF_TTS_BASE).replace(/\/+$/, ''),
    apiKey: String(tts.apiKey || '').trim(),
    model: tts.model || DEFAULT_SF_TTS_MODEL,
    defaultVoice: tts.defaultVoice || SILICONFLOW_PRESET_VOICES[0].id,
    speed: Number.isFinite(Number(tts.speed)) ? Number(tts.speed) : 1.0,
    gain: Number.isFinite(Number(tts.gain)) ? Number(tts.gain) : 0,
  };
}

export async function listCustomSiliconFlowVoices(cfg = loadConfig()) {
  const tts = getTtsConfig(cfg);
  if (!tts.apiKey) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await httpFetch(`${tts.baseUrl}/audio/voice/list`, {
      headers: { Authorization: `Bearer ${tts.apiKey}` },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.result) ? data.result : [];
    return list
      .filter((v) => v && v.uri)
      .map((v) => ({
        id: v.uri,
        uri: v.uri,
        name: v.customName || '自定义音色',
        customName: v.customName || '自定义音色',
        model: v.model || tts.model,
        text: v.text || '',
        gender: '克隆',
        style: '我的专属复刻音色',
        provider: 'siliconflow',
        isCustom: true,
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function listAllVoices(cfg = loadConfig()) {
  const tts = getTtsConfig(cfg);
  const custom = await listCustomSiliconFlowVoices(cfg);
  return {
    hasSiliconFlowKey: Boolean(tts.apiKey),
    model: tts.model,
    defaultVoice: tts.defaultVoice,
    custom,
    presets: SILICONFLOW_PRESET_VOICES,
    local: LOCAL_OFFLINE_VOICES,
  };
}

async function synthesizeLocalWindowsSapi({ text, speed = 1.0, outPath }) {
  ensureDir(path.dirname(outPath));
  const rawPath = `${outPath}.sapi.wav`;
  // Map speed 0.5..2.0 -> SAPI Rate -5..5
  const rate = Math.max(-8, Math.min(8, Math.round((Number(speed || 1) - 1) * 6)));
  const b64Text = Buffer.from(text, 'utf8').toString('base64');
  const b64Out = Buffer.from(rawPath, 'utf8').toString('base64');
  const psScript = [
    'Add-Type -AssemblyName System.Speech;',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
    `$s.Rate = ${rate};`,
    `$txt = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64Text}'));`,
    `$out = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64Out}'));`,
    '$zh = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like "zh*" } | Select-Object -First 1;',
    'if ($zh) { $s.SelectVoice($zh.VoiceInfo.Name) }',
    '$s.SetOutputToWaveFile($out);',
    '$s.Speak($txt);',
    '$s.Dispose();',
  ].join(' ');

  await runProcess('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript]);
  if (!fs.existsSync(rawPath) || fs.statSync(rawPath).size < 200) {
    throw new Error('Windows 离线语音合成失败，请检查系统语音组件');
  }
  try {
    await runProcess(ENGINE_PATHS.ffmpeg, [
      '-y', '-i', rawPath,
      '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le',
      outPath,
    ]);
  } finally {
    fs.rmSync(rawPath, { force: true });
  }
  return outPath;
}

async function synthesizeSiliconFlow({ text, voice, speed = 1.0, gain = 0, model, cfg, outPath }) {
  const tts = getTtsConfig(cfg);
  if (!tts.apiKey) {
    throw new Error('尚未配置硅基流动 API Key，请在「AI 接入 / 语音设置」中填写，或切换为「本机离线语音」');
  }
  const chosenModel = model || tts.model || DEFAULT_SF_TTS_MODEL;
  const chosenVoice = voice || tts.defaultVoice || SILICONFLOW_PRESET_VOICES[0].id;
  const safeSpeed = Math.max(0.25, Math.min(4.0, Number(speed || 1.0)));
  const safeGain = Math.max(-10, Math.min(10, Number(gain || 0)));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  let rawBuf;
  try {
    const res = await httpFetch(`${tts.baseUrl}/audio/speech`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tts.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: chosenModel,
        input: text,
        voice: chosenVoice,
        response_format: 'wav',
        sample_rate: 44100,
        speed: safeSpeed,
        gain: safeGain,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let msg = errText.slice(0, 220);
      try {
        const j = JSON.parse(errText);
        if (j?.message) msg = j.message;
      } catch { /* ignore */ }
      throw new Error(`硅基流动语音合成失败 (HTTP ${res.status}): ${msg}`);
    }
    rawBuf = Buffer.from(await res.arrayBuffer());
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('硅基流动语音合成超时，请缩短单段文案或检查网络');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  if (!rawBuf || rawBuf.length < 200) {
    throw new Error('硅基流动返回了空的音频数据');
  }

  ensureDir(path.dirname(outPath));
  const rawPath = `${outPath}.sf.wav`;
  fs.writeFileSync(rawPath, rawBuf);
  try {
    await runProcess(ENGINE_PATHS.ffmpeg, [
      '-y', '-i', rawPath,
      '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le',
      outPath,
    ]);
  } finally {
    fs.rmSync(rawPath, { force: true });
  }
  return outPath;
}

export async function synthesizeSpeech({
  text,
  voice,
  speed = 1.0,
  gain = 0,
  model,
  cfg = loadConfig(),
  outPath,
}) {
  const cleanText = String(text || '').replace(/\r?\n+/g, '，').replace(/\s+/g, ' ').trim();
  if (!cleanText) {
    throw new Error('请输入要朗读的文字内容');
  }
  const tts = getTtsConfig(cfg);
  const chosenVoice = String(voice || tts.defaultVoice || '').trim();
  const useLocal = chosenVoice.startsWith('local:') || (!tts.apiKey && !chosenVoice.startsWith('speech:'));

  if (useLocal) {
    await synthesizeLocalWindowsSapi({ text: cleanText, speed, outPath });
    return {
      wavPath: outPath,
      providerUsed: 'local',
      voiceUsed: 'local:zh-default',
      modelUsed: 'Windows-SAPI',
    };
  }

  await synthesizeSiliconFlow({
    text: cleanText,
    voice: chosenVoice || SILICONFLOW_PRESET_VOICES[0].id,
    speed,
    gain,
    model,
    cfg,
    outPath,
  });
  return {
    wavPath: outPath,
    providerUsed: 'siliconflow',
    voiceUsed: chosenVoice || SILICONFLOW_PRESET_VOICES[0].id,
    modelUsed: model || tts.model || DEFAULT_SF_TTS_MODEL,
  };
}

export async function cloneSiliconFlowVoice({
  audioFilePath,
  customName,
  referenceText,
  cfg = loadConfig(),
}) {
  const tts = getTtsConfig(cfg);
  if (!tts.apiKey) {
    throw new Error('请先配置硅基流动 API Key 后再使用声音克隆');
  }
  const safeName = String(customName || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  if (!safeName) {
    throw new Error('音色英文标识不能为空（仅支持字母、数字、下划线或连字符，例如 my_voice_1）');
  }
  const refText = String(referenceText || '').trim();
  if (!refText) {
    throw new Error('请填写参考音频里实际说出的文字内容（用于对齐克隆精度）');
  }
  if (!audioFilePath || !fs.existsSync(audioFilePath)) {
    throw new Error('参考音频文件不存在');
  }

  // Normalize reference audio to <=28s 24kHz mono PCM WAV so SiliconFlow accepts any MP3/M4A/MP4/WAV cleanly
  const normPath = `${audioFilePath}.clone24k.wav`;
  await runProcess(ENGINE_PATHS.ffmpeg, [
    '-y', '-i', audioFilePath,
    '-vn', '-t', '28', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le',
    normPath,
  ]);

  let b64;
  try {
    b64 = fs.readFileSync(normPath).toString('base64');
  } finally {
    fs.rmSync(normPath, { force: true });
  }

  const res = await httpFetch(`${tts.baseUrl}/uploads/audio/voice`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tts.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: tts.model || DEFAULT_SF_TTS_MODEL,
      customName: safeName,
      text: refText,
      audio: `data:audio/wav;base64,${b64}`,
    }),
  });

  const bodyText = await res.text();
  let data = {};
  try { data = JSON.parse(bodyText); } catch { /* ignore */ }
  if (!res.ok || !data?.uri) {
    throw new Error(`克隆音色失败 (HTTP ${res.status}): ${data?.message || bodyText.slice(0, 200)}`);
  }

  return {
    id: data.uri,
    uri: data.uri,
    name: safeName,
    customName: safeName,
    model: tts.model || DEFAULT_SF_TTS_MODEL,
    text: refText,
    gender: '克隆',
    style: '我的专属复刻音色',
    provider: 'siliconflow',
    isCustom: true,
  };
}

export async function deleteSiliconFlowVoice({ uri, cfg = loadConfig() }) {
  const tts = getTtsConfig(cfg);
  if (!tts.apiKey) throw new Error('未配置硅基流动 API Key');
  if (!uri) throw new Error('缺少音色 URI');
  const res = await httpFetch(`${tts.baseUrl}/audio/voice/deletions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tts.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ uri }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`删除音色失败 (HTTP ${res.status}): ${errText.slice(0, 180)}`);
  }
  return { ok: true, uri };
}

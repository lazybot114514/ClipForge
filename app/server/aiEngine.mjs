import { loadConfig } from './paths.mjs';
import { ASPECT_PRESETS, COLOR_PRESETS, computeProjectDuration } from './projectStore.mjs';

export function buildCompactContext(project) {
  return {
    projectId: project.id,
    name: project.name,
    duration: computeProjectDuration(project),
    settings: {
      aspectRatio: project.settings.aspectRatio,
      width: project.settings.width,
      height: project.settings.height,
      fps: project.settings.fps,
      autoDucking: project.settings.autoDucking?.enabled || false,
    },
    media: (project.media || []).map((m) => ({
      id: m.id,
      name: m.name,
      type: m.type,
      duration: Number((m.duration || 0).toFixed(2)),
      resolution: m.width ? `${m.width}x${m.height}` : null,
      hasAudio: m.hasAudio,
    })),
    tracks: (project.tracks || []).map((t) => ({
      id: t.id,
      name: t.name,
      type: t.type,
      role: t.role,
      muted: t.muted,
      hidden: t.hidden,
      clips: (t.clips || []).map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        mediaId: c.mediaId,
        start: Number(c.start.toFixed(2)),
        end: Number((c.start + c.duration).toFixed(2)),
        duration: Number(c.duration.toFixed(2)),
        speed: c.speed,
        colorPreset: c.color?.preset || 'none',
        transitionIn: c.transitionIn?.type !== 'none' ? c.transitionIn : null,
        text: c.type === 'text' ? c.text?.content : undefined,
      })),
    })),
    markers: project.markers || [],
  };
}

export function getOpenAIToolsSchema() {
  return {
    schemaVersion: 'clipforge.ai.tools.v1',
    description: 'ClipForge AI-Native NLE Action Schema — compatible with OpenAI GPT Function Calling, Gemini Tools, Claude Tools, and Antigravity MCP.',
    endpoint: 'POST http://127.0.0.1:3210/api/projects/{projectId}/actions',
    availableActionTypes: [
      { type: 'set_aspect_ratio', params: { aspectRatio: Object.keys(ASPECT_PRESETS) } },
      { type: 'add_track', params: { trackType: ['video', 'audio', 'text'], name: 'string', role: ['dialogue', 'music', 'overlay', 'subtitle'] } },
      { type: 'add_clip', params: { mediaId: 'string', trackId: 'string?', start: 'number?', duration: 'number?' } },
      { type: 'split_clip', params: { clipId: 'string', time: 'number (timeline seconds)' } },
      { type: 'delete_clip', params: { clipId: 'string' } },
      { type: 'ripple_delete', params: { clipId: 'string', rippleSubtitles: 'boolean?' } },
      { type: 'move_clip', params: { clipId: 'string', start: 'number', targetTrackId: 'string?' } },
      { type: 'trim_clip', params: { clipId: 'string', start: 'number?', duration: 'number?', sourceStart: 'number?' } },
      { type: 'set_speed', params: { clipId: 'string | "all"', speed: 'number (0.25..8)' } },
      { type: 'set_color', params: { clipId: 'string | "all"', preset: Object.keys(COLOR_PRESETS), values: 'object?' } },
      { type: 'set_transform', params: { clipId: 'string | "all"', transform: '{ x, y, scale, rotation, opacity, flipH, flipV }' } },
      { type: 'set_chroma_key', params: { clipId: 'string', chromaKey: '{ enabled, color, similarity, smoothness }' } },
      { type: 'set_audio', params: { clipId: 'string | "all"', audio: '{ volume, muted, fadeIn, fadeOut, denoise, voiceEnhance }' } },
      { type: 'add_transition', params: { clipId: 'string? (omit for all)', transitionType: ['dissolve', 'fadeblack', 'fadewhite', 'slideleft', 'slideright', 'zoom'], duration: 'number' } },
      { type: 'add_keyframe', params: { clipId: 'string', property: ['scale', 'x', 'y', 'rotation', 'opacity', 'volume'], time: 'number (relative to clip start)', value: 'number', easing: ['linear', 'easeInOut', 'easeOut'] } },
      { type: 'add_subtitle', params: { content: 'string', start: 'number', duration: 'number', style: '{ fontSize, color, strokeColor, strokeWidth, yPercent, animation }' } },
      { type: 'style_all_subtitles', params: { style: '{ fontFamily, fontSize, color, strokeColor, strokeWidth, bgOpacity, yPercent, animation }' } },
      { type: 'enable_ducking', params: { enabled: 'boolean', duckAmountDb: 'number?' } },
      { type: 'add_marker', params: { time: 'number', label: 'string', color: 'string?' } },
      { type: 'freeze_frame', params: { clipId: 'string', duration: 'number' } },
    ],
    openaiFunctionTool: {
      type: 'function',
      function: {
        name: 'clipforge_execute_actions',
        description: 'Execute one or more declarative video editing actions on the active ClipForge timeline. Changes sync live to the editor UI and support single-step Undo.',
        parameters: {
          type: 'object',
          properties: {
            actions: {
              type: 'array',
              description: 'Ordered list of ClipForge timeline actions to execute.',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string' },
                },
                required: ['type'],
                additionalProperties: true,
              },
            },
          },
          required: ['actions'],
        },
      },
    },
  };
}

/**
 * Deterministic Zero-API Offline Chinese/English NLE Command Parser
 * Handles 25+ real high-frequency editing requests instantly without needing any API key.
 */
export function parseLocalCommand(prompt, project, selectedClipId = null, playhead = 0) {
  const text = (prompt || '').trim();
  const lower = text.toLowerCase();
  const actions = [];
  const asyncTasks = [];
  const notes = [];

  const targetClip = selectedClipId || findPrimaryVideoClipId(project);

  // 1. Aspect Ratio
  if (/9\s*[:：]\s*16|抖音|竖屏|reels|shorts/i.test(text)) {
    actions.push({ type: 'set_aspect_ratio', aspectRatio: '9:16' });
  } else if (/16\s*[:：]\s*9|横屏|youtube|b站|横版/i.test(text)) {
    actions.push({ type: 'set_aspect_ratio', aspectRatio: '16:9' });
  } else if (/3\s*[:：]\s*4|小红书/i.test(text)) {
    actions.push({ type: 'set_aspect_ratio', aspectRatio: '3:4' });
  } else if (/1\s*[:：]\s*1|方形|正方/i.test(text)) {
    actions.push({ type: 'set_aspect_ratio', aspectRatio: '1:1' });
  } else if (/21\s*[:：]\s*9|宽银幕|电影比例/i.test(text)) {
    actions.push({ type: 'set_aspect_ratio', aspectRatio: '21:9' });
  }

  // 2. Color Grading Presets
  if (/青橙|电影感|电影调色|teal/i.test(text)) {
    actions.push({ type: 'set_color', clipId: /所有|全部|全局/.test(text) ? 'all' : (targetClip || 'all'), preset: 'tealOrange' });
  } else if (/柯达|暖色|复古|胶片|warm|kodak/i.test(text)) {
    actions.push({ type: 'set_color', clipId: /所有|全部|全局/.test(text) ? 'all' : (targetClip || 'all'), preset: 'kodakWarm' });
  } else if (/冷调|北欧|清冷|cool/i.test(text)) {
    actions.push({ type: 'set_color', clipId: /所有|全部|全局/.test(text) ? 'all' : (targetClip || 'all'), preset: 'nordicCool' });
  } else if (/黑白|默片|noir|b&w/i.test(text)) {
    actions.push({ type: 'set_color', clipId: /所有|全部|全局/.test(text) ? 'all' : (targetClip || 'all'), preset: 'noir' });
  } else if (/通透|口播|提亮|vlog/i.test(text)) {
    actions.push({ type: 'set_color', clipId: /所有|全部|全局/.test(text) ? 'all' : (targetClip || 'all'), preset: 'vividVlog' });
  } else if (/赛博|霓虹|夜景|cyber/i.test(text)) {
    actions.push({ type: 'set_color', clipId: /所有|全部|全局/.test(text) ? 'all' : (targetClip || 'all'), preset: 'cyberNight' });
  } else if (/还原颜色|重置调色|原片/.test(text)) {
    actions.push({ type: 'set_color', clipId: targetClip || 'all', preset: 'none' });
  }

  // 3. Speed
  const speedMatch = text.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:倍速?|x)/i);
  if (speedMatch && /变速|加速|减速|慢动作|倍|speed/i.test(text)) {
    const sp = Math.max(0.25, Math.min(8, parseFloat(speedMatch[1])));
    actions.push({ type: 'set_speed', clipId: /所有|全部/.test(text) ? 'all' : (targetClip || 'all'), speed: sp });
  } else if (/慢动作/.test(text)) {
    actions.push({ type: 'set_speed', clipId: targetClip || 'all', speed: 0.5 });
  }

  // 4. Transitions
  if (/转场|叠化|淡入|闪黑|推拉|dissolve|fade/i.test(text)) {
    let trType = 'dissolve';
    if (/闪黑|黑场|fadeblack/i.test(text)) trType = 'fadeblack';
    else if (/闪白|白场|fadewhite/i.test(text)) trType = 'fadewhite';
    else if (/左推|向左|slideleft/i.test(text)) trType = 'slideleft';
    else if (/右推|向右|slideright/i.test(text)) trType = 'slideright';
    else if (/缩放|zoom/i.test(text)) trType = 'zoom';
    const durM = text.match(/([0-9]+(?:\.[0-9]+)?)\s*秒/);
    actions.push({
      type: 'add_transition',
      clipId: /所有|全部|批量|接缝/.test(text) ? undefined : (selectedClipId || undefined),
      transitionType: trType,
      duration: durM ? parseFloat(durM[1]) : 0.5,
    });
  }

  // 5. Auto-Ducking & Audio Enhancement
  if (/闪避|压低bgm|自动压低|duck/i.test(text)) {
    const disable = /关闭|取消|关掉/.test(text);
    actions.push({ type: 'enable_ducking', enabled: !disable });
  }
  if (/降噪|去噪|denoise/i.test(text)) {
    actions.push({ type: 'set_audio', clipId: targetClip || 'all', audio: { denoise: !/关闭|取消/.test(text) } });
  }
  if (/人声增强|声音更有磁性|美化人声/.test(text)) {
    actions.push({ type: 'set_audio', clipId: targetClip || 'all', audio: { voiceEnhance: true } });
  }
  if (/静音|mute/i.test(text) && !/去静音|去气口|气口|silence/i.test(text)) {
    actions.push({ type: 'set_audio', clipId: targetClip || 'all', audio: { muted: !/取消/.test(text) } });
  }

  // 6. Subtitles styling & adding
  if (/字幕/.test(text) && /黄字|黄色|白色|大一点|小一点|描边|无背景|弹出|渐显|统一|改成/.test(text)) {
    const style = {};
    if (/黄/.test(text)) style.color = '#FACC15';
    else if (/白/.test(text)) style.color = '#FFFFFF';
    else if (/红/.test(text)) style.color = '#F87171';
    else if (/黑边|黑描边/.test(text)) { style.strokeColor = '#000000'; style.strokeWidth = 4; }
    if (/大一点|加大/.test(text)) style.fontSize = 60;
    if (/小一点|缩小/.test(text)) style.fontSize = 38;
    if (/无背景|去掉背景/.test(text)) style.bgOpacity = 0;
    if (/弹出|pop/i.test(text)) style.animation = 'pop';
    else if (/上滑|slide/i.test(text)) style.animation = 'slideup';
    if (Object.keys(style).length > 0) {
      actions.push({ type: 'style_all_subtitles', style });
    }
  }
  const addSubMatch = text.match(/(?:加|添加|插入)字幕[：:\s「“"']([^」”"']+)[」”"']?/);
  if (addSubMatch) {
    actions.push({
      type: 'add_subtitle',
      content: addSubMatch[1].trim(),
      start: playhead,
      duration: 3,
    });
  }

  // 7. Split / Freeze / Chroma Key / Zoom Keyframe
  if (/分割|切开|剪一刀|split/i.test(text) && targetClip) {
    actions.push({ type: 'split_clip', clipId: targetClip, time: playhead });
  }
  if (/定格|freeze/i.test(text) && targetClip) {
    actions.push({ type: 'freeze_frame', clipId: targetClip, duration: 2 });
  }
  if (/绿幕|抠像|chroma/i.test(text) && targetClip) {
    actions.push({ type: 'set_chroma_key', clipId: targetClip, chromaKey: { enabled: !/关闭|取消/.test(text), color: '#00ff00', similarity: 30, smoothness: 12 } });
  }
  if (/推进|缓慢放大|推镜|zoom\s*in/i.test(text) && targetClip) {
    const clipObj = findClipObj(project, targetClip);
    if (clipObj) {
      actions.push({ type: 'add_keyframe', clipId: targetClip, property: 'scale', time: 0, value: 100, easing: 'easeInOut' });
      actions.push({ type: 'add_keyframe', clipId: targetClip, property: 'scale', time: clipObj.duration, value: 118, easing: 'easeInOut' });
    }
  }

  // 8. Async Heavy Tasks: Auto-Silence Cut, Whisper Auto-Captions, Beat Markers, Export
  if (/去静音|去气口|剪气口|删静音|remove\s*silence/i.test(text)) {
    asyncTasks.push({ task: 'remove_silences', clipId: targetClip });
    notes.push('已触发 FFmpeg 音频能量静音检测并自动切口');
  }
  if (/识别字幕|生成字幕|语音转字幕|自动字幕|whisper|caption/i.test(text)) {
    asyncTasks.push({ task: 'auto_captions', clipId: targetClip });
    notes.push('已触发本地 Whisper 语音识别并自动上字幕轨');
  }
  if (/踩点|节拍|卡点|beat/i.test(text)) {
    asyncTasks.push({ task: 'detect_beats', clipId: targetClip });
    notes.push('已触发音频节拍分析并自动打点');
  }
  if (/导出|渲染|export/i.test(text) && !/srt/i.test(lower)) {
    const fmt = /gif/i.test(lower) ? 'gif' : /mp3/i.test(lower) ? 'mp3' : /webm/i.test(lower) ? 'webm' : 'mp4';
    const res = /4k/i.test(lower) ? '4k' : /720/i.test(lower) ? '720p' : '1080p';
    asyncTasks.push({ task: 'export_video', format: fmt, resolution: res });
    notes.push(`已启动 ${res} ${fmt.toUpperCase()} 导出至 D 盘`);
  }

  return { actions, asyncTasks, notes, source: 'local-engine' };
}

/**
 * Calls configured external LLM (OpenAI GPT, Gemini, DeepSeek, Ollama, Custom OpenAI-compatible)
 * to translate complex multi-step user instructions into ClipForge declarative JSON actions.
 */
export async function planWithExternalLLM(prompt, project, selectedClipId = null, playhead = 0) {
  const cfg = loadConfig();
  const ai = cfg.ai || {};
  if (!ai.provider || ai.provider === 'local' || (!ai.apiKey && ai.provider !== 'ollama')) {
    return null;
  }

  const context = buildCompactContext(project);
  const schema = getOpenAIToolsSchema();
  const systemPrompt = [
    'You are ClipForge AI Director, an expert video editor controlling a non-linear timeline via structured JSON actions.',
    'Return ONLY a valid JSON object matching: { "summary": "brief Chinese explanation", "actions": [...], "asyncTasks": [...] }.',
    'Available action types and parameters:',
    JSON.stringify(schema.availableActionTypes),
    'Available asyncTasks: { "task": "remove_silences" | "auto_captions" | "detect_beats" | "export_video", "clipId": "optional" }.',
    `Selected clipId: ${selectedClipId || 'none'}. Current playhead: ${playhead.toFixed(2)}s.`,
    'Current project state:',
    JSON.stringify(context),
  ].join('\n');

  const baseUrl = (ai.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const url = `${baseUrl}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (ai.apiKey) headers.Authorization = `Bearer ${ai.apiKey}`;

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: ai.model || 'gpt-4o-mini',
      temperature: 0.15,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`LLM API (${resp.status}): ${errText.slice(0, 300)}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content || '{}';
  const cleaned = content.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
  const parsed = JSON.parse(cleaned);
  return {
    summary: parsed.summary || 'AI 已生成剪辑方案',
    actions: Array.isArray(parsed.actions) ? parsed.actions : [],
    asyncTasks: Array.isArray(parsed.asyncTasks) ? parsed.asyncTasks : [],
    source: `${ai.provider}:${ai.model}`,
  };
}

function findPrimaryVideoClipId(project) {
  for (const t of project.tracks || []) {
    if (t.type === 'video' && t.clips?.length > 0) return t.clips[0].id;
  }
  for (const t of project.tracks || []) {
    if (t.clips?.length > 0) return t.clips[0].id;
  }
  return null;
}

function findClipObj(project, clipId) {
  for (const t of project.tracks || []) {
    const c = t.clips?.find((x) => x.id === clipId);
    if (c) return c;
  }
  return null;
}

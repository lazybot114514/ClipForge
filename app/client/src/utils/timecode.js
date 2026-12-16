export function formatTimecode(seconds = 0, fps = 30) {
  const safe = Math.max(0, Number(seconds) || 0);
  const totalFrames = Math.floor(safe * fps + 0.0001);
  const frames = totalFrames % fps;
  const totalSec = Math.floor(totalFrames / fps);
  const secs = totalSec % 60;
  const mins = Math.floor(totalSec / 60) % 60;
  const hrs = Math.floor(totalSec / 3600);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

export function formatShortTime(seconds = 0) {
  const safe = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes = 0) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(val >= 100 ? 0 : val >= 10 ? 1 : 2)} ${units[i]}`;
}

export function interpolateKeyframes(keyframes, prop, localTime, fallbackValue) {
  const list = keyframes?.[prop];
  if (!Array.isArray(list) || list.length === 0) return fallbackValue;
  if (list.length === 1 || localTime <= list[0].time) return list[0].value;
  if (localTime >= list[list.length - 1].time) return list[list.length - 1].value;

  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i];
    const b = list[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      let t = (localTime - a.time) / span;
      const easing = b.easing || 'easeInOut';
      if (easing === 'easeInOut') {
        t = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      } else if (easing === 'easeOut') {
        t = 1 - Math.pow(1 - t, 3);
      } else if (easing === 'easeIn') {
        t = t * t * t;
      }
      return a.value + (b.value - a.value) * t;
    }
  }
  return fallbackValue;
}

export async function apiRequest(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = isFormData ? {} : { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const resp = await fetch(url, {
    ...options,
    headers,
    body: isFormData ? options.body : (options.body !== undefined ? JSON.stringify(options.body) : undefined),
  });
  const text = await resp.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!resp.ok) {
    throw new Error(data?.error || `请求失败 (${resp.status})`);
  }
  return data;
}

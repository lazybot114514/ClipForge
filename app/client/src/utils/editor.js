// Shared decisions for the toolbar, keyboard and clip gestures.
export const ASPECTS = [['16:9', '横屏'], ['9:16', '竖屏'], ['1:1', '方形'], ['3:4', '竖版'], ['21:9', '宽银幕']];

export function durationOf(project) {
  let end = 0;
  for (const track of project?.tracks || []) {
    for (const c of track.clips) end = Math.max(end, c.start + c.duration);
  }
  return Math.round(end * 1000) / 1000;
}

export function findSelection(project, id) {
  if (id) for (const track of project?.tracks || []) {
    const clip = track.clips.find(c => c.id === id);
    if (clip) return { track, clip };
  }
  return {};
}

export function canReceive(track, type) {
  return track && !track.locked && track.type === (type === 'image' ? 'video' : type);
}

export function targetTrack(project, type) {
  const match = project?.tracks.filter(t => canReceive(t, type)) || [];
  return match.find(t => type === 'audio' ? t.role === 'music' : t.id === 'track_v1') || match[0];
}

export const inside = (clip, time) => time > clip.start + .08 && time < clip.start + clip.duration - .08;

export function splitTarget(project, selectedId, time) {
  if (selectedId) {
    const { track, clip } = findSelection(project, selectedId);
    return clip && !track.locked && inside(clip, time) ? clip : null;
  }
  const tracks = project?.tracks || [];
  const main = tracks.find(t => t.id === 'track_v1');
  for (const track of [main, ...tracks]) {
    if (!track || track.locked) continue;
    const hit = track.clips.find(c => inside(c, time));
    if (hit) return hit;
  }
  return null;
}

export function runEdit(state, action, forceRipple = false) {
  const { project, selectedClipId, playhead, executeActions, pushToast, selectClip } = state;
  if (!project || state.busyMessage) return;
  const { track, clip } = findSelection(project, selectedClipId);
  if (action === 'marker') return executeActions([{ type: 'add_marker', time: playhead, label: '标记' }]);
  if (track?.locked) return pushToast('这条轨道已锁定，请先解锁');
  if (action === 'split') {
    const target = splitTarget(project, selectedClipId, playhead);
    if (!target) return pushToast('请把播放头移到要分割的片段内部');
    return executeActions([{ type: 'split_clip', clipId: target.id, time: playhead }]);
  }
  if (!clip) return;
  if (action === 'delete') {
    const type = forceRipple || state.rippleMode ? 'ripple_delete' : 'delete_clip';
    return executeActions([{ type, clipId: clip.id }]).then(result => { if (result) selectClip(null); });
  }
  if (action === 'duplicate') {
    return executeActions([{
      type: 'add_clip', mediaId: clip.mediaId, trackId: track.id, clipType: clip.type,
      name: clip.name + ' 副本', start: clip.start + clip.duration, duration: clip.duration,
      sourceStart: clip.sourceStart, text: clip.type === 'text' ? clip.text?.content : undefined,
    }]);
  }
}

export function togglePlayback(state) {
  if (state.isPlaying) return state.setIsPlaying(false);
  const length = durationOf(state.project);
  if (!length) return state.pushToast('先将素材添加到时间线');
  if (state.playhead >= length - .0001) state.setPlayhead(0);
  state.setIsPlaying(true);
}

export function stepFrame(state, direction, seconds = false) {
  state.setIsPlaying(false);
  const step = seconds ? 1 : 1 / (state.project?.settings?.fps || 30);
  const time = state.playhead + direction * step;
  state.setPlayhead(direction > 0 ? Math.min(durationOf(state.project) || Infinity, time) : time);
}

export async function appendMedia(state, media, track = targetTrack(state.project, media.type), start) {
  if (!canReceive(track, media.type)) return state.pushToast('请选择能放入该素材的未锁定轨道');
  const ids = new Set(track.clips.map(c => c.id));
  const res = await state.executeActions([{ type: 'add_clip', mediaId: media.id, trackId: track.id, start }]);
  const added = res?.project.tracks.find(t => t.id === track.id)?.clips.find(c => !ids.has(c.id));
  if (added) {
    state.selectClip(added.id);
    state.setIsPlaying(false);
    state.setPlayhead(added.start);
  }
}

export function selectNewCaption(state) {
  const { project, playhead } = state;
  const track = project?.tracks.find(t => t.type === 'text');
  if (track?.locked) return state.pushToast('字幕轨道已锁定，请先解锁');
  const ids = new Set(track?.clips.map(c => c.id));
  state.setIsPlaying(false);
  return state.executeActions([{ type: 'add_subtitle', content: '输入字幕', start: playhead, duration: 3 }]).then(result => {
    const added = result?.project.tracks.find(t => t.type === 'text')?.clips.find(c => !ids.has(c.id));
    if (!added) return;
    state.selectClip(added.id);
    state.setPlayhead(added.start + .2);
    requestAnimationFrame(() => document.querySelector('[data-caption-input]')?.select());
  });
}

export function dragPointer(event, move, end = () => {}) {
  const cleanup = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    window.removeEventListener('blur', finish);
  };
  const finish = e => { cleanup(); end(e); };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  window.addEventListener('blur', finish);
}

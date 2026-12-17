import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AudioLines, Bookmark, Captions, ChevronDown, Copy, Diamond, Eye, EyeOff, Film, FoldHorizontal, GalleryHorizontal,
  Image, Lock, LockOpen, Magnet, Minus, MousePointer2, Music2, Plus, Redo2, Scissors, SplitSquareHorizontal,
  Trash2, Undo2, Volume2, VolumeX,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore.js';
import { formatShortTime, formatTimecode } from '../utils/timecode.js';
import { appendMedia, durationOf, findSelection, inside, runEdit, splitTarget } from '../utils/editor.js';
import { IconButton, Menu, MenuItem } from './Controls.jsx';
import { PillButton, PillGroup, PillTabs } from './GlassLite.jsx';

const HEADER = 192;
const LEAD = 15;
const MAX_ZOOM = 320;
const mediaIcons = {video:Film, audio:Music2, text:Captions, image:Image};
const trackTypes = {video:'视频', audio:'音频', text:'字幕'};
const getState = useEditorStore.getState;

const Waveform = memo(function Waveform({ media, clip, width }) {
  const ref = useRef(null);
  const start = clip.sourceStart || 0;
  const span = clip.duration * (clip.speed || 1);
  useEffect(() => {
    const el = ref.current;
    const peaks = media.waveformPeaks;
    if (!el || !peaks?.length) return;
    // A long clip should never allocate a bitmap the full width of the timeline.
    const dpr = window.devicePixelRatio || 1;
    const w = Math.min(6500, Math.max(1, Math.round(width * dpr)));
    el.width = w;
    el.height = 60;
    const ctx = el.getContext('2d');
    ctx.fillStyle = clip.type === 'audio' ? '#8bc0ff' : '#68ead9';
    const gap = Math.max(2, Math.round(dpr * 2.4));
    for (let x = 0; x < w; x += gap) {
      const pos = (start + (x / w) * span) / Math.max(.01, media.duration);
      const amp = peaks[Math.floor(pos * peaks.length)] || 0;
      const h = Math.max(3, Math.min(60, amp * 61));
      ctx.fillRect(x, 60 - h, Math.max(1,gap - 1), h);
    }
  }, [media, start, span, width, clip.type]);
  return <canvas ref={ref} className="clip-wave"/>;
});

function TimelineTools({ width, onFit }) {
  const s = useEditorStore(useShallow(state => ({
    project:state.project, selectedClipId:state.selectedClipId, toolMode:state.toolMode, zoom:state.zoom,
    snapEnabled:state.snapEnabled, rippleMode:state.rippleMode, setZoom:state.setZoom, setToolMode:state.setToolMode,
    toggleSnap:state.toggleSnap, toggleRipple:state.toggleRippleMode, undo:state.undo, redo:state.redo,
    keymap:state.config?.preferences?.keymap,
    canSplit:!!splitTarget(state.project,state.selectedClipId,state.playhead),
    busy:!!state.busyMessage,
  })));
  const { track, clip } = findSelection(s.project,s.selectedClipId);
  const hasSelection = !!clip && !track.locked;
  const disable = !hasSelection || s.busy;
  const edit = action => () => runEdit(getState(), action);
  const duration = durationOf(s.project);
  const minimum = Math.max(.01, Math.min(14, (width - 60) / Math.max(1,duration)));
  const range = Math.log(MAX_ZOOM / minimum);
  const scale = Math.min(1,Math.max(0, Math.log(s.zoom / minimum) / range));
  return <div className="timeline-tools" aria-label="时间线工具">
    <div className="edit-tools">
      <PillGroup size="sm" aria-label="历史操作">
        <PillButton aria-label="撤销" title="撤销  (Ctrl+Z)" onClick={s.undo} className="icon-only">
          <Undo2 size={15}/>
        </PillButton>
        <PillButton aria-label="重做" title="重做  (Ctrl+Shift+Z)" onClick={s.redo} className="icon-only">
          <Redo2 size={15}/>
        </PillButton>
      </PillGroup>
      <PillTabs
        aria-label="编辑模式"
        size="sm"
        accent
        value={s.toolMode}
        onValueChange={s.setToolMode}
        options={[
          { value: 'select', label: '选择', icon: <MousePointer2 size={13}/>, 'aria-label': '选择工具 (V)' },
          { value: 'razor', label: '剃刀', icon: <Scissors size={13}/>, 'aria-label': '剃刀工具 (C / B)' },
        ]}
      />
      <PillGroup size="sm" aria-label="片段编辑">
        <PillButton
          aria-label="在播放头分割"
          title={`在播放头分割  (${s.keymap === 'premiere' ? 'Ctrl+K' : 'Ctrl+B'})`}
          disabled={!s.canSplit || s.busy}
          onClick={edit('split')}
        >
          <SplitSquareHorizontal size={15}/>
          <span>分割</span>
        </PillButton>
        <PillButton
          aria-label="复制片段"
          title="复制片段  (Ctrl+D)"
          disabled={disable}
          onClick={edit('duplicate')}
          className="icon-only"
        >
          <Copy size={15}/>
        </PillButton>
        <PillButton
          aria-label="删除片段"
          title="删除片段  (Delete)"
          disabled={disable}
          onClick={edit('delete')}
          danger
          className="icon-only"
        >
          <Trash2 size={15}/>
        </PillButton>
      </PillGroup>
      <PillGroup size="sm" aria-label="快捷工具">
        <PillButton
          aria-label="去除静音片段"
          title="去除静音片段"
          disabled={disable || !['video','audio'].includes(clip?.type)}
          onClick={() => getState().runSilenceCut(clip.id)}
        >
          <AudioLines size={15}/>
          <span>去静音</span>
        </PillButton>
        <PillButton
          aria-label="添加标记"
          title="添加标记  (M)"
          onClick={edit('marker')}
        >
          <Bookmark size={15}/>
          <span>标记</span>
        </PillButton>
      </PillGroup>
    </div>
    <div className="edit-tools timeline-options">
      <PillGroup size="sm" aria-label="吸附与波纹">
        <PillButton
          aria-label="自动吸附"
          aria-pressed={s.snapEnabled}
          title="自动吸附  (S)"
          onClick={s.toggleSnap}
          active={s.snapEnabled}
        >
          <Magnet size={15}/>
          <span>吸附</span>
        </PillButton>
        <PillButton
          aria-label="波纹删除，自动合拢空隙"
          aria-pressed={s.rippleMode}
          title="波纹删除，自动合拢空隙"
          onClick={s.toggleRipple}
          active={s.rippleMode}
        >
          <FoldHorizontal size={15}/>
          <span>波纹</span>
        </PillButton>
      </PillGroup>
      <PillGroup size="sm" aria-label="时间线适配">
        <PillButton aria-label="适应时间线宽度" title="适应时间线宽度" onClick={onFit} className="icon-only">
          <GalleryHorizontal size={15}/>
        </PillButton>
        <PillButton
          aria-label="缩小时间线"
          title="缩小时间线  (−)"
          disabled={s.zoom <= minimum}
          onClick={() => s.setZoom(Math.max(minimum, s.zoom / 1.25))}
          className="icon-only"
        >
          <Minus size={14}/>
        </PillButton>
        <PillButton
          aria-label="放大时间线"
          title="放大时间线  (+)"
          disabled={s.zoom >= MAX_ZOOM}
          onClick={() => s.setZoom(s.zoom * 1.25)}
          className="icon-only"
        >
          <Plus size={14}/>
        </PillButton>
      </PillGroup>
      <div className="cf-zoom-slider" aria-label="时间线缩放">
        <input
          type="range"
          aria-label="时间线缩放"
          className="cf-zoom-range"
          min={0}
          max={1000}
          step={1}
          value={Math.round(scale * 1000)}
          style={{ '--pct': `${Math.round(scale * 100)}%` }}
          onChange={(e) => s.setZoom(minimum * Math.exp((Number(e.target.value) * range) / 1000))}
        />
      </div>
    </div>
  </div>;
}

const TrackHeader = memo(function TrackHeader({ track }) {
  const Icon = mediaIcons[track.type] || Film;
  const patch = fn => getState().updateProjectLocal(draft => {
    const found = draft.tracks.find(t => t.id === track.id);
    if (found) fn(found);
  }, { immediate: true });
  const name = track.name.replace(/\s+[VAT]\d+$/, '');
  const toggleRole = () => patch(t => { t.role = t.role === 'dialogue' ? 'music' : 'dialogue'; });
  const role = {dialogue:'人声', music:'配乐', overlay:'叠加'}[track.role];
  return <div className="track-head">
    {track.type === 'text' ? <span className="role-icon"><Icon size={16}/></span>
      : <button className="role-icon" onClick={toggleRole} aria-label={track.name + '轨道角色'}
        title={`当前角色为${role || '未设置'}，点击切换人声或配乐`}><Icon size={16}/></button>}
    <div className="track-label ellipsis" title={track.name}>{name}</div>
    <div className="track-switches">
      {track.type !== 'audio' && <IconButton icon={track.hidden ? EyeOff : Eye} active={track.hidden} label={track.hidden ? '显示轨道' : '隐藏轨道'}
        onClick={() => patch(t => {t.hidden = !t.hidden;})} size={15}/>}
      {track.type !== 'text' && <IconButton icon={track.muted ? VolumeX : Volume2} active={track.muted} label={track.muted ? '取消轨道静音' : '轨道静音'}
        onClick={() => patch(t => {t.muted = !t.muted;})} size={15}/>}
      <IconButton icon={track.locked ? Lock : LockOpen} active={track.locked} label={track.locked ? '解锁轨道' : '锁定轨道'}
        onClick={() => patch(t => { t.locked = !t.locked; })} size={15}/>
    </div>
  </div>;
});

const AddTrack = memo(function AddTrack() {
  return <div className="ruler-head"><span>时间线</span>
    <Menu label="添加轨道" width={184} className="add-track" trigger={<><Plus size={15}/>轨道<ChevronDown size={13}/></>}>
      {Object.entries(trackTypes).map(([type, name]) => <MenuItem key={type} icon={mediaIcons[type]}
        onClick={() => getState().executeActions([{ type:'add_track',trackType:type }])}>添加{name}轨道</MenuItem>)}
    </Menu>
  </div>;
});

function ClipBlock({ clip, track, selected, tool, media, zoom, onPress, onTrim }) {
  const width = Math.max(3,clip.duration * zoom);
  const art = clip.type === 'video' ? media?.filmstripUrl || media?.thumbUrl : clip.type === 'image' ? media?.thumbUrl : null;
  const showWave = media?.waveformPeaks?.length && !track.muted && !clip.audio?.muted;
  const name = clip.type === 'text' ? clip.text?.content || '字幕' : clip.name;
  const times = new Set(Object.values(clip.keyframes || {}).flat().map(k => k.time));
  const hasTransition = clip.transitionIn?.type && clip.transitionIn.type !== 'none';
  return <div className={`clip-block ${selected ? 'selected' : ''} ${showWave ? 'has-wave' : ''}`}
    data-clip-type={clip.type} data-tool={tool} tabIndex={track.locked ? -1 : 0} role="button" aria-label={name} aria-pressed={selected}
    title={`${name} · ${clip.duration.toFixed(2)} 秒`} style={{left:clip.start * zoom,width}}
    onPointerDown={e => onPress(e,track,clip)}
    onKeyDown={e => { if (e.key === 'Enter' && !track.locked) { getState().selectClip(clip.id); getState().setPlayhead(clip.start); } }}>
    {art && <div className="clip-film" style={{backgroundImage:`url("${art}")`}}/>}
    {showWave && width > 6 && <Waveform media={media} clip={clip} width={width}/>}
    <div className="clip-name">
      <span className="ellipsis">{name}</span>
      {clip.speed !== 1 && width > 78 && <span>{clip.speed}×</span>}
    </div>
    {hasTransition && <i className="transition-indicator"/>}
    {[...times].map(time => <span key={time} className="key-point" style={{left:time*zoom}}><Diamond size={10} fill="currentColor"/></span>)}
    {tool === 'select' && !track.locked && width >= 14 && ['left','right'].map(edge =>
      <span key={edge} className={`trim ${edge}`} style={{ width:Math.min(9,width / 4) }} onPointerDown={e => onTrim(e, track, clip, edge)}/>)}
  </div>;
}
function Playhead({ zoom, scroll, onPress, cap = false }) {
  const time = useEditorStore(s => s.playhead);
  const playing = useEditorStore(s => s.isPlaying);
  const x = LEAD + time * zoom;
  useEffect(() => {
    const el = scroll.current;
    if (!el || !cap || !playing) return;
    if (x - el.scrollLeft > el.clientWidth - HEADER - 8 || x < el.scrollLeft + 4) {
      el.scrollLeft = Math.max(0, x - (el.clientWidth - HEADER) * .15);
    }
  },[cap, playing, scroll, x]);
  if (cap) return <span className="needle-cap" style={{left:x}} onPointerDown={onPress}/>;
  return <span className="needle" style={{left:HEADER + x}}/>;
}

export default function Timeline({ height }) {
  const { project, zoom, selectedClipId, toolMode, snapEnabled, setPlayhead, setIsPlaying, setZoom,
    selectClip, updateProjectLocal, executeActions } = useEditorStore(useShallow(s => ({
      project:s.project, zoom:s.zoom, selectedClipId:s.selectedClipId, toolMode:s.toolMode, snapEnabled:s.snapEnabled,
      setPlayhead:s.setPlayhead, setIsPlaying:s.setIsPlaying,setZoom:s.setZoom,selectClip:s.selectClip,
      updateProjectLocal:s.updateProjectLocal, executeActions:s.executeActions,
    })));
  const scrollRef = useRef(null);
  const [snapGuideX, setSnapGuideX] = useState(null);
  const [dropTrack, setDropTrack] = useState(null);
  const [viewport, setViewport] = useState({width:window.innerWidth - HEADER - 20, x:0});
  const mediaMap = useMemo(() => new Map((project?.media || []).map(m => [m.id,m])),[project?.media]);
  const duration = useMemo(() => durationOf(project),[project]);
  const { width, x } = viewport;
  const maxTime = Math.max(duration, project?.markers?.at(-1)?.time || 0);
  const timelineWidth = Math.max(width, Math.round(LEAD + maxTime * zoom + Math.min(230,Math.max(32, 3 * zoom))));
  const [step, count] = [1,2,5,10,15,30,60,120,300,600,1200,1800,3600,7200,14400]
    .map(v => [v, v * zoom >= 120 ? 10 : 5]).find(([seconds]) => seconds * zoom >= 75) || [14400,10];
  const ticks = [];
  for (let i = Math.max(0,Math.floor((x - LEAD) / (step * zoom)) - 1); i <= Math.ceil((x + width) / (step * zoom)); i++) {
    const time = i * step;
    const left = LEAD + time * zoom;
    if (left <= timelineWidth - 38) ticks.push(<div key={time} className="tick" style={{left}}>{formatShortTime(time)}</div>);
  }
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const refresh = () => {
      const next = {width:Math.max(100,el.clientWidth - HEADER), x:el.scrollLeft};
      setViewport(v => v.width === next.width && v.x === next.x ? v : next);
    };
    const observer = new ResizeObserver(refresh);
    observer.observe(el);
    el.addEventListener('scroll',refresh);
    refresh();
    const wheel = e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const anchor = Math.max(0,e.clientX - el.getBoundingClientRect().left - HEADER - LEAD);
      const s = getState();
      const time = (el.scrollLeft + anchor) / s.zoom;
      const min = Math.min(14, (el.clientWidth - HEADER - 60) / Math.max(1,durationOf(s.project)));
      s.setZoom(Math.max(min,s.zoom * (e.deltaY < 0 ? 1.15 : 1/1.15)));
      requestAnimationFrame(() => { el.scrollLeft = time * getState().zoom - anchor; });
    };
    el.addEventListener('wheel',wheel,{ passive:false });
    return () => { observer.disconnect(); el.removeEventListener('scroll',refresh); el.removeEventListener('wheel',wheel); };
  },[]);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) { el.scrollLeft = 0; el.scrollTop = 0; }
  },[project?.id]);
  const fit = () => {
    setZoom(maxTime ? (width - LEAD - 40) / maxTime : 72);
    scrollRef.current.scrollLeft = 0;
  };

  // Collect all magnetic snap targets in seconds
  const getSnapTargets = (excludeClipId) => {
    const pts = [0, getState().playhead];
    for (const mk of project?.markers || []) pts.push(mk.time);
    for (const t of project?.tracks || []) {
      for (const c of t.clips) {
        if (c.id === excludeClipId) continue;
        pts.push(c.start, c.start + c.duration);
      }
    }
    return pts;
  };

  const applySnap = (timeSec, excludeClipId) => {
    if (!snapEnabled) {
      setSnapGuideX(null);
      return timeSec;
    }
    const thresholdSec = 8 / zoom;
    let best = timeSec;
    let bestDist = thresholdSec;
    let snapped = false;
    for (const pt of getSnapTargets(excludeClipId)) {
      const d = Math.abs(pt - timeSec);
      if (d < bestDist) {
        bestDist = d;
        best = pt;
        snapped = true;
      }
    }
    setSnapGuideX(snapped ? best * zoom : null);
    return best;
  };

  // Ruler scrubbing
  const handleRulerPointerDown = (e) => {
    e.preventDefault();
    setIsPlaying(false);
    const updateTime = (clientX) => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const rect = scroller.getBoundingClientRect();
      const x = clientX - rect.left - HEADER - LEAD + scroller.scrollLeft;
      setPlayhead(Math.max(0, x / zoom));
    };
    updateTime(e.clientX);
    const onMove = (ev) => updateTime(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Clip Drag Move
  const handleClipPointerDown = (e, track, clip) => {
    e.stopPropagation();
    if (track.locked || e.button !== 0) return;
    selectClip(clip.id);

    // Razor mode: slice immediately at clicked X!
    if (toolMode === 'razor') {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const rect = scroller.getBoundingClientRect();
      const clickTime = (e.clientX - rect.left - HEADER - LEAD + scroller.scrollLeft) / zoom;
      if (inside(clip, clickTime)) executeActions([{ type: 'split_clip', clipId: clip.id, time: clickTime }]);
      return;
    }

    const startX = e.clientX;
    const origStart = clip.start;
    let moved = false;

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      if (Math.abs(dx) > 2) moved = true;
      if (!moved) return;
      let rawStart = Math.max(0, origStart + dx / zoom);
      const snappedStart = applySnap(rawStart, clip.id);
      updateProjectLocal((draft) => {
        const tr = draft.tracks.find((x) => x.id === track.id);
        const cl = tr?.clips.find((x) => x.id === clip.id);
        if (cl) cl.start = Number(Math.max(0, snappedStart).toFixed(3));
      }, { recordUndo: false });
    };

    const onUp = () => {
      setSnapGuideX(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (moved) {
        updateProjectLocal((draft) => {
          const tr = draft.tracks.find((x) => x.id === track.id);
          if (tr) tr.clips.sort((a, b) => a.start - b.start);
        }, { recordUndo: true, immediate: true });
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Clip Left/Right Edge Trim
  const handleTrimPointerDown = (e, track, clip, edge) => {
    e.stopPropagation();
    if (track.locked || e.button !== 0) return;
    selectClip(clip.id);
    const startX = e.clientX;
    const origStart = clip.start;
    const origDur = clip.duration;
    const origSrcStart = clip.sourceStart || 0;
    const speed = clip.speed || 1;

    const onMove = (ev) => {
      const dt = (ev.clientX - startX) / zoom;
      updateProjectLocal((draft) => {
        const tr = draft.tracks.find((x) => x.id === track.id);
        const cl = tr?.clips.find((x) => x.id === clip.id);
        if (!cl) return;
        if (edge === 'left') {
          const clampedDt = Math.max(-origStart, Math.min(origDur - 0.15, dt));
          const newSrcStart = Math.max(0, origSrcStart + clampedDt * speed);
          const actualDt = (newSrcStart - origSrcStart) / speed;
          cl.start = Number((origStart + actualDt).toFixed(3));
          cl.duration = Number((origDur - actualDt).toFixed(3));
          cl.sourceStart = Number(newSrcStart.toFixed(3));
        } else {
          const newDur = Math.max(0.15, origDur + dt);
          cl.duration = Number(newDur.toFixed(3));
        }
      }, { recordUndo: false });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      updateProjectLocal(() => {}, { recordUndo: true, immediate: true });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };


  function onDrop(e, track) {
    e.preventDefault();
    setDropTrack(null);
    const item = mediaMap.get(e.dataTransfer.getData('application/clipforge-media'));
    if (!item) return;
    const el = scrollRef.current;
    const start = Math.max(0,(e.clientX - el.getBoundingClientRect().left - HEADER - LEAD + el.scrollLeft) / zoom);
    appendMedia(getState(),item,track,start);
  }
  const activeTrack = findSelection(project,selectedClipId).track;
  const tracks = project?.tracks || [];
  return <section className="panel timeline" aria-label="时间线" style={{height,'--head':HEADER+'px','--lead':LEAD+'px'}}>
    <TimelineTools width={width} onFit={fit}/>
    <div className="track-scroll" ref={scrollRef}>
      <div className="sheet" style={{width:HEADER+timelineWidth}}>
        <div className="ruler">
          <AddTrack/>
          <div className="ruler-times" onPointerDown={e => {if (e.button === 0) handleRulerPointerDown(e);}}
            style={{'--division':(step * zoom / count)+'px'}}>
            {ticks}
            {project?.markers?.map(m =>
              <button className="timeline-marker" key={m.id} title={`${m.label} · ${formatTimecode(m.time,project.settings.fps)}`}
                style={{left:LEAD + m.time * zoom, color:m.color || 'var(--gold)'}}
                onPointerDown={e => e.stopPropagation()} onClick={() => {setIsPlaying(false);setPlayhead(m.time);}}/>)}
            <Playhead zoom={zoom} scroll={scrollRef} cap/>
          </div>
        </div>
        {tracks.map(track => {
          const primary = track.id === 'track_v1';
          const classes = ['track-row',track.type,primary && 'main-video',track.locked && 'locked',track.hidden && 'invisible-track',
            activeTrack === track && 'chosen',dropTrack === track.id && 'drop-target'].filter(Boolean).join(' ');
          return <div key={track.id} className={classes}>
            <TrackHeader track={track}/>
            <div className="track-lane" onPointerDown={e => {
              if (e.button !== 0) return;
              selectClip(null);
              handleRulerPointerDown(e);
            }}
              onDragOver={e => {
                if (!e.dataTransfer.types.includes('application/clipforge-media')) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = track.locked ? 'none' : 'copy';
                if (!track.locked) setDropTrack(track.id);
              }}
              onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDropTrack(null); }}
              onDrop={e => onDrop(e,track)}>
              {primary && tracks.every(t => !t.clips.length) && <div className="empty-lane" style={{width:Math.max(200,width - LEAD * 2)}}>
                <Plus size={16}/>将视频或图片拖到这里
              </div>}
              {track.clips.map(clip => <ClipBlock key={clip.id} clip={clip} track={track} selected={clip.id === selectedClipId}
                tool={toolMode} media={mediaMap.get(clip.mediaId)} zoom={zoom} onPress={handleClipPointerDown} onTrim={handleTrimPointerDown}/>)}
            </div>
          </div>;
        })}
        {snapGuideX !== null && <span className="snap-guide" style={{left:HEADER + LEAD + snapGuideX}}/>}
        <Playhead scroll={scrollRef} zoom={zoom}/>
      </div>
    </div>
  </section>;
}

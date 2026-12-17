import React, { useMemo } from 'react';
import {
  AudioLines, Clock3, Film, FlipHorizontal2, FlipVertical2, Image, Lock, Music2, RotateCcw,
  Scissors, Snowflake, Type, Wand2,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useEditorStore } from '../store/useEditorStore.js';
import { durationOf, findSelection } from '../utils/editor.js';
import { formatTimecode } from '../utils/timecode.js';
import PrecisionSlider from './PrecisionSlider.jsx';
import { AspectPicker, FpsPicker, IconButton, Switch } from './Controls.jsx';

const transform = [
  ['scale','缩放',10,300,1,100,'%'], ['x','位置 X',-100,100,.5,0,'%'],
  ['y','位置 Y',-100,100,.5,0,'%'], ['rotation','旋转',-180,180,1,0,'°'],
  ['opacity','不透明度',0,100,1,100,'%'], ['borderRadius','圆角',0,100,1,0,'%'],
];
const color = [
  ['exposure','曝光',-1,1,.02,0], ['contrast','对比度',-50,50,1,0],
  ['saturation','饱和度',-100,100,1,0], ['temperature','色温',-50,50,1,0,'','linear-gradient(90deg,#79aafd,#f3cf8b)'],
  ['tint','色调',-50,50,1,0,'','linear-gradient(90deg,#75cd9b,#df8cd9)'],
  ['sharpness','锐化',0,100,1,0], ['vignette','暗角',0,100,1,0],
];
const beauty = [
  ['skinSmooth','磨皮柔肤',0,100,1,0], ['skinBright','肤色提亮',0,100,1,0],
];
const audio = [['volume','音量',0,200,1,100,'%'],['fadeIn','淡入',0,4,.1,0,'s'],['fadeOut','淡出',0,4,.1,0,'s']];
const textStyle = [
  ['fontSize','字号',20,110,1,48,'px'], ['strokeWidth','描边',0,10,.5,3,'px'],
  ['bgOpacity','背景浓度',0,100,5,45,'%'], ['yPercent','纵向位置',10,94,1,84,'%'],
];
const keyColor = [['similarity','颜色容差',5,85,1,28],['smoothness','边缘羽化',0,60,1,12]];
const labels = { transform:'画面', color:'调节', audio:'音频', speed:'变速', text:'文字', chroma:'抠像' };
const tabsByType = {
  text:['text','transform'], audio:['audio','speed'], image:['transform','color','chroma'],
  video:['transform','audio','speed','color','chroma'],
};

function Ducking({ project, onAction }) {
  return <Switch label="人声闪避" hint="人声出现时，自动降低配乐音量"
    checked={project?.settings?.autoDucking?.enabled}
    onChange={enabled => onAction([{ type:'enable_ducking', enabled }])}/>;
}

function ProjectInfo({ project, executeActions }) {
  const settings = project?.settings;
  const length = useMemo(() => durationOf(project), [project]);
  return <>
    <header className="pane-title info-top"><h2>项目信息</h2></header>
    <div className="scroll-body project-detail">
      <div className="project-identity">
        <span className="icon-box"><Film size={21}/></span>
        <div className="min-w-0"><h3 className="ellipsis" title={project?.name}>{project?.name || '正在打开项目…'}</h3>
          <small>{project?.media?.length || 0} 个素材　{project?.tracks?.length || 0} 条轨道</small>
        </div>
      </div>
      {settings && <>
        <dl className="info-list">
          <div><dt>画面比例</dt><dd><AspectPicker value={settings.aspectRatio} onChange={aspectRatio => executeActions([{type:'set_aspect_ratio',aspectRatio}])}/></dd></div>
          <div><dt>分辨率</dt><dd>{settings.width} × {settings.height}</dd></div>
          <div><dt>帧率</dt><dd><FpsPicker value={settings.fps} onChange={fps => executeActions([{type:'set_fps',fps}])}/></dd></div>
          <div><dt>总时长</dt><dd className="mono">{formatTimecode(length, settings.fps)}</dd></div>
        </dl>
        <div className="project-audio"><h3>全局音频</h3><Ducking project={project} onAction={executeActions}/></div>
        <p className="info-hint">在时间线上选中片段，调整画面、声音或字幕。</p>
      </>}
    </div>
  </>;
}

function Section({ title, reset, children }) {
  return <section className="inspect-group">
    <div className="section-header"><h3>{title}</h3>
      {reset && <IconButton label={`重置${title}`} icon={RotateCcw} size={15} onClick={reset}/>}
    </div>
    {children}
  </section>;
}

function ColorField({ label, value, onChange }) {
  return <label className="swatch-control">{label}<input aria-label={label} type="color" value={value} onChange={e => onChange(e.target.value)}/></label>;
}

function ClipInspector({ project, clip, track, executeActions }) {
  const { tab, setTab, update, runSilenceCut, runBeatDetect, playhead } = useEditorStore(useShallow(s => ({
    tab:s.inspectorTab, setTab:s.setInspectorTab, update:s.updateProjectLocal,
    runSilenceCut:s.runSilenceCut, runBeatDetect:s.runBeatDetect,
    playhead: s.inspectorTab === 'transform' ? s.playhead : 0,
  })));
  const tabs = tabsByType[clip.type] || ['transform','color'];
  const current = tabs.includes(tab) ? tab : tabs[0];
  const localTime = Math.max(0, Math.min(clip.duration, playhead - clip.start));
  const Icon = {text:Type,audio:Music2,image:Image,video:Film}[clip.type] || Film;
  const patch = fn => {
    if (track.locked) return;
    update(draft => {
      const item = findSelection(draft, clip.id).clip;
      if (item) fn(item);
    });
  };
  const patchGroup = (key, values) => patch(c => { c[key] = { ...c[key], ...values }; });
  const reset = (group, fields, extra = {}) => () => patchGroup(group, {
    ...Object.fromEntries(fields.map(([k,,,,,v]) => [k,v])), ...extra,
  });

  function toggleKey(prop, value) {
    patch(c => {
      c.keyframes ||= {};
      const list = c.keyframes[prop] ||= [];
      const idx = list.findIndex(k => Math.abs(k.time - localTime) < .08);
      if (idx >= 0) list.splice(idx, 1);
      else {
        list.push({ time: +localTime.toFixed(3), value: Number(value), easing: 'easeInOut' });
        list.sort((a,b) => a.time - b.time);
      }
    });
  }

  const controls = (group, fields) => fields.map(([prop,label,min,max,step,defaultValue,unit,hue]) => {
    const value = clip[group]?.[prop] ?? defaultValue;
    const kf = group === 'transform' && prop !== 'borderRadius';
    return <PrecisionSlider key={prop} {...{label,min,max,step,defaultValue,unit,value,color:hue}}
      hasKeyframe={kf && clip.keyframes?.[prop]?.some(k => Math.abs(k.time - localTime) < .08)}
      onToggleKeyframe={kf ? () => toggleKey(prop,value) : null}
      onChange={v => patchGroup(group,{ [prop]: v })}/>;
  });

  const tx = clip.text || {};
  const applyText = () => {
    const allowed = ['fontFamily','fontSize','color','strokeColor','strokeWidth','bgOpacity','yPercent','animation'];
    executeActions([{type:'style_all_subtitles',style:Object.fromEntries(allowed.map(k => [k,tx[k]]))}]);
  };
  return <>
    <div className="inspector-tabs relative isolate" role="tablist" aria-label="片段属性">
      {tabs.map(key => {
        const selected = key === current;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-pressed={selected}
            onClick={() => setTab(key)}
          >
            {selected && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0.5 inset-y-1.5 rounded-full bg-white/[0.11] ring-1 ring-[#46e3d2]/35"
              />
            )}
            <span className="relative z-20">{labels[key]}</span>
          </button>
        );
      })}
    </div>
    <div key={current} className="scroll-body clip-detail">
      <div className="clip-summary">
        <Icon size={16}/><span title={clip.name} className="ellipsis">{clip.name}</span>
        <Clock3 size={14}/><span className="clip-len">{clip.duration.toFixed(2)} s</span>
      </div>
      {track.locked && <div className="track-warning"><Lock size={15}/>轨道已锁定，解锁后可编辑</div>}
      <fieldset disabled={track.locked} className="clip-controls">
        {current === 'transform' && <>
          <Section title="位置与大小" reset={reset('transform',transform.slice(0,4),{flipH:false,flipV:false})}>
            {controls('transform',transform.slice(0,4))}
            <div className="control-pair">
              <button className={`btn slim ${clip.transform?.flipH ? 'is-on' : ''}`} onClick={() => patchGroup('transform',{flipH:!clip.transform?.flipH})}><FlipHorizontal2 size={16}/>水平镜像</button>
              <button className={`btn slim ${clip.transform?.flipV ? 'is-on' : ''}`} onClick={() => patchGroup('transform',{flipV:!clip.transform?.flipV})}><FlipVertical2 size={16}/>垂直翻转</button>
            </div>
          </Section>
          <Section title="外观" reset={reset('transform',transform.slice(4))}>{controls('transform',transform.slice(4))}</Section>
        </>}
        {current === 'color' && <>
          <Section title="基础调节" reset={reset('color',color.slice(0,5),{preset:'none'})}>{controls('color',color.slice(0,5))}</Section>
          <Section title="人像轻美颜 (GPU)" reset={reset('color',beauty)}>{controls('color',beauty)}</Section>
          <Section title="细节" reset={reset('color',color.slice(5))}>{controls('color',color.slice(5))}</Section>
        </>}
        {current === 'speed' && <Section title="播放速度" reset={() => executeActions([{type:'set_speed',clipId:clip.id,speed:1}])}>
          <PrecisionSlider label="倍速" value={clip.speed || 1} min={.25} max={4} step={.05} defaultValue={1} unit="×"
            commitOnRelease onChange={speed => executeActions([{type:'set_speed',clipId:clip.id,speed}])}/>
          <div className="control-pair">
            <button className={`btn slim ${clip.reversed ? 'is-on' : ''}`} onClick={() => patch(c => { c.reversed = !c.reversed; })}>
              {clip.reversed ? '取消倒放' : '倒放'}
            </button>
            {clip.type === 'video' && <button className="btn slim" onClick={() => executeActions([{type:'freeze_frame',clipId:clip.id,duration:2}])}>
              <Snowflake size={16}/>定格 2 秒</button>}
          </div>
        </Section>}
        {current === 'chroma' && <Section title="色度抠像">
          <Switch label="移除指定颜色" checked={clip.chromaKey?.enabled} onChange={enabled => patchGroup('chromaKey',{enabled})}/>
          {clip.chromaKey?.enabled && <>
            <ColorField label="背景颜色" value={clip.chromaKey?.color || '#00ff00'} onChange={v => patchGroup('chromaKey',{color:v})}/>
            {controls('chromaKey',keyColor)}
          </>}
        </Section>}
        {current === 'audio' && <>
          <Section title="音量与淡化" reset={reset('audio',audio)}>{controls('audio',audio)}</Section>
          <Section title="声音处理">
            <Switch label="语音降噪" checked={clip.audio?.denoise} onChange={denoise => patchGroup('audio',{denoise})}/>
            <Switch label="人声增强" checked={clip.audio?.voiceEnhance} onChange={voiceEnhance => patchGroup('audio',{voiceEnhance})}/>
            <Ducking project={project} onAction={executeActions}/>
          </Section>
          <Section title="音频工具">
            <div className="control-pair">
              <button className="btn slim" onClick={() => runSilenceCut(clip.id)}><Scissors size={15}/>去静音</button>
              <button className="btn slim" onClick={() => runBeatDetect(clip.id)}><AudioLines size={15}/>节拍打点</button>
            </div>
          </Section>
        </>}
        {current === 'text' && <Section title="字幕内容">
          <textarea data-caption-input className="field" rows={3} value={tx.content || ''} aria-label="字幕内容"
            onChange={e => patch(c => {c.text.content = e.target.value; c.name = e.target.value.slice(0,14) || '字幕';})}/>
          <div className="control-pair text-options">
            <label>字体<select className="field" value={tx.fontFamily || 'Microsoft YaHei'} onChange={e => patchGroup('text',{fontFamily:e.target.value})}>
              <option value="Microsoft YaHei">微软雅黑</option><option value="SimHei">黑体</option><option value="KaiTi">楷体</option>
              <option value="SimSun">宋体</option><option value="Consolas">Consolas</option>
            </select></label>
            <label>入场动效<select className="field" value={tx.animation || 'none'} onChange={e => patchGroup('text',{animation:e.target.value})}>
              <option value="none">无动效</option><option value="fade">柔和渐显</option><option value="pop">弹入</option>
              <option value="slideup">向上滑入</option><option value="typewriter">打字机</option>
            </select></label>
          </div>
          <div className="control-pair">
            <ColorField label="字色" value={tx.color || '#ffffff'} onChange={v => patchGroup('text',{color:v})}/>
            <ColorField label="描边色" value={tx.strokeColor || '#000000'} onChange={strokeColor => patchGroup('text',{strokeColor})}/>
          </div>
          {controls('text',textStyle)}
          <button className="btn w-full mt-2" onClick={applyText}><Wand2 size={16}/>应用样式到全部字幕</button>
        </Section>}
      </fieldset>
    </div>
  </>;
}

export default function Inspector({ width }) {
  const { project, id, executeActions } = useEditorStore(useShallow(s => ({project:s.project, id:s.selectedClipId, executeActions:s.executeActions})));
  const { clip, track } = useMemo(() => findSelection(project,id),[project,id]);
  return <aside className="panel inspector" aria-label="属性" style={{width}}>
    {!clip ? <ProjectInfo project={project} executeActions={executeActions}/>
      : <ClipInspector key={clip.id} {...{clip,track,project,executeActions}}/>}
  </aside>;
}

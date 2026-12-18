import React, { Suspense, lazy, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowLeftToLine, ArrowRightToLine, Blend, Captions, CircleOff, Clapperboard, Eclipse, Focus, Layers, Moon, Palette,
  Plus, Scissors, Send, Settings2, Sparkles, Sun, Trash2, Undo2, Volume2,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore.js';
import { apiRequest, formatShortTime } from '../utils/timecode.js';
import { findSelection, selectNewCaption } from '../utils/editor.js';
import { IconButton } from './Controls.jsx';
import { PillTabs } from './GlassLite.jsx';
import MediaBin from './MediaBin.jsx';

const AssetsPanel = lazy(() => import('./AssetsPanel.jsx'));
const TtsPanel = lazy(() => import('./TtsPanel.jsx'));

const tabs = [
  ['media', '媒体', Clapperboard], ['assets', '素材库', Layers], ['captions', '字幕', Captions],
  ['looks', '调色', Palette], ['transitions', '转场', Blend], ['ai', 'AI 剪辑', Sparkles],
];

const effects = [
  ['none', '原片', 'none'],
  ['tealOrange', '青橙电影', 'contrast(1.18) saturate(1.16) sepia(.12) hue-rotate(-5deg)'],
  ['kodakWarm', '暖调胶片', 'sepia(.36) contrast(1.12) brightness(1.05) saturate(1.25)'],
  ['nordicCool', '北欧冷调', 'saturate(.7) contrast(.96) hue-rotate(9deg) brightness(1.08)'],
  ['noir', '黑白胶片', 'grayscale(1) contrast(1.28)'],
  ['vividVlog', '清透日常', 'saturate(1.22) contrast(1.11) brightness(1.1)'],
  ['cyberNight', '霓虹夜景', 'contrast(1.26) hue-rotate(31deg) saturate(1.5)'],
];
const transitions = [
  ['none','无转场',CircleOff], ['dissolve','叠化',Eclipse], ['fadeblack','闪黑',Moon],
  ['fadewhite','闪白',Sun], ['slideleft','向左推入',ArrowLeftToLine], ['slideright','向右推入',ArrowRightToLine],
  ['zoom','缩放',Focus],
];

function Presets({ project, selectedClipId, looks }) {
  const { clip, track } = findSelection(project, selectedClipId);
  const enabled = ['video','image'].includes(clip?.type) && !track.locked;
  const [scope, setScope] = useState('current');
  const source = project?.media.find(m => m.id === clip?.mediaId)?.thumbUrl || project?.media.find(m => m.thumbUrl)?.thumbUrl;
  const all = scope === 'all';
  const current = looks ? clip?.color?.preset : clip?.transitionIn?.type;
  const hasTargets = project?.tracks.some(t => t.type === 'video' && t.clips.length >= (looks ? 1 : 2));
  const canApply = all ? hasTargets : enabled;
  const apply = id => {
    const clipId = all ? undefined : selectedClipId;
    if (!canApply) return;
    useEditorStore.getState().executeActions([looks ? { type: 'set_color', clipId: clipId || 'all', preset: id }
      : { type: 'add_transition', clipId, transitionType: id, duration: .5 }]);
  };
  return <div className="scroll-body pane-pad">
    <div className="section-header"><h3>{looks ? '调色预设' : '画面转场'}</h3>
      <PillTabs
        aria-label={looks ? '调色应用范围' : '转场应用范围'}
        size="sm"
        accent
        value={scope}
        onValueChange={setScope}
        options={[
          { value: 'current', label: '当前片段' },
          { value: 'all', label: looks ? '全部画面' : '所有接缝' },
        ]}
      />
    </div>
    <p className="section-tip">{canApply ? (looks ? '点击预设应用调色' : '点击应用转场，时长 0.5 秒') :
      all ? (looks ? '请先把画面素材放入时间线' : '同一视频轨至少需要两个片段') : '请先在时间线上选中视频或图片'}</p>
    <div className="preset-grid">{(looks ? effects : transitions).map(([id, name, style]) => {
      const Glyph = style;
      return <button key={id} disabled={!canApply} className="preset" onClick={() => apply(id)}
        aria-pressed={!!enabled && !all && id === current}>
        {looks ? <span className="look-sample" style={{ filter: style }}>
          {source ? <img src={source} alt=""/> : <svg viewBox="0 0 160 90" className="sample-scene">
            <rect width="160" height="90" fill="#78b4bc"/><circle cx="111" cy="33" r="19" fill="#ffe0a6"/>
            <path d="M0 47 27 24 65 57 89 37 136 75H0" fill="#557f89"/>
            <path d="M0 70 46 50 79 72 153 42 165 50V91H0" fill="#174d55"/>
            <path d="M0 85 61 75 124 61 160 59V90H0" fill="#de9269"/>
          </svg>}
        </span> : <span className={`transition-sample ${id}`}><Glyph size={29}/></span>}
        <span>{name}</span>
      </button>;
    })}</div>
  </div>;
}

function CaptionPane({ project, selectedClipId }) {
  const { selectClip, setPlayhead, executeActions, pushToast, runAutoCaptions, asrStatus, busyMessage, preferred, defaultVoice, defaultSpeed, refreshStorage } =
    useEditorStore(useShallow(s => ({
      selectClip:s.selectClip, setPlayhead:s.setPlayhead, executeActions:s.executeActions, pushToast:s.pushToast,
      runAutoCaptions:s.runAutoCaptions, asrStatus:s.asrStatus, busyMessage:s.busyMessage,
      preferred:s.config?.preferences?.defaultWhisperModel,
      defaultVoice:s.config?.tts?.defaultVoice,
      defaultSpeed:s.config?.tts?.speed,
      refreshStorage:s.refreshStorage,
    })));
  const [subTab, setSubTab] = useState('captions'); // 'captions' | 'tts'
  const [whisperModel, setWhisperModel] = useState(preferred || 'base');
  const [speakingId, setSpeakingId] = useState(null);
  const srtInputRef = useRef(null);
  const subtitleClips = (project?.tracks || []).filter(t => t.type === 'text').flatMap(t => t.clips).sort((a,b) => a.start - b.start);
  const { clip } = findSelection(project, selectedClipId);
  const primaryVideoClipId = (['audio','video'].includes(clip?.type) ? clip.id : null)
    || project?.tracks.find(t => t.id === 'track_v1')?.clips[0]?.id
    || project?.tracks.find(t => t.type === 'video' && t.clips.length)?.clips[0]?.id;

  const handleSpeakCaption = async (sc) => {
    if (!project || speakingId) return;
    setSpeakingId(sc.id);
    try {
      const res = await apiRequest(`/api/projects/${project.id}/tts/speak`, {
        method: 'POST',
        body: {
          clipId: sc.id,
          voice: defaultVoice,
          speed: defaultSpeed || 1.0,
          syncSubtitleDuration: true,
        },
      });
      useEditorStore.setState({ project: res.project });
      refreshStorage();
      pushToast(`已朗读「${(sc.text?.content || '').slice(0, 10)}」并入人声 A1 轨`, 'gold');
    } catch (err) {
      pushToast(err.message, 'error');
    } finally {
      setSpeakingId(null);
    }
  };

  const handleSrtUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !project) return;
    const text = await file.text();
    try {
      const res = await apiRequest(`/api/projects/${project.id}/tools/import-srt`, {
        method: 'POST',
        body: { srt: text },
      });
      useEditorStore.setState({ project: res.project });
      pushToast(`成功导入 ${res.importedCount} 条 SRT 字幕`, 'gold');
    } catch (err) {
      pushToast(err.message, 'error');
    }
    e.target.value = '';
  };

  // Text-Based Editing: delete a subtitle sentence AND optionally ripple-delete matching video slice!
  const handleTextCutVideo = async (subClip) => {
    if (!project) return;
    const v1 = project.tracks.find((t) => t.type === 'video');
    const overlapping = v1?.clips.find((c) => c.start <= subClip.start + 0.05 && c.start + c.duration >= subClip.start + subClip.duration - 0.05);
    if (!overlapping) {
      await executeActions([{ type: 'delete_clip', clipId: subClip.id }]);
      return;
    }
    // Split video at subtitle start & end, then ripple delete the middle piece + subtitle
    const actions = [];
    if (subClip.start > overlapping.start + 0.08) {
      actions.push({ type: 'split_clip', clipId: overlapping.id, time: subClip.start });
    }
    await executeActions(actions);
    // Find the middle segment after split
    const fresh = useEditorStore.getState().project;
    const v1Fresh = fresh.tracks.find((t) => t.id === v1.id);
    const mid = v1Fresh.clips.find((c) => Math.abs(c.start - subClip.start) < 0.12 || (c.start < subClip.start + 0.1 && c.start + c.duration > subClip.start + 0.1));
    if (mid) {
      const subEnd = subClip.start + subClip.duration;
      if (subEnd < mid.start + mid.duration - 0.08) {
        await executeActions([{ type: 'split_clip', clipId: mid.id, time: subEnd }]);
      }
      await executeActions([{ type: 'ripple_delete', clipId: mid.id, rippleSubtitles: true }]);
      pushToast(`文本反剪完成：已同步切除对应 ${subClip.duration.toFixed(1)}s 画面`, 'gold');
    }
  };

  return <div className="scroll-body pane-pad caption-pane">
    <div className="section-header">
      <PillTabs
        aria-label="字幕与文字转朗读"
        size="sm"
        accent
        value={subTab}
        onValueChange={setSubTab}
        options={[
          { value: 'captions', label: '字幕与识别' },
          { value: 'tts', label: '文字转朗读' },
        ]}
      />
    </div>
    {subTab === 'tts' ? (
      <Suspense fallback={<p className="section-tip">正在加载朗读面板…</p>}>
        <TtsPanel project={project} />
      </Suspense>
    ) : <>
    <div className="section-header">
      <button className="btn main slim" onClick={() => selectNewCaption(useEditorStore.getState())}><Plus size={16}/>新建字幕</button>
      <div className="flex items-center gap-3">
        <button className="text-link" onClick={() => srtInputRef.current?.click()}>导入 SRT</button>
        <input ref={srtInputRef} hidden type="file" accept=".srt" onChange={handleSrtUpload}/>
        <a className="text-link" href={project ? `/api/projects/${project.id}/export-srt` : undefined}>导出 SRT</a>
      </div>
    </div>
    <div className="speech-block">
      <h3>识别字幕</h3>
      <div className="flex gap-2">
        <select className="field" value={whisperModel} aria-label="识别模型" onChange={e => setWhisperModel(e.target.value)}>
          <option value="tiny">快速 · Tiny</option><option value="base">均衡 · Base</option><option value="small">精细 · Small</option>
        </select>
        <button className="btn" disabled={!primaryVideoClipId || !!busyMessage} onClick={() => runAutoCaptions(primaryVideoClipId, { model: whisperModel, language: 'zh' })}>本地识别</button>
      </div>
      <small className="quiet">{asrStatus?.status === 'running' ? asrStatus.message : '首次使用会下载所选 Whisper 模型'}</small>
    </div>
    <div className="section-header"><h3>字幕列表</h3><span className="quiet">{subtitleClips.length} 条</span></div>
    {!subtitleClips.length && <p className="section-tip">新建、识别或导入字幕后，在这里逐句编辑。</p>}
    {subtitleClips.map(sc => <div className={`caption-line ${sc.id === selectedClipId ? 'picked' : ''}`} key={sc.id}>
      <button className="caption-copy" onClick={() => { selectClip(sc.id); setPlayhead(sc.start); }}>
        <small className="mono">{formatShortTime(sc.start)} – {formatShortTime(sc.start + sc.duration)}</small>
        <span>{sc.text?.content}</span>
      </button>
      <IconButton icon={Volume2} size={15} label="文字转朗读" disabled={speakingId === sc.id} onClick={() => handleSpeakCaption(sc)}/>
      <IconButton icon={Scissors} size={16} label="同步剪掉字幕和对应画面" onClick={() => handleTextCutVideo(sc)}/>
      <IconButton icon={Trash2} size={16} className="danger" label="只删除字幕" onClick={() => executeActions([{type:'delete_clip',clipId:sc.id}])}/>
    </div>)}
    </>}
  </div>;
}

const QUICK_AI_PROMPTS = [
  '一键去静音气口',
  '本地 Whisper 识别字幕',
  '开启 BGM 智能人声闪避',
  '节拍踩点自动打标',
  '全部应用青橙电影调色',
  '所有接缝添加 0.5 秒叠化转场',
  '切换为 9:16 抖音竖屏',
  '所有字幕改成黄字黑边',
];


function AiPane() {
  const [prompt, setPrompt] = useState('');
  const { runAICommand, setActiveModal, aiLogs, undo, busyMessage } = useEditorStore(useShallow(s => ({
    runAICommand:s.runAICommand, setActiveModal:s.setActiveModal, aiLogs:s.aiLogs, undo:s.undo, busyMessage:s.busyMessage,
  })));
  const submit = () => {
    if (!prompt.trim() || busyMessage) return;
    runAICommand(prompt);
    setPrompt('');
  };
  return <div className="ai-pane">
    <div className="scroll-body pane-pad">
      <div className="section-header"><h3>快捷指令</h3>
        <button className="text-link" onClick={() => setActiveModal('ai-connect')}><Settings2 size={16}/>AI 接入</button>
      </div>
      <div className="quick-prompts">{QUICK_AI_PROMPTS.map(text =>
        <button key={text} onClick={() => setPrompt(text)}>{text}</button>)}</div>
      {aiLogs.length > 0 && <div className="section-header"><h3>最近操作</h3>
        <button className="text-link" onClick={undo}><Undo2 size={15}/>撤销上一步</button></div>}
      {aiLogs.map(entry => <div key={entry.id} className="ai-entry">
        <small className="quiet">{entry.time}　{entry.source}</small>
        <strong>{entry.prompt}</strong><p>{entry.summary}</p>
      </div>)}
    </div>
    <div className="ai-input">
      <textarea rows={2} value={prompt} aria-label="剪辑指令" placeholder="想怎样剪辑这段素材？" onChange={e => setPrompt(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}/>
      <IconButton icon={Send} label="执行指令" disabled={!prompt.trim() || !!busyMessage} onClick={submit}/>
    </div>
  </div>;
}

export default function LeftPanel({ width, openFiles }) {
  const { project, selectedClipId, leftTab, setLeftTab } = useEditorStore(useShallow(s => ({
    project:s.project, selectedClipId:s.selectedClipId, leftTab:s.leftTab, setLeftTab:s.setLeftTab,
  })));
  return <aside className="panel library" aria-label="素材和工具" style={{width}}>
    <nav className="library-tabs relative isolate" role="tablist" aria-label="编辑资源">
      {tabs.map(([key, name, Icon]) => {
        const selected = key === leftTab;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-pressed={selected}
            onClick={() => setLeftTab(key)}
          >
            {selected && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1 inset-y-1.5 rounded-xl bg-white/[0.11] ring-1 ring-[#46e3d2]/35"
              />
            )}
            <Icon size={20} className="relative z-20"/>
            <span className="relative z-20">{name}</span>
          </button>
        );
      })}
    </nav>
    <div hidden={leftTab !== 'media'} className="library-body"><MediaBin project={project} openFiles={openFiles}/></div>
    {leftTab === 'assets' && <Suspense fallback={null}><AssetsPanel project={project} selectedClipId={selectedClipId}/></Suspense>}
    {['looks','transitions'].includes(leftTab) && <Presets key={leftTab} project={project} selectedClipId={selectedClipId} looks={leftTab === 'looks'}/>}
    {leftTab === 'captions' && <CaptionPane project={project} selectedClipId={selectedClipId}/>}
    <div hidden={leftTab !== 'ai'} className="library-body"><AiPane/></div>
  </aside>;
}

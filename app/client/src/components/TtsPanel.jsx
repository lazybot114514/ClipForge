import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useEditorStore } from '../store/useEditorStore.js';
import { apiRequest } from '../utils/timecode.js';

export default function TtsPanel({ project }) {
  const { config, playhead, selectClip, setPlayhead, pushToast, saveConfig, refreshStorage } = useEditorStore(
    useShallow((s) => ({
      config: s.config,
      playhead: s.playhead,
      selectClip: s.selectClip,
      setPlayhead: s.setPlayhead,
      pushToast: s.pushToast,
      saveConfig: s.saveConfig,
      refreshStorage: s.refreshStorage,
    }))
  );

  const [voicesData, setVoicesData] = useState(null);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState(config?.tts?.defaultVoice || 'FunAudioLLM/CosyVoice2-0.5B:claire');
  const [speed, setSpeed] = useState(Number(config?.tts?.speed || 1.0));
  const [text, setText] = useState('');
  const [addSubtitle, setAddSubtitle] = useState(true);
  const [syncSubDuration, setSyncSubDuration] = useState(true);

  const [previewing, setPreviewing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [batching, setBatching] = useState(false);

  // Clone voice drawer state
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneName, setCloneName] = useState('');
  const [cloneText, setCloneText] = useState('');
  const [cloneFile, setCloneFile] = useState(null);
  const [cloning, setCloning] = useState(false);
  const cloneFileRef = useRef(null);

  // API Key quick config drawer
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);

  const subtitleCount = (project?.tracks || [])
    .filter((t) => t.type === 'text' && !t.hidden)
    .reduce((sum, t) => sum + t.clips.filter((c) => c.text?.content?.trim()).length, 0);

  const stopPreviewAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setPreviewing(false);
  };

  useEffect(() => () => stopPreviewAudio(), []);

  const fetchVoices = async () => {
    setLoadingVoices(true);
    try {
      const res = await apiRequest('/api/tts/voices');
      setVoicesData(res);
      const allIds = [
        ...(res.custom || []).map((v) => v.id),
        ...(res.presets || []).map((v) => v.id),
        ...(res.local || []).map((v) => v.id),
      ];
      if (!allIds.includes(selectedVoice)) {
        if (res.hasSiliconFlowKey) {
          setSelectedVoice(res.custom?.[0]?.id || res.defaultVoice || res.presets?.[0]?.id || 'local:zh-default');
        } else {
          setSelectedVoice('local:zh-default');
        }
      }
    } catch (err) {
      pushToast(`加载音色列表失败：${err.message}`, 'error');
    } finally {
      setLoadingVoices(false);
    }
  };

  useEffect(() => {
    fetchVoices();
  }, [config?.tts?.hasApiKey]);

  const handleVoiceChange = (nextVoice) => {
    setSelectedVoice(nextVoice);
    saveConfig({ tts: { defaultVoice: nextVoice, speed } });
  };

  const handleSpeedChange = (nextSpeed) => {
    setSpeed(nextSpeed);
  };

  const handlePreview = async (overrideVoice) => {
    if (previewing) {
      stopPreviewAudio();
      return;
    }
    const v = overrideVoice || selectedVoice;
    const sample = text.trim().slice(0, 60) || '你好，这是 ClipForge 文字转朗读的音色试听效果。';
    setPreviewing(true);
    try {
      const res = await fetch('/api/tts/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sample, voice: v, speed }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => stopPreviewAudio();
      audio.onerror = () => stopPreviewAudio();
      await audio.play();
    } catch (err) {
      stopPreviewAudio();
      pushToast(err.message, 'error');
    }
  };

  const handleGenerate = async () => {
    if (!project) return;
    if (!text.trim()) {
      pushToast('请先输入需要朗读的文案', 'error');
      return;
    }
    setGenerating(true);
    try {
      const res = await apiRequest(`/api/projects/${project.id}/tts/speak`, {
        method: 'POST',
        body: {
          text: text.trim(),
          voice: selectedVoice,
          speed,
          startTime: playhead,
          addSubtitle,
        },
      });
      useEditorStore.setState({ project: res.project });
      if (res.clipId) selectClip(res.clipId);
      setPlayhead(playhead);
      refreshStorage();
      pushToast(
        addSubtitle
          ? `朗读已入「人声 A1」轨 (${res.media.duration.toFixed(1)}s)，并同步生成字幕`
          : `朗读已保存至 D 盘并落入「人声 A1」轨 (${res.media.duration.toFixed(1)}s)`,
        'gold'
      );
    } catch (err) {
      pushToast(err.message, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleBatchSubtitles = async () => {
    if (!project || subtitleCount === 0) return;
    setBatching(true);
    try {
      const res = await apiRequest(`/api/projects/${project.id}/tts/batch-subtitles`, {
        method: 'POST',
        body: {
          voice: selectedVoice,
          speed,
          syncSubtitleDuration: syncSubDuration,
        },
      });
      useEditorStore.setState({ project: res.project });
      refreshStorage();
      pushToast(`批量朗读完成：已为 ${res.count} 条字幕合成配音并入「人声 A1」轨`, 'gold');
    } catch (err) {
      pushToast(err.message, 'error');
    } finally {
      setBatching(false);
    }
  };

  const handleCloneSubmit = async () => {
    if (!cloneFile || !cloneName.trim() || !cloneText.trim()) {
      pushToast('请填写音色英文名、参考音频文件及音频对应的文字', 'error');
      return;
    }
    setCloning(true);
    try {
      const fd = new FormData();
      fd.append('audio', cloneFile);
      fd.append('customName', cloneName.trim());
      fd.append('referenceText', cloneText.trim());
      const res = await apiRequest('/api/tts/voices/clone', { method: 'POST', body: fd });
      pushToast(`专属音色「${res.voice.customName}」克隆成功！`, 'gold');
      setCloneName('');
      setCloneText('');
      setCloneFile(null);
      setCloneOpen(false);
      await fetchVoices();
      handleVoiceChange(res.voice.id);
    } catch (err) {
      pushToast(err.message, 'error');
    } finally {
      setCloning(false);
    }
  };

  const handleDeleteCustom = async (v) => {
    try {
      await apiRequest('/api/tts/voices', { method: 'DELETE', body: { uri: v.uri } });
      pushToast(`已删除自定义音色「${v.customName}」`);
      await fetchVoices();
    } catch (err) {
      pushToast(err.message, 'error');
    }
  };

  const handleSaveApiKey = async () => {
    setSavingKey(true);
    try {
      await saveConfig({ tts: { apiKey: keyInput.trim(), provider: 'siliconflow' } });
      setKeyInput('');
      setKeyOpen(false);
      await fetchVoices();
    } finally {
      setSavingKey(false);
    }
  };

  const customVoices = voicesData?.custom || [];
  const presetVoices = voicesData?.presets || [];
  const localVoices = voicesData?.local || [];
  const hasSfKey = Boolean(voicesData?.hasSiliconFlowKey || config?.tts?.hasApiKey);

  return (
    <div className="tts-panel">
      {/* SiliconFlow API Status Bar */}
      <div className="tts-key-bar">
        <div className="tts-key-status">
          <span className={`tts-dot ${hasSfKey ? 'on' : ''}`} />
          <span className="ellipsis">
            {hasSfKey
              ? `硅基流动已连接 (${config?.tts?.apiKeyMasked || 'CosyVoice2'})`
              : '未填硅基流动 Key（当前可用离线语音）'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" className="text-link" onClick={fetchVoices} title="刷新音色列表" disabled={loadingVoices}>
            <RefreshCw size={13} className={loadingVoices ? 'animate-spin' : ''} />
          </button>
          <button type="button" className="text-link" onClick={() => setKeyOpen((v) => !v)}>
            <KeyRound size={13} />
            {keyOpen ? '收起' : '配置 Key'}
          </button>
        </div>
      </div>

      {keyOpen && (
        <div className="tts-drawer">
          <small className="quiet">硅基流动 API Key（仅存本机 D 盘 config.json，绝不上传）</small>
          <div className="flex gap-2 mt-1.5">
            <input
              type="password"
              className="field"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder={hasSfKey ? '留空保持原 Key，输入新 Key 可覆盖' : '粘贴你的硅基流动 API Key'}
            />
            <button type="button" className="btn main slim" disabled={savingKey || !keyInput.trim()} onClick={handleSaveApiKey}>
              {savingKey ? '保存中' : '保存'}
            </button>
          </div>
        </div>
      )}

      {/* Voice Selector + Speed */}
      <div className="tts-block">
        <div className="section-header">
          <h3>选择音色</h3>
          <button type="button" className="text-link" onClick={() => handlePreview()} disabled={!selectedVoice}>
            {previewing ? <Square size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
            {previewing ? '停止试听' : '试听音色'}
          </button>
        </div>

        <select
          className="field"
          aria-label="朗读音色"
          value={selectedVoice}
          onChange={(e) => handleVoiceChange(e.target.value)}
        >
          {customVoices.length > 0 && (
            <optgroup label="★ 我的克隆音色 (硅基流动)">
              {customVoices.map((v) => (
                <option key={v.id} value={v.id}>
                  [克隆] {v.customName}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={hasSfKey ? '硅基流动 · CosyVoice2 拟真音色' : '硅基流动音色 (需配置 Key)'}>
            {presetVoices.map((v) => (
              <option key={v.id} value={v.id} disabled={!hasSfKey}>
                {v.name} — {v.style}
              </option>
            ))}
          </optgroup>
          <optgroup label="离线保底音色 (免 Key)">
            {localVoices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </optgroup>
        </select>

        {/* Quick Custom Cloned Voice Pills */}
        {customVoices.length > 0 && (
          <div className="tts-custom-list">
            {customVoices.map((v) => (
              <div key={v.id} className={`tts-voice-chip ${selectedVoice === v.id ? 'active' : ''}`}>
                <button type="button" className="tts-voice-pick" onClick={() => handleVoiceChange(v.id)}>
                  <Volume2 size={13} />
                  <span className="ellipsis">{v.customName}</span>
                </button>
                <button type="button" className="tts-voice-act" title="试听" onClick={() => handlePreview(v.id)}>
                  <Play size={12} />
                </button>
                <button type="button" className="tts-voice-act danger" title="删除此克隆音色" onClick={() => handleDeleteCustom(v)}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="tts-speed-row">
          <span className="quiet">语速</span>
          <input
            type="range"
            min="0.5"
            max="2.0"
            step="0.05"
            value={speed}
            onChange={(e) => handleSpeedChange(Number(e.target.value))}
            onMouseUp={() => saveConfig({ tts: { defaultVoice: selectedVoice, speed } })}
            className="cf-zoom-range flex-1"
            style={{ '--pct': `${((speed - 0.5) / 1.5) * 100}%` }}
          />
          <span className="mono" style={{ minWidth: 38, textAlign: 'right', fontSize: 12 }}>
            {speed.toFixed(2)}×
          </span>
        </div>
      </div>

      {/* Free-Text TTS Generator */}
      <div className="tts-block">
        <div className="section-header">
          <h3>文案转朗读</h3>
          <small className="mono quiet">落入 {playhead.toFixed(1)}s</small>
        </div>
        <textarea
          className="field"
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="输入要配音的文案，例如：大家好，今天分享三个剪辑效率翻倍的小技巧…"
        />
        <label className="tts-check">
          <input type="checkbox" checked={addSubtitle} onChange={(e) => setAddSubtitle(e.target.checked)} />
          <span>同时生成对应字幕到 T1 轨</span>
        </label>
        <button
          type="button"
          className="btn main w-full"
          disabled={!project || generating || !text.trim()}
          onClick={handleGenerate}
        >
          {generating ? <Loader2 size={15} className="animate-spin" /> : <AudioLines size={15} />}
          {generating ? '合成中…' : '生成朗读并入「人声 A1」轨'}
        </button>
      </div>

      {/* Batch Speak All Subtitles */}
      <div className="tts-block">
        <div className="section-header">
          <h3>整轨字幕一键配音</h3>
          <span className="quiet">{subtitleCount} 条字幕</span>
        </div>
        <label className="tts-check">
          <input type="checkbox" checked={syncSubDuration} onChange={(e) => setSyncSubDuration(e.target.checked)} />
          <span>自动把每条字幕时长对齐到朗读实际时长</span>
        </label>
        <button
          type="button"
          className="btn w-full"
          disabled={!project || batching || subtitleCount === 0}
          onClick={handleBatchSubtitles}
        >
          {batching ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />}
          {batching ? '正在逐句合成…' : `一键朗读全部字幕 (${subtitleCount} 条)`}
        </button>
      </div>

      {/* Voice Cloning Drawer */}
      <div className="tts-block">
        <div className="section-header">
          <h3>声音克隆 (CosyVoice2)</h3>
          <button type="button" className="text-link" onClick={() => setCloneOpen((v) => !v)} disabled={!hasSfKey}>
            <Plus size={13} />
            {cloneOpen ? '收起' : '复刻新音色'}
          </button>
        </div>
        {!cloneOpen ? (
          <small className="quiet">
            {hasSfKey
              ? '上传 8–25 秒清晰人声即可克隆你的专属配音音色，永久保存在你的硅基流动账号下。'
              : '填入硅基流动 API Key 后可解锁一键声音克隆。'}
          </small>
        ) : (
          <div className="tts-clone-form">
            <input
              className="field"
              value={cloneName}
              onChange={(e) => setCloneName(e.target.value)}
              placeholder="音色英文标识，如 my_voice_01"
            />
            <div className="flex gap-2 items-center">
              <button type="button" className="btn slim" onClick={() => cloneFileRef.current?.click()}>
                <Upload size={14} />
                {cloneFile ? '更换音频' : '选择参考音频 (8–25s)'}
              </button>
              <span className="quiet ellipsis" style={{ fontSize: 12 }}>
                {cloneFile ? cloneFile.name : '支持 WAV / MP3 / M4A / MP4'}
              </span>
              <input
                ref={cloneFileRef}
                hidden
                type="file"
                accept="audio/*,video/*"
                onChange={(e) => setCloneFile(e.target.files?.[0] || null)}
              />
            </div>
            <textarea
              className="field"
              rows={2}
              value={cloneText}
              onChange={(e) => setCloneText(e.target.value)}
              placeholder="填写参考音频里实际说出的原话（越准确克隆越像）"
            />
            <button
              type="button"
              className="btn main slim w-full"
              disabled={cloning || !cloneFile || !cloneName.trim() || !cloneText.trim()}
              onClick={handleCloneSubmit}
            >
              {cloning ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
              {cloning ? '正在上传并克隆音色…' : '上传并克隆专属音色'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

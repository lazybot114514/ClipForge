import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Globe,
  KeyRound,
  LayoutTemplate,
  Loader2,
  Play,
  Plus,
  Search,
  Square,
  Sticker,
  Type,
  Volume2,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore.js';
import { findSelection } from '../utils/editor.js';
import { apiRequest } from '../utils/timecode.js';

const SUB_TABS = [
  ['fancy', '花字', Type],
  ['stickers', '贴纸', Sticker],
  ['sfx', '音效', Volume2],
  ['templates', '模板', LayoutTemplate],
  ['stock', '免版权库', Globe],
];

export default function AssetsPanel({ project, selectedClipId }) {
  const { playhead, config, executeActions, updateConfig, pushToast } = useEditorStore();
  const [subTab, setSubTab] = useState('fancy');
  const [library, setLibrary] = useState(null);
  const [playingSfx, setPlayingSfx] = useState(null);
  const audioRef = useRef(null);

  // Stock search state
  const [stockQ, setStockQ] = useState('sunset ocean');
  const [stockType, setStockType] = useState('image');
  const [stockSource, setStockSource] = useState('auto');
  const [stockResults, setStockResults] = useState([]);
  const [stockProvider, setStockProvider] = useState('');
  const [searching, setSearching] = useState(false);
  const [downloadingId, setDownloadingId] = useState('');
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [pexelsKey, setPexelsKey] = useState(config?.stock?.pexelsApiKey || '');
  const [pixabayKey, setPixabayKey] = useState(config?.stock?.pixabayApiKey || '');

  useEffect(() => {
    apiRequest('/api/assets/library').then(setLibrary).catch(() => {});
  }, []);

  useEffect(() => {
    setPexelsKey(config?.stock?.pexelsApiKey || '');
    setPixabayKey(config?.stock?.pixabayApiKey || '');
  }, [config?.stock]);

  const { clip: selectedClip } = findSelection(project, selectedClipId);

  const handleApplyFancyText = async (preset) => {
    if (!project) return;
    if (selectedClip?.type === 'text') {
      useEditorStore.getState().updateProjectLocal((draft) => {
        const hit = findSelection(draft, selectedClip.id).clip;
        if (hit) hit.text = { ...hit.text, ...preset.style };
      }, { recordUndo: true, immediate: true });
      pushToast(`已应用花字「${preset.name}」`);
    } else {
      await executeActions([{
        type: 'add_subtitle',
        content: preset.sample,
        start: playhead,
        duration: 3,
        style: preset.style,
      }]);
    }
  };

  const handleUseBuiltInAsset = async (category, asset) => {
    if (!project) return;
    try {
      const res = await apiRequest(`/api/projects/${project.id}/assets/use`, {
        method: 'POST',
        body: { category, assetId: asset.id, playhead },
      });
      useEditorStore.setState({ project: res.project });
      useEditorStore.getState().refreshStorage();
      pushToast(`已添加${category === 'sfx' ? '音效' : '贴纸'}「${asset.name}」到时间线`);
    } catch (err) {
      pushToast(err.message, 'error');
    }
  };

  const handleAuditionSfx = (sfx) => {
    if (playingSfx === sfx.id) {
      audioRef.current?.pause();
      setPlayingSfx(null);
      return;
    }
    if (!audioRef.current) audioRef.current = new Audio();
    audioRef.current.src = sfx.previewUrl;
    audioRef.current.onended = () => setPlayingSfx(null);
    audioRef.current.play().catch(() => {});
    setPlayingSfx(sfx.id);
  };

  const handleApplyTemplate = async (tpl) => {
    if (!project) return;
    await executeActions(tpl.actions, 'ui');
    pushToast(`已套用成片模板「${tpl.name}」（可 Ctrl+Z 一键撤销）`, 'gold');
  };

  const handleSearchStock = async (e) => {
    e?.preventDefault();
    if (!stockQ.trim() || searching) return;
    setSearching(true);
    try {
      const qs = new URLSearchParams({ q: stockQ.trim(), type: stockType, source: stockSource });
      const res = await apiRequest(`/api/stock/search?${qs.toString()}`);
      setStockResults(res.items || []);
      setStockProvider(res.provider || '');
      if (!res.items?.length) pushToast('未找到匹配的免版权素材，可换英文关键词试试');
    } catch (err) {
      pushToast(`检索失败：${err.message}`, 'error');
    } finally {
      setSearching(false);
    }
  };

  const handleDownloadStock = async (item) => {
    if (!project || downloadingId) return;
    setDownloadingId(item.id);
    try {
      const res = await apiRequest(`/api/projects/${project.id}/stock/download`, {
        method: 'POST',
        body: {
          url: item.downloadUrl,
          title: item.title,
          ext: item.ext,
          addToTimeline: true,
          playhead,
        },
      });
      useEditorStore.setState({ project: res.project });
      useEditorStore.getState().refreshStorage();
      pushToast(`已下载至 D 盘并添加到时间线：「${res.media.name}」`, 'gold');
    } catch (err) {
      pushToast(`下载失败：${err.message}`, 'error');
    } finally {
      setDownloadingId('');
    }
  };

  return (
    <div className="assets-hub">
      {/* Sub-navigation pills */}
      <div className="assets-subtabs" role="tablist">
        {SUB_TABS.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={subTab === id}
            onClick={() => setSubTab(id)}
          >
            <Icon size={14} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="scroll-body pane-pad">
        {/* 1. FANCY TEXTS */}
        {subTab === 'fancy' && (
          <>
            <div className="section-header">
              <h3>网红花字预设</h3>
              <span className="quiet">{selectedClip?.type === 'text' ? '点击套用选中字幕' : '点击插入播放头'}</span>
            </div>
            <div className="fancy-grid">
              {(library?.fancyTexts || []).map((ft) => {
                const st = ft.style;
                return (
                  <button
                    key={ft.id}
                    type="button"
                    className="fancy-card"
                    onClick={() => handleApplyFancyText(ft)}
                  >
                    <div className="fancy-preview">
                      <span
                        style={{
                          fontFamily: st.fontFamily,
                          fontWeight: st.fontWeight,
                          color: st.color,
                          backgroundColor: st.bgOpacity > 0 ? st.bgColor : 'transparent',
                          padding: st.bgOpacity > 0 ? '2px 8px' : '0',
                          borderRadius: 5,
                          WebkitTextStroke: st.strokeWidth > 0 ? `${Math.min(1.6, st.strokeWidth * 0.35)}px ${st.strokeColor}` : 'none',
                          textShadow: st.shadow ? '0 2px 6px rgba(0,0,0,0.8)' : 'none',
                        }}
                      >
                        {ft.sample}
                      </span>
                    </div>
                    <span className="ellipsis">{ft.name}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* 2. TRANSPARENT STICKERS & OVERLAYS */}
        {subTab === 'stickers' && (
          <>
            <div className="section-header">
              <h3>透明贴纸与遮幅</h3>
              <span className="quiet">点击叠加到画中画 V2</span>
            </div>
            <div className="sticker-grid">
              {(library?.stickers || []).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className="sticker-card"
                  onClick={() => handleUseBuiltInAsset('stickers', st)}
                >
                  <div className="sticker-preview">
                    <img src={st.previewUrl} alt={st.name} loading="lazy" />
                  </div>
                  <span className="ellipsis">{st.name}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {/* 3. ROYALTY-FREE SFX */}
        {subTab === 'sfx' && (
          <>
            <div className="section-header">
              <h3>内置免版权音效 (D 盘离线)</h3>
              <span className="quiet">{library?.sfx?.length || 0} 个</span>
            </div>
            <div className="sfx-list">
              {(library?.sfx || []).map((sfx) => {
                const isPlaying = playingSfx === sfx.id;
                return (
                  <div key={sfx.id} className="sfx-row">
                    <button
                      type="button"
                      className={`tool-button sfx-play ${isPlaying ? 'is-on' : ''}`}
                      onClick={() => handleAuditionSfx(sfx)}
                      title="试听音效"
                    >
                      {isPlaying ? <Square size={13} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                    </button>
                    <div className="sfx-info">
                      <span className="ellipsis">{sfx.name}</span>
                      <small className="quiet">{sfx.category} · {sfx.duration.toFixed(2)}s</small>
                    </div>
                    <button
                      type="button"
                      className="btn slim"
                      onClick={() => handleUseBuiltInAsset('sfx', sfx)}
                      title="添加到当前播放头"
                    >
                      <Plus size={14} />上轨
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* 4. ONE-CLICK VIDEO TEMPLATES */}
        {subTab === 'templates' && (
          <>
            <div className="section-header">
              <h3>短视频一键成片模板</h3>
              <span className="quiet">支持 Ctrl+Z 撤销</span>
            </div>
            <div className="tpl-list">
              {(library?.templates || []).map((tpl) => (
                <div key={tpl.id} className="tpl-card">
                  <div className="tpl-head">
                    <strong>{tpl.name}</strong>
                    <span className="tpl-badge">{tpl.badge}</span>
                  </div>
                  <p className="quiet">{tpl.desc}</p>
                  <button
                    type="button"
                    className="btn slim main"
                    disabled={!project}
                    onClick={() => handleApplyTemplate(tpl)}
                  >
                    一键套用模板
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {/* 5. ONLINE ROYALTY-FREE STOCK SEARCH */}
        {subTab === 'stock' && (
          <div className="stock-pane">
            <div className="section-header">
              <h3>免版权正版素材检索</h3>
              <button type="button" className="text-link" onClick={() => setShowKeyBox((v) => !v)}>
                <KeyRound size={14} />
                Pexels/Pixabay Key
              </button>
            </div>

            {showKeyBox && (
              <div className="stock-keys">
                <small className="quiet">可选：填入免费的 Pexels 或 Pixabay API Key 解锁百万级 4K 空镜（不填也可直接用 Wikimedia 公共免版权库）。</small>
                <input
                  value={pexelsKey}
                  onChange={(e) => setPexelsKey(e.target.value)}
                  placeholder="Pexels API Key (可选)"
                  className="field mono"
                  style={{ fontSize: 12, minHeight: 34 }}
                />
                <input
                  value={pixabayKey}
                  onChange={(e) => setPixabayKey(e.target.value)}
                  placeholder="Pixabay API Key (可选)"
                  className="field mono"
                  style={{ fontSize: 12, minHeight: 34 }}
                />
                <button
                  type="button"
                  className="btn slim main"
                  onClick={async () => {
                    await updateConfig({ stock: { pexelsApiKey: pexelsKey.trim(), pixabayApiKey: pixabayKey.trim() } });
                    setShowKeyBox(false);
                  }}
                >
                  保存 Key 到 D 盘
                </button>
              </div>
            )}

            <form onSubmit={handleSearchStock} className="stock-search-bar">
              <input
                value={stockQ}
                onChange={(e) => setStockQ(e.target.value)}
                placeholder="输入英文关键词，如 city night / ocean / coffee"
                className="field"
                style={{ minHeight: 34, fontSize: 13 }}
              />
              <button type="submit" className="btn main slim" disabled={searching}>
                {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                搜索
              </button>
            </form>

            <div className="stock-filters">
              <div className="segmented">
                {[['image', '图片'], ['video', '视频'], ['audio', '音频']].map(([t, label]) => (
                  <button key={t} type="button" aria-pressed={stockType === t} onClick={() => setStockType(t)}>
                    {label}
                  </button>
                ))}
              </div>
              <select
                value={stockSource}
                onChange={(e) => setStockSource(e.target.value)}
                className="field"
                style={{ width: 'auto', minHeight: 30, padding: '2px 8px', fontSize: 12 }}
              >
                <option value="auto">自动优选</option>
                <option value="wikimedia">Wikimedia 免 Key</option>
                <option value="pexels">Pexels 4K</option>
                <option value="pixabay">Pixabay</option>
              </select>
            </div>

            {stockProvider && (
              <small className="quiet">数据源：{stockProvider} · 下载自动保存至 D:\antigravity\ClipForge\data\downloads\stock</small>
            )}

            <div className="stock-grid">
              {stockResults.map((item) => (
                <div key={item.id} className="stock-card">
                  <div className="stock-thumb">
                    {item.thumbUrl ? (
                      <img src={item.thumbUrl} alt={item.title} loading="lazy" />
                    ) : (
                      <Volume2 size={24} className="quiet" />
                    )}
                    <span className="thumb-type">{item.type.toUpperCase()}</span>
                  </div>
                  <div className="stock-meta">
                    <span className="ellipsis" title={item.title}>{item.title}</span>
                    <button
                      type="button"
                      className="btn slim"
                      disabled={downloadingId === item.id}
                      onClick={() => handleDownloadStock(item)}
                    >
                      {downloadingId === item.id ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                      下载上轨
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

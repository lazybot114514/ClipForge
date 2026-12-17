import React, { useRef, useState } from 'react';
import { AudioLines, ChevronDown, FileVideo, GalleryVerticalEnd, Grid2X2, Image, Link2, List, Plus, Search, X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore.js';
import { appendMedia } from '../utils/editor.js';
import { formatShortTime, formatBytes } from '../utils/timecode.js';
import { IconButton, MenuItem, useStoredValue } from './Controls.jsx';
import { LiteMenu, PillButton, PillGroup, PillSep, PillTabs } from './GlassLite.jsx';

const filters = [['all','全部'], ['video','视频'], ['image','图片'], ['audio','音频']];

function ImportArt() {
  return <svg className="import-art" width="128" height="92" viewBox="0 0 128 92" fill="none" aria-hidden="true">
    <g transform="rotate(-13 50 40)">
      <rect x="16" y="14" width="78" height="52" rx="7" fill="#313e43" stroke="#608085" strokeWidth="1.5"/>
      <path d="M16 27h78" stroke="#608085" strokeWidth="1.5"/><path d="M25 21h60" stroke="#8cabad" strokeWidth="4" strokeDasharray="6 5"/>
    </g>
    <rect x="36" y="27" width="75" height="51" rx="7" fill="#203939" stroke="#52d8c9" strokeWidth="1.7"/>
    <path d="m37 64 18-15c1.6-1.5 3.8-1.6 5.5-.3l11 8 6-5a4 4 0 0 1 5 0l27 18v2c0 3-3 5-6 5H43c-3.4 0-6-2.5-6-6Z" fill="#3a756f"/>
    <circle cx="86" cy="42" r="5.5" fill="#5ce3cf"/>
    <circle cx="103" cy="71" r="15" fill="#45e3d2" stroke="#1e2326" strokeWidth="3"/>
    <path d="M103 65v12m-6-6h12" stroke="#103636" strokeWidth="2.4" strokeLinecap="round"/>
  </svg>;
}

function MediaThumb({ item }) {
  const [failed, setFailed] = useState(false);
  const Icon = item.type === 'image' ? Image : item.type === 'audio' ? AudioLines : FileVideo;
  return <div className={`media-thumb ${item.type}`}>
    {item.thumbUrl && !failed ? <img src={item.thumbUrl} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)}/>
      : item.waveformPeaks?.length ? <svg className="media-wave" viewBox="0 0 112 45" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 38 }, (_, i) => {
          const height = Math.max(2, item.waveformPeaks[Math.floor(i / 38 * item.waveformPeaks.length)] * 42);
          return <rect x={i * 3} y={(45 - height) / 2} width="1.9" rx="1" height={height} key={i} fill="currentColor"/>;
        })}
      </svg> : <Icon size={24}/>}
    {item.type !== 'image' && <span className="thumb-duration">{formatShortTime(item.duration)}</span>}
    {item.type === 'image' && <span className="thumb-type"><Image size={13}/></span>}
    {item.proxyStatus === 'generating' && <span className="thumb-type">生成代理中</span>}
    {item.proxyStatus === 'ready' && <span className="thumb-type" title="代理文件已就绪">代理</span>}
  </div>;
}

export default function MediaBin({ project, openFiles }) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [selected, setSelected] = useState(null);
  const [list, setList] = useStoredValue('media-list', false);
  const [dropping, setDropping] = useState(false);
  const dropCount = useRef(0);
  const busy = useEditorStore(s => !!s.busyMessage);
  const all = project?.media || [];
  const media = all.filter(m => (kind === 'all' || m.type === kind) && m.name.toLowerCase().includes(search.toLowerCase().trim()));
  const current = media.find(m => m.id === selected);
  const add = m => appendMedia(useEditorStore.getState(), m);
  const importAll = () => { setKind('all'); setSearch(''); openFiles(); };
  return <div className={`bin-root ${dropping ? 'dropping' : ''}`}
    onDragEnter={e => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault(); dropCount.current++; setDropping(true);
    }}
    onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
    onDragLeave={() => { dropCount.current = Math.max(0, dropCount.current - 1); if (!dropCount.current) setDropping(false); }}
    onDrop={e => {
      e.preventDefault(); setDropping(false); dropCount.current = 0;
      if (!e.dataTransfer.files.length || busy) return;
      setSearch(''); setKind('all');
      useEditorStore.getState().uploadFiles(Array.from(e.dataTransfer.files));
    }}>
    <div className="bin-tools">
      <LiteMenu
        align="start"
        width={210}
        disabled={busy || !project}
        customTrigger={({ toggle }) => (
          <PillGroup size="sm" tone="accent" aria-label="导入素材">
            <PillButton
              disabled={!project || busy}
              onClick={importAll}
              title="导入文件  (Ctrl+I)"
            >
              <Plus size={15}/>
              <span>导入</span>
            </PillButton>
            <PillSep />
            <PillButton
              aria-label="更多导入方式"
              title="更多导入方式"
              disabled={busy || !project}
              onClick={toggle}
              className="icon-only"
            >
              <ChevronDown size={14}/>
            </PillButton>
          </PillGroup>
        )}
      >
        <MenuItem icon={Plus} onClick={importAll} hotkey="Ctrl I">导入文件</MenuItem>
        <MenuItem icon={Link2} onClick={() => useEditorStore.getState().setActiveModal('link')}>链接本地文件</MenuItem>
      </LiteMenu>
      <div className="search-asset">
        <Search size={16}/>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索素材" aria-label="搜索素材"
          onKeyDown={e => { if (e.key === 'Escape') { setSearch(''); e.target.blur(); } }}/>
        {search && <button type="button" aria-label="清空搜索" onClick={() => setSearch('')}><X size={15}/></button>}
      </div>
      <IconButton label={list ? '切换到网格视图' : '切换到列表视图'} icon={list ? Grid2X2 : List} onClick={() => setList(!list)}/>
    </div>
    {all.length > 0 && <div className="bin-types">
      <PillTabs
        aria-label="素材类型"
        size="sm"
        value={kind}
        onValueChange={setKind}
        options={filters.map(([key, name]) => ({ value: key, label: name }))}
      />
      <span>{media.length} 项</span>
    </div>}
    {!all.length ? <button className="import-empty" onClick={importAll} disabled={busy || !project}>
      <ImportArt/><strong>{busy ? '正在导入…' : '点击或拖入素材'}</strong>
      <span>支持视频、图片和音频</span>
      <small>Ctrl + I</small>
    </button> : !media.length ? <div className="bin-no-results">
      <GalleryVerticalEnd size={29}/><span>{search ? '没有匹配的素材' : '还没有这类素材'}</span>
      <button className="btn slim" onClick={() => { setKind('all'); setSearch(''); }}>查看全部</button>
    </div> : <div className="scroll-body asset-scroll">
      <div className={`asset-grid ${list ? 'as-list' : ''}`}>
        {media.map(m => <article key={m.id} className={`asset ${selected === m.id ? 'picked' : ''}`}
          draggable onDragStart={e => { e.dataTransfer.setData('application/clipforge-media', m.id); e.dataTransfer.effectAllowed = 'copy'; setSelected(m.id); }}>
          <button type="button" className="asset-main" title={`${m.name}  ·  双击或拖动到时间线`} aria-pressed={selected === m.id}
            onClick={() => setSelected(m.id)} onDoubleClick={() => add(m)} onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); add(m); }
            }}>
            <MediaThumb item={m}/>
            <span className="asset-name"><span className="ellipsis">{m.name}</span>
              {list && <small>{m.width ? `${m.width} × ${m.height}  ·  ` : ''}{formatBytes(m.sizeBytes)}</small>}
            </span>
          </button>
          <IconButton className="asset-add" icon={Plus} label={`添加 ${m.name} 到时间线`} size={16} disabled={busy} onClick={() => add(m)}/>
        </article>)}
      </div>
    </div>}
    <div className="bin-footer">
      {current ? <><span className="ellipsis" title={current.name}>{current.name}</span>
        <span>{current.width ? `${current.width}×${current.height}` : formatBytes(current.sizeBytes)}</span></> :
        all.length ? <span>双击或拖动素材到时间线</span> :
          <button onClick={() => useEditorStore.getState().setActiveModal('link')} disabled={!project || busy}><Link2 size={15}/>链接本地文件</button>}
    </div>
    {dropping && <div className="drop-overlay"><Plus size={32}/>松开鼠标导入素材</div>}
  </div>;
}

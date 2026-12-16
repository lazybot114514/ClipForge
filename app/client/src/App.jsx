import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import Inspector from './components/Inspector.jsx';
import LeftPanel from './components/LeftPanel.jsx';
import { AIIntegrationModal, CommandPalette, ExportModal, StorageModal, ProjectModal, ShortcutModal, PathModal } from './components/Modals.jsx';
import MonitorCanvas from './components/MonitorCanvas.jsx';
import Timeline from './components/Timeline.jsx';
import TopBar, { saveSnapshot } from './components/TopBar.jsx';
import { useStoredValue } from './components/Controls.jsx';
import { useEditorStore } from './store/useEditorStore.js';
import { dragPointer, durationOf, runEdit, stepFrame, togglePlayback } from './utils/editor.js';

const dialogs = {
  export: ExportModal, storage: StorageModal, 'ai-connect': AIIntegrationModal,
  command: CommandPalette, create: ProjectModal, shortcuts: ShortcutModal, link: PathModal,
};
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const dimensions = () => ({ w: window.innerWidth, h: window.innerHeight });

function useWorkspace() {
  const [{ w, h }, setSize] = useState(dimensions);
  const [custom, setCustom] = useStoredValue('workspace', {});
  useEffect(() => {
    const resize = () => setSize(dimensions());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  // Use proportions, then reserve room for the player even when a large saved layout is opened on a laptop.
  const small = w < 1100;
  const available = w - (small ? 318 : 398) - 28;
  const minL = small ? 244 : 278;
  const minR = small ? 244 : 278;
  const left = Math.round(clamp(custom.left || Math.min(w * .265, 530), minL, Math.min(w * .42, available - minR)));
  const right = Math.round(clamp(custom.right || clamp(w * .23, 292, 432), minR, Math.min(w * .36, available - left)));
  const bottom = Math.round(clamp(custom.bottom || Math.min(h * .377, 492), 188, Math.max(188, h - 354)));
  const props = side => {
    const sideways = side !== 'bottom';
    const start = { left, right, bottom }[side];
    const limit = side === 'left' ? [minL, Math.min(w * .42, available - right)]
      : side === 'right' ? [minR, Math.min(w * .36, available - left)] : [188, h - 354];
    const resize = delta => setCustom(c => ({...c, [side]: clamp(start + delta * (side === 'left' ? 1 : -1), ...limit) }));
    const reset = () => setCustom(c => ({ ...c, [side]: null }));
    return {
      role: 'separator', tabIndex: 0, 'aria-orientation': sideways ? 'vertical' : 'horizontal',
      'aria-label': { left: '素材区宽度', right: '属性区宽度', bottom: '时间线高度' }[side],
      'aria-valuenow': start, 'aria-valuemin': limit[0], 'aria-valuemax': Math.round(limit[1]),
      title: '拖动调整大小，双击恢复默认', className: sideways ? 'split-v' : 'split-h',
      onDoubleClick: reset,
      onPointerDown(e) {
        if (e.button !== 0) return;
        e.preventDefault();
        const key = sideways ? 'clientX' : 'clientY';
        const from = e[key];
        document.body.style.cursor = sideways ? 'col-resize' : 'row-resize';
        dragPointer(e, move => resize(move[key] - from), () => { document.body.style.cursor = ''; });
      },
      onKeyDown(e) {
        if (e.key === 'Enter') reset();
        const dir = (sideways ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 })[e.key];
        if (dir) { e.preventDefault(); e.stopPropagation(); resize(dir * 16); }
      },
    };
  };
  return { left, right, bottom, props, reset: () => setCustom({}) };
}

function useKeys(openFiles, snapshot) {
  useEffect(() => {
    function keyDown(e) {
      const s = useEditorStore.getState();
      if (e.defaultPrevented || e.isComposing || e.altKey || s.activeModal || document.querySelector('[role=menu]')) return;
      if (e.target.matches('input,textarea,select,[contenteditable=true]')) return;
      const ctrl = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const pr = s.config?.preferences?.keymap === 'premiere';
      const modal = name => () => s.setActiveModal(name);
      if (document.fullscreenElement && ![' ', 'k', 'l', 'j', 'home', 'end', 'arrowright', 'arrowleft'].includes(key)) return;
      const map = ctrl ? {
        p: modal('command'), k: pr ? () => runEdit(s, 'split') : modal('command'),
        b: () => runEdit(s, 'split'), d: () => runEdit(s, 'duplicate'),
        i: openFiles, n: modal('create'), s: snapshot,
        z: e.shiftKey ? s.redo : s.undo, y: s.redo, m: modal('export'),
      } : {
        ' ': () => togglePlayback(s), v: () => s.setToolMode('select'),
        c: () => s.setToolMode('razor'), b: () => s.setToolMode('razor'),
        s: s.toggleSnap, m: () => runEdit(s, 'marker'),
        j: () => s.setShuttleRate(s.isPlaying && s.shuttleRate < 0 ? Math.max(-4, s.shuttleRate * 2) : -1),
        k: () => s.setIsPlaying(false),
        l: () => s.setShuttleRate(s.isPlaying && s.shuttleRate > 0 ? Math.min(4, s.shuttleRate * 2) : 1),
        arrowleft: () => stepFrame(s, -1, e.shiftKey), arrowright: () => stepFrame(s, 1, e.shiftKey),
        home: () => s.setPlayhead(0), end: () => s.setPlayhead(durationOf(s.project)),
        delete: () => runEdit(s, 'delete', e.shiftKey), backspace: () => runEdit(s, 'delete', e.shiftKey),
        '=': () => s.setZoom(s.zoom * 1.2), '+': () => s.setZoom(s.zoom * 1.2), '-': () => s.setZoom(s.zoom / 1.2),
        escape: () => { s.setToolMode('select'); s.selectClip(null); }, '?': modal('shortcuts'),
      };
      const action = map[key];
      if (typeof action === 'function' && Object.hasOwn(map, key)) {
        e.preventDefault();
        if (e.repeat && !['arrowleft', 'arrowright', '-', '+', '='].includes(key)) return;
        action();
      }
    }
    window.addEventListener('keydown', keyDown);
    return () => window.removeEventListener('keydown', keyDown);
  }, [openFiles, snapshot]);
}

export default function App() {
  const { initApp, activeModal, setActiveModal, busyMessage, toasts, projectId, uploadFiles } = useEditorStore(useShallow(s => ({
    initApp: s.initApp, activeModal: s.activeModal, setActiveModal: s.setActiveModal,
    busyMessage: s.busyMessage, toasts: s.toasts, projectId: s.project?.id, uploadFiles: s.uploadFiles,
  })));
  const layout = useWorkspace();
  const input = useRef(null);
  const openFiles = React.useCallback(() => {
    const s = useEditorStore.getState();
    if (!s.project || s.busyMessage) return;
    s.setLeftTab('media');
    input.current?.click();
  }, []);
  useKeys(openFiles, saveSnapshot);
  useEffect(() => { initApp(); }, [initApp]);
  const Dialog = dialogs[activeModal];
  const windows = window.clipforgeDesktop?.platform === 'win32';
  return <div className={`studio ${windows ? 'win-app' : ''}`}
    onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
    onDrop={e => { if (e.dataTransfer.files.length) e.preventDefault(); }}>
    <input ref={input} type="file" accept="video/*,audio/*,image/*" multiple hidden onChange={e => {
      if (e.target.files.length) uploadFiles(Array.from(e.target.files));
      e.target.value = '';
    }}/>
    <TopBar onReset={layout.reset} snapshot={saveSnapshot}/>
    <main className="workspace">
      <LeftPanel key={projectId || 'loading'} width={layout.left} openFiles={openFiles}/>
      <div {...layout.props('left')}/>
      <MonitorCanvas/>
      <div {...layout.props('right')}/>
      <Inspector width={layout.right}/>
    </main>
    <div {...layout.props('bottom')}/>
    <Timeline height={layout.bottom}/>
    {Dialog && <Dialog onClose={() => setActiveModal(null)}/>}
    {busyMessage && <div role="status" className="busy"><Loader2 size={18} className="animate-spin accent"/>{busyMessage}</div>}
    <div className="notices" aria-live="polite">{toasts.map(t => <div key={t.id} className={`notice ${t.tone}`}>
      {t.tone === 'error' ? <AlertCircle size={18}/> : <CheckCircle2 size={18}/>}<span>{t.message}</span>
      <button type="button" aria-label="关闭消息" onClick={() => useEditorStore.setState(s => ({ toasts:s.toasts.filter(n => n.id !== t.id) }))}><X size={16}/></button>
    </div>)}</div>
  </div>;
}

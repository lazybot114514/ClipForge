import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, Clapperboard, Cpu, FilePlus2, HardDrive, Keyboard, LayoutPanelLeft, Menu as Bars, Save, Search, Settings2, Upload } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore.js';
import { apiRequest, formatBytes } from '../utils/timecode.js';
import { Brand, IconButton, Menu, MenuItem } from './Controls.jsx';

export async function saveSnapshot() {
  const { project, pushToast } = useEditorStore.getState();
  if (!project) return;
  try {
    await apiRequest(`/api/projects/${project.id}/snapshot`, { method: 'POST', body: { label: 'manual' } });
    pushToast('已保存项目快照');
  } catch (e) { pushToast(e.message, 'error'); }
}

export default function TopBar({ onReset, snapshot }) {
  const { name, id, storage, projectsList, openProject, setActiveModal, keymap, wsConnected, job } =
    useEditorStore(useShallow(s => ({
      name: s.project?.name, id: s.project?.id, storage: s.storage, wsConnected: s.wsConnected,
      keymap: s.config?.preferences?.keymap, projectsList: s.projectsList, openProject: s.openProject,
      setActiveModal: s.setActiveModal, job: s.exportJob,
    })));
  const show = key => () => setActiveModal(key);
  const paletteKey = keymap === 'premiere' ? 'Ctrl P' : 'Ctrl K';
  const settingItems = <>
    <MenuItem icon={Keyboard} onClick={show('shortcuts')} hotkey="?">快捷键设置</MenuItem>
    <MenuItem icon={HardDrive} onClick={show('storage')} hotkey={formatBytes(storage?.totalBytes)}>存储与缓存</MenuItem>
    <MenuItem icon={Cpu} onClick={show('ai-connect')}>AI 接入</MenuItem>
    <hr/><MenuItem icon={LayoutPanelLeft} onClick={onReset}>恢复默认布局</MenuItem>
  </>;
  const projectItems = <>
    <MenuItem icon={FilePlus2} onClick={show('create')} hotkey="Ctrl N">新建项目</MenuItem>
    <MenuItem icon={Save} disabled={!id} onClick={snapshot} hotkey="Ctrl S">保存快照</MenuItem>
    {projectsList.length > 0 && <><hr/><div className="menu-caption">切换项目</div><div className="project-list">
      {projectsList.map(p => <MenuItem key={p.id} icon={Clapperboard} title={p.name} selected={p.id === id}
        onClick={() => { if (p.id !== id) openProject(p.id); }}>{p.name}</MenuItem>)}
    </div></>}
  </>;
  return <header className="titlebar">
    <div className="top-start">
      <div className="wordmark"><Brand size={31}/><span>ClipForge</span></div>
      <span className="divider"/>
      <Menu label="主菜单" width={264} className="main-menu" trigger={<><Bars size={17}/>菜单<ChevronDown size={14}/></>}>
        {projectItems}<hr/>{settingItems}
      </Menu>
      <IconButton icon={Save} label="保存项目快照" shortcut="Ctrl+S" onClick={snapshot} disabled={!id} className="quick-save"/>
      <span className={`engine-status ${wsConnected ? 'connected' : ''}`} title={wsConnected ? '本地引擎已连接' : '正在连接本地引擎'}>
        <i/>{wsConnected ? '本地项目' : '连接中…'}
      </span>
    </div>
    <Menu width={272} label="项目列表" title={name || '项目列表'} align="center" className="project-title"
      trigger={<><span>{name || 'ClipForge'}</span><ChevronDown size={16}/></>}>{projectItems}</Menu>
    <div className="top-end">
      <button className="find-command" aria-label="搜索命令" title={`搜索命令或输入 AI 指令  (${paletteKey})`} onClick={show('command')}>
        <Search size={17}/><span>搜索命令</span><kbd>{paletteKey}</kbd>
      </button>
      <IconButton icon={Keyboard} size={20} label="快捷键设置" shortcut="?" onClick={show('shortcuts')}/>
      <Menu label="设置" align="right" width={248} className="settings-trigger" trigger={<Settings2 size={19}/>}>{settingItems}</Menu>
      <button className="btn main export-top" onClick={show('export')} disabled={!id} title="导出成片  (Ctrl+M)">
        <Upload size={17}/>{job?.status === 'running' && job?.projectId === id ? `${job.percent || 0}%` : '导出'}
      </button>
    </div>
  </header>;
}

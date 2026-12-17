import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, Clapperboard, Cpu, FilePlus2, HardDrive, Keyboard, LayoutPanelLeft, Menu as Bars, Save, Search, Settings2, Upload } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import { useEditorStore } from '../store/useEditorStore.js';
import { apiRequest, formatBytes } from '../utils/timecode.js';
import { Brand, Menu, MenuDivider, MenuItem } from './Controls.jsx';
import { LiteMenu, PillButton, PillGroup } from './GlassLite.jsx';

export async function saveSnapshot() {
  const { project, pushToast } = useEditorStore.getState();
  if (!project) return;
  try {
    await apiRequest(`/api/projects/${project.id}/snapshot`, { method: 'POST', body: { label: 'manual' } });
    pushToast('已保存项目快照', 'gold');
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
    <MenuDivider />
    <MenuItem icon={LayoutPanelLeft} onClick={onReset}>恢复默认布局</MenuItem>
  </>;
  const projectItems = <>
    <MenuItem icon={FilePlus2} onClick={show('create')} hotkey="Ctrl N">新建项目</MenuItem>
    <MenuItem icon={Save} disabled={!id} onClick={snapshot} hotkey="Ctrl S">保存快照</MenuItem>
    {projectsList.length > 0 && <>
      <MenuDivider />
      <div className="menu-caption">切换项目</div>
      {projectsList.map(p => <MenuItem key={p.id} icon={Clapperboard} title={p.name} selected={p.id === id}
        onClick={() => { if (p.id !== id) openProject(p.id); }}>{p.name}</MenuItem>)}
    </>}
  </>;
  return <header className="titlebar">
    <div className="top-start">
      <div className="wordmark"><Brand size={30}/><span>ClipForge</span></div>
      <span className="divider"/>
      <Menu label="主菜单" width={256} className="main-menu" trigger={<><Bars size={15}/><span>菜单</span><ChevronDown size={13}/></>}>
        {projectItems}
        <MenuDivider />
        {settingItems}
      </Menu>
      <button
        type="button"
        aria-label="保存项目快照"
        title="保存项目快照  (Ctrl+S)"
        disabled={!id}
        onClick={snapshot}
        className="cf-lite-trigger quick-save !w-8 !px-0"
      >
        <Save size={15}/>
      </button>
      <span className={`engine-status ${wsConnected ? 'connected' : ''}`} title={wsConnected ? '本地引擎已连接' : '正在连接本地引擎'}>
        <i/>{wsConnected ? '本地项目' : '连接中…'}
      </span>
    </div>
    <Menu width={264} label="项目列表" title={name || '项目列表'} align="center" className="project-title"
      trigger={<><span className="truncate">{name || 'ClipForge'}</span><ChevronDown size={14}/></>}>
      {projectItems}
    </Menu>
    <div className="top-end">
      <button
        type="button"
        aria-label="搜索命令"
        title={`搜索命令或输入 AI 指令  (${paletteKey})`}
        onClick={show('command')}
        className="cf-lite-trigger find-command-glass !px-3 !text-[12.5px] !font-medium"
      >
        <Search size={14}/>
        <span>搜索命令</span>
        <kbd className="ml-1.5 rounded border border-white/15 px-1.5 text-[11px] opacity-75">{paletteKey}</kbd>
      </button>
      <LiteMenu
        align="end"
        width={242}
        customTrigger={({ toggle }) => (
          <PillGroup size="sm" aria-label="工作台设置">
            <PillButton
              aria-label="快捷键设置"
              title="快捷键设置  (?)"
              onClick={show('shortcuts')}
              className="icon-only"
            >
              <Keyboard size={16}/>
            </PillButton>
            <PillButton
              aria-label="设置"
              title="设置"
              onClick={toggle}
              className="icon-only"
            >
              <Settings2 size={16}/>
            </PillButton>
          </PillGroup>
        )}
      >
        <MenuItem icon={Keyboard} onClick={show('shortcuts')} hotkey="?">快捷键设置</MenuItem>
        <MenuItem icon={HardDrive} onClick={show('storage')} hotkey={formatBytes(storage?.totalBytes)}>存储与缓存</MenuItem>
        <MenuItem icon={Cpu} onClick={show('ai-connect')}>AI 接入</MenuItem>
        <MenuDivider />
        <MenuItem icon={LayoutPanelLeft} onClick={onReset}>恢复默认布局</MenuItem>
      </LiteMenu>
      <GlassButton
        size="sm"
        material="tinted"
        onClick={show('export')}
        disabled={!id}
        title="导出成片  (Ctrl+M)"
        icon={<Upload size={14}/>}
        iconPosition="start"
        className="bg-[#23c7b7] text-[#052321] font-semibold !px-4"
      >
        {job?.status === 'running' && job?.projectId === id ? `${job.percent || 0}%` : '导出'}
      </GlassButton>
    </div>
  </header>;
}

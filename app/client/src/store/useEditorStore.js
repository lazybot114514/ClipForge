import { create } from 'zustand';
import { apiRequest } from '../utils/timecode.js';

let saveTimer = null;
let wsConn = null;
let toastApiPromise = null;
function loadToastApi() {
  if (!toastApiPromise) {
    toastApiPromise = import('@/components/liquid-glass/glass-toast').then((m) => m.toast).catch(() => null);
  }
  return toastApiPromise;
}

export const useEditorStore = create((set, get) => ({
  // Core project state
  projectsList: [],
  project: null,
  config: null,
  storage: null,
  wsConnected: false,

  // Playback & timeline UI state
  playhead: 0,
  isPlaying: false,
  shuttleRate: 1,
  zoom: 72, // pixels per second
  selectedClipId: null,
  selectedTrackId: null,
  toolMode: 'select', // 'select' | 'razor'
  snapEnabled: true,
  rippleMode: false,
  useProxy: true,
  showSafeZone: false,
  leftTab: 'media', // 'media' | 'looks' | 'transitions' | 'captions' | 'ai'
  inspectorTab: 'transform', // 'transform' | 'color' | 'speed' | 'audio' | 'text'

  // Modals
  activeModal: null, // null | 'export' | 'storage' | 'ai-connect' | 'command'

  // Async statuses
  exportJob: null,
  asrStatus: null,
  aiLogs: [],
  busyMessage: null,
  toasts: [],

  // Toast helper (lazily bridged to Liquid Glass GlassToaster so startup bundle stays tiny!)
  pushToast: (message, tone = 'info') => {
    if (!message) return;
    loadToastApi().then((toast) => {
      if (!toast) return;
      if (tone === 'error') {
        toast.error(message, { duration: 4800 });
      } else if (tone === 'gold') {
        toast.success(message, { duration: 3600 });
      } else {
        toast.info(message, { duration: 3000 });
      }
    });
  },

  setPlayhead: (t) => set({ playhead: Math.max(0, Number(t) || 0) }),
  setIsPlaying: (v) => set({ isPlaying: Boolean(v), shuttleRate: v ? (get().shuttleRate || 1) : 1 }),
  setShuttleRate: (rate) => set({ shuttleRate: rate, isPlaying: rate !== 0 }),
  setZoom: (z) => set({ zoom: Math.max(0.01, Math.min(320, Number(z) || 72)) }),
  setToolMode: (m) => set({ toolMode: m }),
  toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
  toggleRippleMode: () => set((s) => ({ rippleMode: !s.rippleMode })),
  toggleUseProxy: () => set((s) => ({ useProxy: !s.useProxy })),
  toggleSafeZone: () => set((s) => ({ showSafeZone: !s.showSafeZone })),
  setLeftTab: (tab) => set({ leftTab: tab }),
  setInspectorTab: (tab) => set({ inspectorTab: tab }),
  setActiveModal: (m) => set(m ? { activeModal: m, isPlaying: false, shuttleRate: 1 } : { activeModal: null }),

  selectClip: (clipId) => {
    const proj = get().project;
    let clipType = null;
    if (proj && clipId) {
      for (const t of proj.tracks) {
        const c = t.clips.find((x) => x.id === clipId);
        if (c) {
          clipType = c.type;
          break;
        }
      }
    }
    const nextTab = clipType === 'text' ? 'text'
      : clipType === 'audio' ? 'audio'
      : ['color', 'transform'].includes(get().inspectorTab) ? get().inspectorTab : 'transform';
    set({ selectedClipId: clipId, inspectorTab: nextTab });
  },

  initApp: async () => {
    try {
      // Single-shot /api/bootstrap (<3ms) eliminates multi-roundtrip waterfall & storage disk scan on startup!
      const boot = await apiRequest('/api/bootstrap');
      set({
        config: boot.config,
        projectsList: boot.projectsList || [],
        project: boot.project || null,
        storage: boot.storage || null,
        playhead: 0,
        isPlaying: false,
      });
      get().connectWs();
      if (!boot.storage) {
        setTimeout(() => get().refreshStorage(), 1400);
      }
    } catch (err) {
      // Graceful fallback if connected to an older backend instance
      try {
        const [cfg, projRes] = await Promise.all([
          apiRequest('/api/config'),
          apiRequest('/api/projects'),
        ]);
        const list = projRes.projects || [];
        set({ config: cfg, projectsList: list });
        if (list.length > 0) await get().openProject(list[0].id);
        get().connectWs();
        setTimeout(() => get().refreshStorage(), 1200);
      } catch (e2) {
        get().pushToast(`连接后端引擎失败: ${e2.message || err.message}`, 'error');
      }
    }
  },

  connectWs: () => {
    if (wsConn && wsConn.readyState <= 1) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    wsConn = new WebSocket(wsUrl);
    wsConn.onopen = () => set({ wsConnected: true });
    wsConn.onclose = () => {
      set({ wsConnected: false });
      setTimeout(() => get().connectWs(), 2500);
    };
    wsConn.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'project:updated' && msg.project) {
          const cur = get().project;
          if (!cur || cur.id === msg.projectId) {
            set({ project: msg.project });
            if (msg.source === 'mcp' || msg.source === 'ai-actions') {
              get().pushToast(`AI 外部协同更新了时间轴${msg.log?.length ? `：${msg.log[0]}` : ''}`, 'gold');
            }
          }
          get().refreshStorage();
        } else if (msg.type === 'export:progress' && msg.job) {
          set({ exportJob: msg.job });
          if (msg.job.status === 'completed') {
            get().pushToast(`导出完成`, 'gold');
            get().refreshStorage();
          } else if (msg.job.status === 'failed') {
            get().pushToast(`导出失败：${msg.job.error?.slice(0, 80) || '未知错误'}`, 'error');
          }
        } else if (msg.type === 'asr:status') {
          set({ asrStatus: msg });
        }
      } catch { /* ignore */ }
    };
  },

  refreshStorage: async () => {
    try {
      const storage = await apiRequest('/api/storage');
      set({ storage });
    } catch { /* ignore */ }
  },

  openProject: async (projectId) => {
    const res = await apiRequest(`/api/projects/${projectId}`);
    set({ project: res.project, playhead: 0, isPlaying: false, selectedClipId: null });
  },

  createProject: async (name, aspectRatio = '16:9', fps = 30) => {
    const res = await apiRequest('/api/projects', {
      method: 'POST',
      body: { name, aspectRatio, fps },
    });
    const listRes = await apiRequest('/api/projects');
    set({ project: res.project, projectsList: listRes.projects, playhead: 0, selectedClipId: null });
    get().pushToast(`已创建项目「${res.project.name}」`);
  },

  // Mutate project locally with instant 60fps UI responsiveness, debounced persist to D drive
  updateProjectLocal: (mutatorFn, { recordUndo = true, immediate = false } = {}) => {
    const prev = get().project;
    if (!prev) return;
    const draft = structuredClone(prev);
    mutatorFn(draft);
    set({ project: draft });

    const persist = () => {
      const latest = get().project;
      if (!latest) return;
      apiRequest(`/api/projects/${latest.id}`, {
        method: 'PUT',
        body: { project: latest, recordUndo, source: 'ui' },
      }).catch(() => get().pushToast('项目未能保存，请检查存储路径和可用空间', 'error'));
    };

    if (saveTimer) clearTimeout(saveTimer);
    if (immediate) persist();
    else saveTimer = setTimeout(persist, 260);
  },

  // Execute declarative actions on backend (auto records undo + broadcasts)
  executeActions: async (actions, source = 'ui') => {
    const proj = get().project;
    if (!proj || !actions?.length) return null;
    const res = await apiRequest(`/api/projects/${proj.id}/actions`, {
      method: 'POST',
      body: { actions, source },
    });
    set({ project: res.project });
    if (res.log?.length) {
      get().pushToast(res.log[0]);
    }
    return res;
  },

  undo: async () => {
    const proj = get().project;
    if (!proj) return;
    try {
      const res = await apiRequest(`/api/projects/${proj.id}/undo`, { method: 'POST' });
      set({ project: res.project });
      get().pushToast('已撤销上一步操作');
    } catch {
      get().pushToast('没有可撤销的历史记录', 'muted');
    }
  },

  redo: async () => {
    const proj = get().project;
    if (!proj) return;
    try {
      const res = await apiRequest(`/api/projects/${proj.id}/redo`, { method: 'POST' });
      set({ project: res.project });
      get().pushToast('已重做操作');
    } catch {
      get().pushToast('没有可重做的操作', 'muted');
    }
  },

  uploadFiles: async (fileList) => {
    const proj = get().project;
    if (!proj || !fileList?.length) return;
    const fd = new FormData();
    for (const f of fileList) fd.append('files', f);
    set({ busyMessage: '正在导入素材并生成预览…' });
    try {
      const res = await apiRequest(`/api/projects/${proj.id}/media/upload`, {
        method: 'POST',
        body: fd,
      });
      set({ project: res.project });
      get().pushToast(`已导入 ${res.media.length} 个素材`);
      get().refreshStorage();
    } catch (err) {
      get().pushToast(`导入失败：${err.message}`, 'error');
    } finally {
      set({ busyMessage: null });
    }
  },

  importLocalPath: async (filePath, addToTimeline = true) => {
    const proj = get().project;
    if (!proj || !filePath?.trim()) return;
    set({ busyMessage: '正在链接本地素材…' });
    try {
      const res = await apiRequest(`/api/projects/${proj.id}/media/import-local`, {
        method: 'POST',
        body: { filePath: filePath.trim(), addToTimeline },
      });
      set({ project: res.project });
      get().pushToast(`已导入「${res.media.name}」`);
      get().refreshStorage();
    } catch (err) {
      get().pushToast(err.message, 'error');
    } finally {
      set({ busyMessage: null });
    }
  },

  runSilenceCut: async (clipId, opts = {}) => {
    const proj = get().project;
    if (!proj || !clipId) return;
    set({ busyMessage: '正在检测并移除静音…' });
    try {
      const res = await apiRequest(`/api/projects/${proj.id}/tools/silence-cut`, {
        method: 'POST',
        body: { clipId, ...opts },
      });
      set({ project: res.project });
      get().pushToast(res.log?.[0] || `切除 ${res.silences?.length || 0} 处静音气口`, 'gold');
    } catch (err) {
      get().pushToast(`去静音失败：${err.message}`, 'error');
    } finally {
      set({ busyMessage: null });
    }
  },

  runBeatDetect: async (clipId) => {
    const proj = get().project;
    if (!proj || !clipId) return;
    set({ busyMessage: '正在分析音频节拍…' });
    try {
      const res = await apiRequest(`/api/projects/${proj.id}/tools/beat-detect`, {
        method: 'POST',
        body: { clipId },
      });
      set({ project: res.project });
      get().pushToast(`已自动打上 ${res.beatsCount} 个节拍踩点标记`, 'gold');
    } catch (err) {
      get().pushToast(`节拍分析失败：${err.message}`, 'error');
    } finally {
      set({ busyMessage: null });
    }
  },

  runAutoCaptions: async (clipId, opts = {}) => {
    const proj = get().project;
    if (!proj || !clipId) return;
    set({ busyMessage: '正在本地识别人声，首次使用需下载模型…' });
    try {
      const res = await apiRequest(`/api/projects/${proj.id}/tools/auto-captions`, {
        method: 'POST',
        body: { clipId, ...opts },
      });
      set({ project: res.project });
      get().pushToast(`语音识别完成，已生成 ${res.count} 条字幕 (${res.language})`, 'gold');
      get().refreshStorage();
    } catch (err) {
      get().pushToast(`语音转字幕失败：${err.message}`, 'error');
    } finally {
      set({ busyMessage: null, asrStatus: null });
    }
  },

  runAICommand: async (prompt) => {
    const proj = get().project;
    if (!proj || !prompt?.trim()) return;
    set({ busyMessage: '正在处理剪辑指令…' });
    try {
      const res = await apiRequest(`/api/projects/${proj.id}/ai/command`, {
        method: 'POST',
        body: {
          prompt: prompt.trim(),
          selectedClipId: get().selectedClipId,
          playhead: get().playhead,
        },
      });
      if (res.project) set({ project: res.project });
      if (res.jobs?.length) set({ exportJob: res.jobs[0], activeModal: 'export' });
      set((s) => ({
        aiLogs: [
          {
            id: Math.random().toString(36).slice(2, 8),
            prompt: prompt.trim(),
            source: res.source,
            summary: res.summary,
            logs: res.logs || [],
            actionsCount: res.actionsExecuted?.length || 0,
            time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
          },
          ...s.aiLogs.slice(0, 19),
        ],
      }));
      get().pushToast(res.summary || 'AI 指令已执行', 'gold');
      return res;
    } catch (err) {
      get().pushToast(`AI 指令失败：${err.message}`, 'error');
    } finally {
      set({ busyMessage: null });
    }
  },

  updateConfig: async (patch) => {
    const res = await apiRequest('/api/config', { method: 'PUT', body: patch });
    set({ config: { ...get().config, ...res.config }, storage: res.storage });
    get().pushToast('设置已保存');
  },

  cleanStorage: async (targets) => {
    const res = await apiRequest('/api/storage/clean', { method: 'POST', body: { targets } });
    set({ storage: res.storage });
    get().pushToast('已清理选中的缓存目录');
  },

  startExport: async (options) => {
    const proj = get().project;
    if (!proj) return;
    const res = await apiRequest(`/api/projects/${proj.id}/export`, {
      method: 'POST',
      body: options,
    });
    set({ exportJob: res.job });
    return res.job;
  },
}));

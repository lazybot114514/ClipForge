import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  Download,
  FilePlus2,
  HardDrive,
  Keyboard,
  Link2,
  Play,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore.js';
import { ASPECTS } from '../utils/editor.js';
import { apiRequest, formatBytes } from '../utils/timecode.js';
import {
  GlassActionButton,
  GlassButton,
  GlassSlideToConfirm,
  GlassTabs,
} from '@/components/liquid-glass';
import { Switch } from './Controls.jsx';
import { Modal } from './GlassModal.jsx';

/* ======================== 1. EXPORT MODAL ======================== */
export function ExportModal({ onClose }) {
  const { project, config, exportJob, startExport } = useEditorStore();
  const [filename, setFilename] = useState(project?.name || 'ClipForge_Output');
  const [format, setFormat] = useState('mp4');
  const [resolution, setResolution] = useState('1080p');
  const [fps, setFps] = useState(project?.settings?.fps || 30);
  const [quality, setQuality] = useState('standard');
  const [hardwareAccel, setHardwareAccel] = useState(true);

  const isRunning = exportJob?.status === 'running';
  const handleStart = async () => {
    await startExport({ filename, format, resolution, fps, quality, hardwareAccel });
  };

  return (
    <Modal
      title="导出成片"
      icon={Download}
      onClose={onClose}
      footer={
        <>
          <GlassButton size="md" material="clear" onClick={onClose}>
            关闭
          </GlassButton>
          <GlassActionButton
            size="md"
            material="tinted"
            className="bg-[#23c7b7] text-[#052321] font-semibold"
            icon={<Download size={15} />}
            pendingLabel={isRunning ? `渲染 ${exportJob.percent || 0}%` : '启动渲染'}
            successLabel="已开始"
            resetAfter={2200}
            disabled={isRunning || !project}
            onAction={handleStart}
          >
            {isRunning ? `渲染 ${exportJob.percent || 0}%` : '开始导出'}
          </GlassActionButton>
        </>
      }
    >
      <div className="dlg-field">
        <label className="dlg-label" htmlFor="cf-exp-name">
          <span>文件名称</span>
          <small>自动附带时间戳防覆盖</small>
        </label>
        <input
          id="cf-exp-name"
          data-autofocus=""
          value={filename}
          onChange={(e) => setFilename(e.target.value)}
          className="field"
        />
      </div>

      <div className="dlg-grid-2">
        <div className="dlg-field">
          <label className="dlg-label" htmlFor="cf-exp-fmt">封装格式</label>
          <select id="cf-exp-fmt" value={format} onChange={(e) => setFormat(e.target.value)} className="field">
            <option value="mp4">MP4 (H.264 + AAC 通用)</option>
            <option value="mov">MOV (高兼容剪辑格式)</option>
            <option value="webm">WebM (VP9 + Opus)</option>
            <option value="gif">GIF 动图</option>
            <option value="mp3">MP3 仅音频 (320k)</option>
            <option value="wav">WAV 无损音频</option>
            <option value="srt">SRT 纯字幕文件</option>
          </select>
        </div>
        <div className="dlg-field">
          <label className="dlg-label" htmlFor="cf-exp-res">分辨率</label>
          <select id="cf-exp-res" value={resolution} onChange={(e) => setResolution(e.target.value)} className="field">
            <option value="720p">720p HD</option>
            <option value="1080p">1080p Full HD (推荐)</option>
            <option value="4k">4K Ultra HD</option>
          </select>
        </div>
        <div className="dlg-field">
          <label className="dlg-label" htmlFor="cf-exp-fps">帧率</label>
          <select id="cf-exp-fps" value={fps} onChange={(e) => setFps(Number(e.target.value))} className="field">
            <option value={24}>24 fps (电影感)</option>
            <option value={25}>25 fps (PAL)</option>
            <option value={30}>30 fps (标准)</option>
            <option value={50}>50 fps (流畅 PAL)</option>
            <option value={60}>60 fps (高帧丝滑)</option>
            <option value={120}>120 fps (超高帧/电竞)</option>
          </select>
        </div>
        <div className="dlg-field">
          <label className="dlg-label" htmlFor="cf-exp-q">画质档位</label>
          <select id="cf-exp-q" value={quality} onChange={(e) => setQuality(e.target.value)} className="field">
            <option value="high">高画质 (CRF 17)</option>
            <option value="standard">均衡画质 (CRF 20)</option>
            <option value="draft">极速渲染 (CRF 26)</option>
          </select>
        </div>
      </div>

      {(format === 'mp4' || format === 'mov') && (
        <div className="dlg-card">
          <Switch
            label="Intel QSV GPU 硬件加速编码"
            hint="优先使用显卡 h264_qsv 极速渲染，异常时自动回退 libx264 保证零失败"
            checked={hardwareAccel}
            onChange={setHardwareAccel}
          />
        </div>
      )}

      <div className="dlg-card">
        <div className="dlg-note">
          默认导出目录：<span className="mono muted selectable">{config?.paths?.exports || 'D:\\antigravity\\ClipForge\\data\\exports'}</span>
        </div>
      </div>

      {exportJob && (
        <div className="dlg-card export-progress">
          <div className="dlg-card-row">
            <strong style={{ fontSize: 13 }}>
              {exportJob.status === 'running'
                ? `正在渲染 ${exportJob.percent || 0}% (${exportJob.encoder || 'h264'})`
                : exportJob.status === 'completed'
                  ? `导出已完成 (${exportJob.encoder || 'h264'})`
                  : '导出失败'}
            </strong>
            <span className="mono accent" style={{ fontSize: 12 }}>
              {exportJob.status === 'running'
                ? `速度 ${exportJob.speed || '--'}`
                : exportJob.sizeBytes
                  ? formatBytes(exportJob.sizeBytes)
                  : ''}
            </span>
          </div>
          <div className="progress-track">
            <div
              className={`progress-fill ${exportJob.status === 'completed' ? 'done' : exportJob.status === 'failed' ? 'fail' : ''}`}
              style={{ width: `${exportJob.percent || 0}%` }}
            />
          </div>
          {exportJob.status === 'completed' && (
            <div className="dlg-note mono selectable" style={{ color: '#64d7ac', wordBreak: 'break-all' }}>
              已保存：{exportJob.outputPath}
            </div>
          )}
          {exportJob.status === 'failed' && (
            <div className="dlg-note mono selectable" style={{ color: 'var(--danger)', maxHeight: 96, overflow: 'auto', wordBreak: 'break-all' }}>
              {exportJob.error}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/* ======================== 2. STORAGE & CACHE MODAL ======================== */
const STORAGE_LABELS = {
  projects: '工程文件与版本快照',
  media: '导入的媒体素材',
  proxies: '流畅预览代理缓存（可安全清理）',
  cache: '缩略图、波形与临时渲染缓存（可安全清理）',
  downloads: '下载暂存目录（可安全清理）',
  models: '本地 Whisper 语音识别模型',
  exports: '成片默认导出目录',
};

export function StorageModal({ onClose }) {
  const { config, storage, cleanStorage, updateConfig } = useEditorStore();
  const [paths, setPaths] = useState(config?.paths || {});

  const handleSave = async () => {
    await updateConfig({ paths });
    onClose();
  };

  return (
    <Modal
      title="存储与缓存管理（默认全部位于 D 盘）"
      icon={HardDrive}
      className="dialog-wide"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn main" onClick={handleSave}>
            保存路径配置
          </button>
        </>
      }
    >
      <div className="dlg-card storage-summary">
        <div>
          <div className="dlg-note">ClipForge D 盘总占用（零 C 盘 AppData 污染）</div>
          <div className="storage-total">{formatBytes(storage?.totalBytes || 0)}</div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <GlassButton size="sm" material="clear" icon={<Trash2 size={13} />} iconPosition="start" onClick={() => cleanStorage(['cache'])}>
            清理临时缓存
          </GlassButton>
          <div className="w-[236px]">
            <GlassSlideToConfirm
              size="sm"
              fillClassName="bg-[#23c7b7] text-[#052321]"
              pendingLabel="清理瘦身中"
              successLabel="已释放空间"
              resetAfter={2200}
              onConfirm={() => cleanStorage(['cache', 'proxies', 'downloads'])}
            >
              滑动一键清理瘦身
            </GlassSlideToConfirm>
          </div>
        </div>
      </div>

      <div className="storage-list">
        {Object.entries(STORAGE_LABELS).map(([key, label]) => {
          const info = storage?.buckets?.[key];
          return (
            <div key={key} className="storage-item">
              <div className="storage-item-head">
                <span style={{ color: 'var(--ink)', fontWeight: 500 }}>{label}</span>
                <span className="mono accent" style={{ fontSize: 12 }}>
                  {formatBytes(info?.bytes || 0)}
                </span>
              </div>
              <input
                value={paths[key] || ''}
                onChange={(e) => setPaths({ ...paths, [key]: e.target.value })}
                className="field mono"
                style={{ fontSize: 12, minHeight: 34 }}
              />
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

/* ======================== 3. AI INTEGRATION MODAL ======================== */
const PROVIDER_DEFAULTS = {
  local: { label: '本地离线免 Key', desc: '内置语义指令引擎', baseUrl: '', model: 'local-rules' },
  openai: { label: 'OpenAI (GPT)', desc: 'GPT-4o / GPT-5', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  gemini: { label: 'Google Gemini', desc: 'Gemini 2.5 兼容端点', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
  deepseek: { label: 'DeepSeek', desc: 'DeepSeek V3 / R1', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  ollama: { label: '本地 Ollama', desc: '纯本地大模型', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
  custom: { label: '自定义兼容端点', desc: '任意 OpenAI 格式', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
};

export function AIIntegrationModal({ onClose }) {
  const { project, config, updateConfig, executeActions, pushToast } = useEditorStore();
  const [tab, setTab] = useState('mcp');
  const [schemaData, setSchemaData] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [pasteJson, setPasteJson] = useState(
    '{\n  "actions": [\n    { "type": "set_color", "clipId": "all", "preset": "tealOrange" },\n    { "type": "add_transition", "transitionType": "dissolve", "duration": 0.5 }\n  ]\n}'
  );

  const [aiForm, setAiForm] = useState({
    provider: config?.ai?.provider || 'local',
    baseUrl: config?.ai?.baseUrl || 'https://api.openai.com/v1',
    model: config?.ai?.model || 'gpt-4o-mini',
    apiKey: '',
  });

  useEffect(() => {
    apiRequest('/api/ai/schema').then(setSchemaData).catch(() => {});
  }, []);

  const copyText = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      pushToast('已复制到剪贴板');
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      pushToast('复制失败，请手动选中复制', 'error');
    }
  };

  const handleExecutePastedPlan = async () => {
    try {
      const parsed = JSON.parse(pasteJson);
      const actions = Array.isArray(parsed) ? parsed : parsed.actions;
      if (!Array.isArray(actions) || actions.length === 0) {
        return pushToast('JSON 中未找到非空的 actions 数组', 'error');
      }
      await executeActions(actions, 'ai-actions');
      onClose();
    } catch (err) {
      pushToast(`JSON 解析失败：${err.message}`, 'error');
    }
  };

  const mcpJsonText = JSON.stringify(schemaData?.mcpConfigExample || {}, null, 2);

  return (
    <Modal
      title="AI 接入中心（Antigravity MCP / GPT / Gemini）"
      icon={Cpu}
      className="dialog-wide"
      onClose={onClose}
      footer={
        tab === 'provider' ? (
          <>
            <button type="button" className="btn ghost" onClick={onClose}>取消</button>
            <button
              type="button"
              className="btn main"
              onClick={async () => {
                await updateConfig({ ai: aiForm });
                onClose();
              }}
            >
              保存模型配置
            </button>
          </>
        ) : tab === 'bridge' ? (
          <>
            <button type="button" className="btn ghost" onClick={onClose}>关闭</button>
            <button type="button" className="btn main" onClick={handleExecutePastedPlan}>
              <Play size={15} />
              执行脚本到时间线
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={onClose}>完成</button>
        )
      }
    >
      <div className="flex justify-start">
        <GlassTabs
          aria-label="AI 接入方式"
          size="sm"
          value={tab}
          onValueChange={setTab}
          highlightClassName="bg-[#23c7b7]/25 ring-1 ring-[#46e3d2]/45"
          options={[
            { value: 'mcp', label: 'Antigravity / MCP 接入' },
            { value: 'provider', label: '模型 API 配置' },
            { value: 'bridge', label: '上下文导出与脚本执行' },
          ]}
        />
      </div>

      {tab === 'mcp' && (
        <>
          <p className="dlg-note">
            ClipForge 内置标准 Model Context Protocol (MCP) 服务端。将下方配置添加到 Antigravity、Claude Desktop 或 Cursor 的 MCP 配置后，外部 AI 即可直接查看时间线、导入素材、切静音、识别字幕、调色并实时同步界面。
          </p>
          <div className="dlg-code-wrap">
            <pre className="dlg-code selectable">{mcpJsonText}</pre>
            <button
              type="button"
              onClick={() => copyText('mcp', mcpJsonText)}
              className="btn slim dlg-copy-btn"
            >
              {copiedKey === 'mcp' ? <Check size={14} className="accent" /> : <Copy size={14} />}
              复制配置
            </button>
          </div>
          <div className="dlg-card">
            <div className="dlg-note">
              本地 REST Action 端点：
              <span className="mono muted selectable" style={{ marginLeft: 6 }}>
                POST http://127.0.0.1:3210/api/projects/{project?.id || '{projectId}'}/actions
              </span>
            </div>
          </div>
        </>
      )}

      {tab === 'provider' && (
        <>
          <div className="dlg-grid-3">
            {Object.entries(PROVIDER_DEFAULTS).map(([id, item]) => (
              <button
                key={id}
                type="button"
                onClick={() =>
                  setAiForm({
                    ...aiForm,
                    provider: id,
                    baseUrl: item.baseUrl,
                    model: item.model,
                  })
                }
                className={`dlg-choice ${aiForm.provider === id ? 'active' : ''}`}
              >
                <strong>{item.label}</strong>
                <span>{item.desc}</span>
              </button>
            ))}
          </div>

          {aiForm.provider !== 'local' && (
            <>
              <div className="dlg-field">
                <label className="dlg-label">OpenAI-Compatible Base URL</label>
                <input
                  value={aiForm.baseUrl}
                  onChange={(e) => setAiForm({ ...aiForm, baseUrl: e.target.value })}
                  className="field mono"
                />
              </div>
              <div className="dlg-grid-2">
                <div className="dlg-field">
                  <label className="dlg-label">模型名称 (Model)</label>
                  <input
                    value={aiForm.model}
                    onChange={(e) => setAiForm({ ...aiForm, model: e.target.value })}
                    className="field mono"
                  />
                </div>
                <div className="dlg-field">
                  <label className="dlg-label">
                    <span>API Key</span>
                    <small>{config?.ai?.apiKeyMasked ? `已存 ${config.ai.apiKeyMasked}` : '仅存 D 盘本地'}</small>
                  </label>
                  <input
                    type="password"
                    value={aiForm.apiKey}
                    onChange={(e) => setAiForm({ ...aiForm, apiKey: e.target.value })}
                    placeholder={aiForm.provider === 'ollama' ? 'Ollama 无需 Key' : 'sk-...'}
                    className="field mono"
                  />
                </div>
              </div>
            </>
          )}
        </>
      )}

      {tab === 'bridge' && (
        <>
          <div className="dlg-grid-2">
            <button
              type="button"
              className="btn"
              onClick={async () => {
                if (!project) return;
                const ctx = await apiRequest(`/api/projects/${project.id}/ai-context`);
                await copyText('ctx', JSON.stringify(ctx, null, 2));
              }}
            >
              {copiedKey === 'ctx' ? <Check size={15} className="accent" /> : <Copy size={15} />}
              复制当前时间线 JSON 上下文
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => copyText('schema', JSON.stringify(schemaData?.openaiFunctionTool || {}, null, 2))}
            >
              {copiedKey === 'schema' ? <Check size={15} className="accent" /> : <Copy size={15} />}
              复制 OpenAI Tool Schema
            </button>
          </div>
          <div className="dlg-field">
            <label className="dlg-label">粘贴任意 AI 生成的 ClipForge 剪辑 JSON 脚本</label>
            <textarea
              rows={7}
              value={pasteJson}
              onChange={(e) => setPasteJson(e.target.value)}
              className="field mono"
              style={{ fontSize: 12 }}
            />
          </div>
        </>
      )}
    </Modal>
  );
}

/* ======================== 4. NEW PROJECT MODAL ======================== */
export function ProjectModal({ onClose }) {
  const { createProject } = useEditorStore();
  const [name, setName] = useState('');
  const [ratio, setRatio] = useState('16:9');
  const [fps, setFps] = useState(60);
  const [creating, setCreating] = useState(false);

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      await createProject(name.trim() || `新项目 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`, ratio, fps);
      onClose();
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      title="新建项目"
      icon={FilePlus2}
      className="dialog-compact"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>取消</button>
          <button type="button" className="btn main" disabled={creating} onClick={handleSubmit}>
            创建项目
          </button>
        </>
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="dlg-field">
          <label className="dlg-label" htmlFor="cf-proj-name">项目名称</label>
          <input
            id="cf-proj-name"
            data-autofocus=""
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：产品发布宣传片"
            className="field"
          />
        </div>

        <div className="dlg-field">
          <label className="dlg-label">初始画面比例</label>
          <div className="dlg-grid-3">
            {ASPECTS.map(([r, label]) => (
              <button
                key={r}
                type="button"
                onClick={() => setRatio(r)}
                className={`dlg-choice ${ratio === r ? 'active' : ''}`}
              >
                <strong className="mono">{r}</strong>
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="dlg-field">
          <label className="dlg-label" htmlFor="cf-proj-fps">项目帧率</label>
          <select id="cf-proj-fps" value={fps} onChange={(e) => setFps(Number(e.target.value))} className="field">
            <option value={24}>24 fps (电影感)</option>
            <option value={30}>30 fps (标准)</option>
            <option value={60}>60 fps (高帧丝滑 · 推荐)</option>
            <option value={120}>120 fps (超高帧)</option>
          </select>
        </div>
      </form>
    </Modal>
  );
}

/* ======================== 5. SHORTCUTS MODAL ======================== */
export function ShortcutModal({ onClose }) {
  const { config, updateConfig } = useEditorStore();
  const keymap = config?.preferences?.keymap || 'jianying';
  const isPR = keymap === 'premiere';

  const groups = [
    {
      title: '播放与导航',
      items: [
        ['播放 / 暂停', 'Space'],
        ['倒放 / 暂停 / 快进穿梭', 'J / K / L'],
        ['逐帧后退 / 前进', '← / →'],
        ['跳回 1 秒 / 前进 1 秒', 'Shift + ← / →'],
        ['跳至开头 / 结尾', 'Home / End'],
      ],
    },
    {
      title: '剪辑与轨道',
      items: [
        ['在播放头分割片段', isPR ? 'Ctrl + K / Ctrl + B' : 'Ctrl + B'],
        ['选择 / 剃刀切割工具', 'V / C'],
        ['删除 / 波纹删除片段', 'Del / Shift + Del'],
        ['复制选中片段', 'Ctrl + D'],
        ['开关磁吸对齐 / 添加标记', 'S / M'],
      ],
    },
    {
      title: '项目管理',
      items: [
        ['导入媒体文件', 'Ctrl + I'],
        ['新建项目', 'Ctrl + N'],
        ['保存工程快照', 'Ctrl + S'],
        ['导出成片', 'Ctrl + M'],
        ['撤销 / 重做', 'Ctrl + Z / Shift + Z'],
      ],
    },
    {
      title: '工作台与 AI',
      items: [
        ['命令面板 / AI 快捷指令', isPR ? 'Ctrl + P' : 'Ctrl + K'],
        ['时间线放大 / 缩小', '+ / - 或 Ctrl+滚轮'],
        ['打开快捷键面板', '?'],
        ['取消选择 / 退出当前工具', 'Esc'],
      ],
    },
  ];

  return (
    <Modal
      title="快捷键设置"
      icon={Keyboard}
      className="dialog-wide"
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>完成</button>
      }
    >
      <div className="dlg-card dlg-card-row">
        <div>
          <div style={{ fontWeight: 500, color: 'var(--ink)' }}>键位习惯预设</div>
          <div className="dlg-note">随时在剪映与 Premiere Pro 快捷键之间切换</div>
        </div>
        <div className="dlg-tabs" style={{ width: 230 }}>
          <button
            type="button"
            onClick={() => updateConfig({ preferences: { keymap: 'jianying' } })}
            className={`dlg-tab ${!isPR ? 'active' : ''}`}
          >
            剪映键位
          </button>
          <button
            type="button"
            onClick={() => updateConfig({ preferences: { keymap: 'premiere' } })}
            className={`dlg-tab ${isPR ? 'active' : ''}`}
          >
            PR 键位
          </button>
        </div>
      </div>

      <div className="shortcut-groups">
        {groups.map((g) => (
          <div key={g.title} className="shortcut-group">
            <h3>{g.title}</h3>
            {g.items.map(([label, keys]) => (
              <div key={label} className="shortcut-row">
                <span>{label}</span>
                <kbd>{keys}</kbd>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Modal>
  );
}

/* ======================== 6. LINK LOCAL PATH MODAL ======================== */
export function PathModal({ onClose }) {
  const { importLocalPath } = useEditorStore();
  const [filePath, setFilePath] = useState('');
  const [addToTimeline, setAddToTimeline] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const handleLink = async (e) => {
    e?.preventDefault();
    if (!filePath.trim() || submitting) return;
    setSubmitting(true);
    try {
      await importLocalPath(filePath.trim().replace(/^["']|["']$/g, ''), addToTimeline);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="链接本地文件（免拷贝直连）"
      icon={Link2}
      className="dialog-compact"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>取消</button>
          <button
            type="button"
            className="btn main"
            disabled={!filePath.trim() || submitting}
            onClick={handleLink}
          >
            立即链接
          </button>
        </>
      }
    >
      <form onSubmit={handleLink} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p className="dlg-note">
          直接读取本地大体积 4K 视频或音频，不产生重复拷贝；缩略图、音频波形与代理缓存仍自动保存在 D 盘。
        </p>
        <div className="dlg-field">
          <label className="dlg-label" htmlFor="cf-local-path">本地文件完整路径</label>
          <input
            id="cf-local-path"
            data-autofocus=""
            value={filePath}
            onChange={(e) => setFilePath(e.target.value)}
            placeholder="例如：D:\Videos\clip_01.mp4"
            className="field mono"
          />
        </div>
        <Switch
          label="链接后直接添加到时间线"
          hint="自动匹配主视频轨或配乐轨"
          checked={addToTimeline}
          onChange={setAddToTimeline}
        />
      </form>
    </Modal>
  );
}

/* ======================== 7. COMMAND PALETTE ======================== */
export function CommandPalette({ onClose }) {
  const { runAICommand, setActiveModal, executeActions, undo, redo } = useEditorStore();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef(null);

  const presets = [
    { label: '一键去除静音气口（音频能量检测）', kbd: 'AI', run: () => runAICommand('一键去静音气口') },
    { label: '本地 Whisper 语音自动识别字幕', kbd: 'AI', run: () => runAICommand('本地识别字幕') },
    { label: '开启 BGM 智能人声闪避', kbd: 'AI', run: () => executeActions([{ type: 'enable_ducking', enabled: true }]) },
    { label: '切换画面比例：9:16 竖屏', kbd: '画幅', run: () => executeActions([{ type: 'set_aspect_ratio', aspectRatio: '9:16' }]) },
    { label: '切换画面比例：16:9 横屏', kbd: '画幅', run: () => executeActions([{ type: 'set_aspect_ratio', aspectRatio: '16:9' }]) },
    { label: '全部片段应用青橙电影调色', kbd: '调色', run: () => executeActions([{ type: 'set_color', clipId: 'all', preset: 'tealOrange' }]) },
    { label: '所有接缝批量添加 0.5 秒叠化转场', kbd: '转场', run: () => executeActions([{ type: 'add_transition', transitionType: 'dissolve', duration: 0.5 }]) },
    { label: '所有字幕统一改为黄字黑边', kbd: '字幕', run: () => executeActions([{ type: 'style_all_subtitles', style: { color: '#FACC15', strokeColor: '#000000', strokeWidth: 4 } }]) },
    { label: '新建项目', kbd: 'Ctrl N', run: () => setActiveModal('create') },
    { label: '导出成片', kbd: 'Ctrl M', run: () => setActiveModal('export') },
    { label: '存储与缓存管理（D 盘）', kbd: '设置', run: () => setActiveModal('storage') },
    { label: 'AI 接入中心（MCP / GPT）', kbd: 'AI', run: () => setActiveModal('ai-connect') },
    { label: '快捷键设置', kbd: '?', run: () => setActiveModal('shortcuts') },
    { label: '撤销上一步', kbd: 'Ctrl Z', run: () => undo() },
    { label: '重做操作', kbd: 'Ctrl Y', run: () => redo() },
  ];

  const q = query.trim();
  const filtered = q
    ? presets.filter((p) => p.label.toLowerCase().includes(q.toLowerCase()))
    : presets;

  const entries = q
    ? [{ label: `用 AI 引擎执行：「${q}」`, kbd: 'Enter', isAi: true, run: () => runAICommand(q) }, ...filtered]
    : filtered;

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const runEntry = (item) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div
      className="dialog-scrim palette-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section role="dialog" aria-modal="true" aria-label="命令面板" className="palette-box">
        <div className="palette-input-row">
          <Search size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => (c + 1) % Math.max(1, entries.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) => (c - 1 + Math.max(1, entries.length)) % Math.max(1, entries.length));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runEntry(entries[cursor] || entries[0]);
              }
            }}
            placeholder="搜索命令，或输入自然语言剪辑指令后回车…"
            className="palette-input"
          />
          <kbd>Esc</kbd>
        </div>

        <div className="palette-list">
          {entries.map((item, idx) => (
            <button
              key={item.label}
              type="button"
              onMouseEnter={() => setCursor(idx)}
              onClick={() => runEntry(item)}
              className={`palette-item ${idx === cursor ? 'selected' : ''} ${item.isAi ? 'ai-run' : ''}`}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {item.isAi && <Sparkles size={15} />}
                {item.label}
              </span>
              {item.kbd && <kbd>{item.kbd}</kbd>}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

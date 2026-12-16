#!/usr/bin/env node
/**
 * ClipForge Standard MCP (Model Context Protocol) Server (stdio JSON-RPC 2.0)
 * Plugs directly into Antigravity, Claude Desktop, Cursor, or any MCP-compatible AI agent.
 */
import readline from 'node:readline';

const BASE_URL = (process.env.CLIPFORGE_URL || 'http://127.0.0.1:3210').replace(/\/+$/, '');

const TOOLS = [
  {
    name: 'clipforge_list_projects',
    description: 'List all ClipForge video editing projects stored on D drive.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'clipforge_get_state',
    description: 'Get compact AI-friendly timeline state (tracks, clips, subtitles, media, aspect ratio, markers) for a project.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string', description: 'Project ID (omit to use most recently updated project)' } },
    },
  },
  {
    name: 'clipforge_import_media',
    description: 'Import a local video/audio/image file from disk into ClipForge (zero-copy) and optionally place it on the timeline.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        filePath: { type: 'string', description: 'Absolute local file path (e.g. D:\\videos\\clip.mp4)' },
        addToTimeline: { type: 'boolean', default: true },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'clipforge_execute_actions',
    description: 'Execute declarative timeline actions (split_clip, ripple_delete, set_color, set_speed, add_transition, add_subtitle, style_all_subtitles, set_aspect_ratio, enable_ducking, add_keyframe, set_transform, set_chroma_key, freeze_frame, etc.) with live UI sync and single-step Undo.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        actions: { type: 'array', items: { type: 'object' } },
      },
      required: ['actions'],
    },
  },
  {
    name: 'clipforge_remove_silences',
    description: 'Run FFmpeg audio energy silence detection on a clip and automatically ripple-cut dead air / awkward pauses.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        clipId: { type: 'string' },
        noiseDb: { type: 'number', default: -32 },
        minDuration: { type: 'number', default: 0.45 },
      },
      required: ['clipId'],
    },
  },
  {
    name: 'clipforge_auto_captions',
    description: 'Run local D-drive Whisper ASR on a clip to generate timed subtitles directly on track T1.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        clipId: { type: 'string' },
        model: { type: 'string', default: 'base' },
        language: { type: 'string', default: 'zh' },
      },
      required: ['clipId'],
    },
  },
  {
    name: 'clipforge_export_video',
    description: 'Start FFmpeg multi-track production export to D:\\antigravity\\ClipForge\\data\\exports.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        format: { type: 'string', enum: ['mp4', 'mov', 'webm', 'gif', 'mp3', 'wav', 'srt'], default: 'mp4' },
        resolution: { type: 'string', enum: ['720p', '1080p', '4k'], default: '1080p' },
        filename: { type: 'string' },
      },
    },
  },
];

async function api(method, endpoint, body) {
  const resp = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
  return data;
}

async function resolveProjectId(id) {
  if (id) return id;
  const { projects } = await api('GET', '/api/projects');
  if (!projects || projects.length === 0) throw new Error('No ClipForge project available');
  return projects[0].id;
}

async function handleToolCall(name, args = {}) {
  switch (name) {
    case 'clipforge_list_projects':
      return api('GET', '/api/projects');
    case 'clipforge_get_state': {
      const pid = await resolveProjectId(args.projectId);
      return api('GET', `/api/projects/${pid}/ai-context`);
    }
    case 'clipforge_import_media': {
      const pid = await resolveProjectId(args.projectId);
      return api('POST', `/api/projects/${pid}/media/import-local`, {
        filePath: args.filePath,
        addToTimeline: args.addToTimeline !== false,
      });
    }
    case 'clipforge_execute_actions': {
      const pid = await resolveProjectId(args.projectId);
      return api('POST', `/api/projects/${pid}/actions`, { actions: args.actions, source: 'mcp' });
    }
    case 'clipforge_remove_silences': {
      const pid = await resolveProjectId(args.projectId);
      return api('POST', `/api/projects/${pid}/tools/silence-cut`, args);
    }
    case 'clipforge_auto_captions': {
      const pid = await resolveProjectId(args.projectId);
      return api('POST', `/api/projects/${pid}/tools/auto-captions`, args);
    }
    case 'clipforge_export_video': {
      const pid = await resolveProjectId(args.projectId);
      return api('POST', `/api/projects/${pid}/export`, args);
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = req;
  try {
    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'clipforge-mcp', version: '1.0.0' },
        },
      });
    } else if (method === 'notifications/initialized') {
      // no response needed
    } else if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    } else if (method === 'tools/call') {
      const result = await handleToolCall(params.name, params.arguments || {});
      send({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] },
      });
    } else if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (id !== undefined) {
      send({
        jsonrpc: '2.0',
        id,
        result: { isError: true, content: [{ type: 'text', text: `Error: ${err.message}` }] },
      });
    }
  }
});

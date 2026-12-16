# ClipForge — 专业 AI-Native 本地视频剪辑工作站

ClipForge 是一款 **100% 本地可控、零会员墙、零水印、零 C 盘污染、天然 AI-Native** 的跨轨道非编视频剪辑桌面软件。融合剪映专业版的高效易用与 Premiere Pro 的专业快捷键习惯，内置 WebGL2 GPU 实时着色器预览、Intel QSV 硬件加速导出、离线素材库以及标准 MCP 服务端。

## 核心特性

- **零 C 盘污染**：工程、媒体、代理缓存、缩略图/波形缓存、Whisper 模型、导出成片以及 Electron/Chromium 自身运行缓存全部默认定向至 D 盘，并内置实时磁盘统计与一键瘦身清理。
- **GPU 双管线加速**：
  - 预览层：WebGL2 Fragment Shader 单次硬件加速渲染（Lumetri 调色、锐化、暗角、YCbCr 绿幕抠像去溢色、人像双边磨皮美颜）。
  - 导出层：FFmpeg 支持 Intel QuickSync (`h264_qsv`) 硬件编码，不兼容时自动无感回退 `libx264`。
- **专业多轨剪辑 + 双键位**：
  - 无限视频/画中画/音频/字幕轨、胶片缩略图、真实音频波形、磁吸对齐、波纹联动、属性关键帧动画、变速/倒放/定格、6 种转场。
  - 一键切换 **剪映键位 / Premiere Pro 键位**，支持 `J/K/L` 穿梭播放与 `Ctrl+K` 命令面板。
- **效率与智能工具**：
  - FFmpeg 音频能量**一键去静音气口**、**BGM 智能人声闪避 (Sidechain Ducking)**、音频节拍自动踩点、本地 `faster-whisper` 免费语音识别字幕 + **文本反剪画面**、SRT 导入导出。
- **离线素材中心 + 免版权在线库**：
  - 内置 16 套网红花字、10 套透明 RGBA 贴纸/电影遮幅、10 套 48kHz 无损 WAV 常用音效 (SFX)、6 套一键成片模板。
  - 支持填入免费的 Pexels / Pixabay API Key 在线检索 4K 免版权素材一键下载到 D 盘上轨。
- **真正 AI-Native（适配 Antigravity / GPT / Gemini / Claude / Ollama）**：
  - 明文开放 JSON 工程协议（`clipforge.project.v1`）。
  - 内置标准 **MCP Server**（`app/server/mcp-server.mjs`）+ REST Action API + WebSocket 实时同步刷新，外部 AI 修改时间线后界面即时呈现且支持一键 `Ctrl+Z` 撤销。

## 快速开发与打包

```bash
# 1. 安装依赖
npm --prefix app/server install
npm --prefix app/client install
npm --prefix app/desktop install

# 2. 构建前端
npm --prefix app/client run build

# 3. 启动本地服务（默认 http://127.0.0.1:3210）
node app/server/index.mjs

# 4. 打包 Windows 原生绿色桌面版（内置 FFmpeg 需放置在 engine/ffmpeg/）
npm --prefix app/desktop run pack:dir
```

## MCP 接入示例（Antigravity / Claude Desktop / Cursor）

```json
{
  "mcpServers": {
    "clipforge": {
      "command": "node",
      "args": ["D:\\antigravity\\ClipForge\\app\\server\\mcp-server.mjs"],
      "env": {
        "CLIPFORGE_URL": "http://127.0.0.1:3210"
      }
    }
  }
}
```

import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Frame, Gauge, Maximize, Mic, Minimize, Pause, Play, SkipBack, SkipForward, StepBack, StepForward, Volume2, VolumeX, Zap,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore.js';
import { formatTimecode, interpolateKeyframes } from '../utils/timecode.js';
import { durationOf, findSelection, togglePlayback, stepFrame } from '../utils/editor.js';
import { getGPUProcessor } from '../utils/gpuRenderer.js';
import { AspectPicker, Brand, FpsPicker } from './Controls.jsx';
import { PillButton, PillGroup, PillSep } from './GlassLite.jsx';

const VoiceoverBar = lazy(() => import('./VoiceoverBar.jsx'));

function hexToRgb(hex = '#00ff00') {
  const c = hex.replace('#', '');
  return [
    parseInt(c.slice(0, 2) || '00', 16),
    parseInt(c.slice(2, 4) || 'ff', 16),
    parseInt(c.slice(4, 6) || '00', 16),
  ];
}

export default function MonitorCanvas() {
  const {
    project,
    playhead,
    isPlaying,
    shuttleRate,
    selectedClipId,
    useProxy,
    showSafeZone,
    setPlayhead,
    setIsPlaying,
    toggleUseProxy,
    toggleSafeZone,
    executeActions,
    updateProjectLocal,
  } = useEditorStore();

  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const mediaElementsRef = useRef(new Map()); // key: `${clipId}_${proxy}` -> HTMLVideoElement | HTMLImageElement | HTMLAudioElement
  const offscreenRef = useRef(null);
  const [monitorMuted, setMonitorMuted] = useState(false);
  const [voiceoverOpen, setVoiceoverOpen] = useState(false);
  const [recordingMute, setRecordingMute] = useState(false);
  const [frameTick, setFrameTick] = useState(0);
  const gpuProcessor = useMemo(() => getGPUProcessor(), []);
  const [useGPU, setUseGPU] = useState(() => getGPUProcessor().ready);
  const effectiveMuted = monitorMuted || recordingMute;

  const fps = project?.settings?.fps || 30;
  const projW = project?.settings?.width || 1920;
  const projH = project?.settings?.height || 1080;

  const totalDuration = useMemo(() => durationOf(project), [project]);

  const mediaMap = useMemo(() => {
    const map = new Map();
    for (const m of project?.media || []) map.set(m.id, m);
    return map;
  }, [project?.media]);

  // Helper: get or create hidden HTMLVideo/Audio/Image element per clip
  const getMediaElement = (clip, media) => {
    if (!media) return null;
    const proxyFlag = useProxy && media.proxyStatus === 'ready' ? '1' : '0';
    const key = `${clip.id}_${media.id}_${proxyFlag}`;
    let el = mediaElementsRef.current.get(key);
    if (!el) {
      const url = `/api/media/${project.id}/${media.id}/stream?proxy=${proxyFlag}`;
      const triggerRedraw = () => setFrameTick((n) => (n + 1) % 100000);
      if (media.type === 'image') {
        el = new Image();
        el.crossOrigin = 'anonymous';
        el.addEventListener('load', triggerRedraw);
        el.src = url;
      } else if (media.type === 'audio') {
        el = document.createElement('audio');
        el.crossOrigin = 'anonymous';
        el.preload = 'auto';
        el.src = url;
      } else {
        el = document.createElement('video');
        el.crossOrigin = 'anonymous';
        el.preload = 'auto';
        el.playsInline = true;
        el.muted = true;
        el.addEventListener('loadeddata', triggerRedraw);
        el.addEventListener('canplay', triggerRedraw);
        el.addEventListener('seeked', triggerRedraw);
        el.src = url;
        el.load();
      }
      mediaElementsRef.current.set(key, el);
    }
    return el;
  };

  // Cleanup removed clip elements
  useEffect(() => {
    if (!project) return;
    const validIds = new Set();
    for (const t of project.tracks) {
      for (const c of t.clips) validIds.add(c.id);
    }
    for (const [key, el] of mediaElementsRef.current.entries()) {
      const clipId = key.split('_')[0] + '_' + key.split('_')[1];
      if (!validIds.has(clipId)) {
        if (el.pause) el.pause();
        mediaElementsRef.current.delete(key);
      }
    }
  }, [project]);

  // Playback Clock Loop
  useEffect(() => {
    if (!isPlaying) {
      for (const el of mediaElementsRef.current.values()) {
        if (el.pause && !el.paused) el.pause();
      }
      return;
    }
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const state = useEditorStore.getState();
      const nextTime = state.playhead + dt * (state.shuttleRate || 1);
      if (nextTime >= totalDuration && (state.shuttleRate || 1) > 0) {
        state.setPlayhead(totalDuration);
        state.setIsPlaying(false);
        return;
      }
      if (nextTime <= 0 && (state.shuttleRate || 1) < 0) {
        state.setPlayhead(0);
        state.setIsPlaying(false);
        return;
      }
      state.setPlayhead(nextTime);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration]);

  // Real-time Compositor Draw + Media Sync
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !project) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Render internal resolution capped nicely for buttery 60fps on Intel UHD
    const maxRenderSide = 1280;
    const scaleDown = Math.min(1, maxRenderSide / Math.max(projW, projH));
    const cw = Math.round(projW * scaleDown);
    const ch = Math.round(projH * scaleDown);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    ctx.save();
    ctx.fillStyle = project.settings?.backgroundColor || '#000000';
    ctx.fillRect(0, 0, cw, ch);

    // Check if dialogue is actively speaking right now (for real-time preview Auto-Ducking!)
    const duckEnabled = Boolean(project.settings?.autoDucking?.enabled);
    let dialogueActive = false;
    if (duckEnabled) {
      for (const t of project.tracks) {
        if (t.role === 'dialogue' && !t.muted) {
          for (const c of t.clips) {
            if (!c.audio?.muted && playhead >= c.start && playhead <= c.start + c.duration) {
              dialogueActive = true;
              break;
            }
          }
        }
      }
    }

    // Track active clip keys so inactive media gets paused
    const activeElements = new Set();

    // Render Video/Image tracks bottom-to-top
    const videoTracks = [...project.tracks].filter((t) => t.type === 'video' && !t.hidden).reverse();
    for (const track of videoTracks) {
      for (const clip of track.clips) {
        if (playhead < clip.start || playhead > clip.start + clip.duration) continue;
        const media = mediaMap.get(clip.mediaId);
        if (!media) continue;
        const el = getMediaElement(clip, media);
        if (!el) continue;
        activeElements.add(el);

        const localT = playhead - clip.start;
        const speed = clip.speed || 1;
        const targetSourceTime = clip.reversed
          ? Math.max(0, (clip.sourceStart + clip.duration * speed) - localT * speed)
          : Math.max(0, (clip.sourceStart || 0) + localT * speed);

        if (media.type === 'video') {
          if (el.readyState >= 1) {
            const clampedTarget = Math.max(0, Math.min(Math.max(0, media.duration - 0.04), targetSourceTime));
            const drift = Math.abs((el.currentTime || 0) - clampedTarget);
            if ((!isPlaying && drift > 0.03) || (isPlaying && drift > 0.25) || (clip.reversed && drift > 0.03)) {
              try { el.currentTime = clampedTarget; } catch { /* ignore */ }
            }
          }
          const duckFactor = duckEnabled && track.role === 'music' && dialogueActive ? 0.25 : 1;
          const baseVol = Math.max(0, Math.min(1, ((clip.audio?.volume ?? 100) / 100) * duckFactor));
          el.muted = effectiveMuted || track.muted || Boolean(clip.audio?.muted) || !isPlaying;
          el.volume = baseVol;
          el.playbackRate = Math.max(0.25, Math.min(4, Math.abs(speed * (shuttleRate || 1))));
          if (isPlaying && !clip.reversed && el.paused && el.readyState >= 2) {
            el.play().catch(() => {});
          }
        }

        // Draw frame if ready
        const ready = media.type === 'image' ? (el.complete && el.naturalWidth > 0) : (el.readyState >= 2 && el.videoWidth > 0);
        if (!ready) continue;

        const natW = media.type === 'image' ? el.naturalWidth : el.videoWidth;
        const natH = media.type === 'image' ? el.naturalHeight : el.videoHeight;

        const tr = clip.transform || {};
        const kf = clip.keyframes || {};
        const kfScale = interpolateKeyframes(kf, 'scale', localT, tr.scale ?? 100) / 100;
        const kfX = interpolateKeyframes(kf, 'x', localT, tr.x ?? 0);
        const kfY = interpolateKeyframes(kf, 'y', localT, tr.y ?? 0);
        const kfRot = interpolateKeyframes(kf, 'rotation', localT, tr.rotation ?? 0);
        let kfOpacity = interpolateKeyframes(kf, 'opacity', localT, tr.opacity ?? 100) / 100;

        // Transition In live preview
        let extraX = 0;
        let extraScale = 1;
        let flashOverlay = null;
        if (clip.transitionIn && clip.transitionIn.type !== 'none') {
          const td = Math.max(0.05, Math.min(clip.duration * 0.5, clip.transitionIn.duration || 0.5));
          if (localT < td) {
            const p = localT / td;
            const eased = p * (2 - p);
            if (clip.transitionIn.type === 'dissolve') kfOpacity *= eased;
            else if (clip.transitionIn.type === 'fadeblack') flashOverlay = { color: '#000000', alpha: 1 - eased };
            else if (clip.transitionIn.type === 'fadewhite') flashOverlay = { color: '#FFFFFF', alpha: 1 - eased };
            else if (clip.transitionIn.type === 'slideleft') extraX = cw * (1 - eased);
            else if (clip.transitionIn.type === 'slideright') extraX = -cw * (1 - eased);
            else if (clip.transitionIn.type === 'zoom') { extraScale = 0.78 + 0.22 * eased; kfOpacity *= eased; }
          }
        }

        // Fit inside canvas while respecting aspect ratio
        const fitScale = Math.min(cw / natW, ch / natH);
        const drawW = natW * fitScale * kfScale * extraScale;
        const drawH = natH * fitScale * kfScale * extraScale;
        const cx = cw / 2 + (kfX / 100) * (cw / 2) + extraX;
        const cy = ch / 2 + (kfY / 100) * (ch / 2);

        // Check if WebGL2 GPU Shader pass can accelerate grading / beauty / sharpness / chroma key / vignette
        const col = clip.color || {};
        const needsGpuPass = Boolean(
          useGPU && gpuProcessor.ready && (
            clip.chromaKey?.enabled ||
            Math.abs(col.exposure || 0) > 0.005 ||
            Math.abs(col.contrast || 0) > 0.5 ||
            Math.abs(col.saturation || 0) > 0.5 ||
            Math.abs(col.temperature || 0) > 0.5 ||
            Math.abs(col.tint || 0) > 0.5 ||
            (col.sharpness || 0) > 1 ||
            (col.vignette || 0) > 1 ||
            (col.skinSmooth || 0) > 0.5 ||
            (col.skinBright || 0) > 0.5
          )
        );

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, kfOpacity));
        ctx.translate(cx, cy);
        if (kfRot) ctx.rotate((kfRot * Math.PI) / 180);
        ctx.scale(tr.flipH ? -1 : 1, tr.flipV ? -1 : 1);

        // Optional border radius clip
        if (tr.borderRadius > 0) {
          const r = Math.min(drawW, drawH) * (tr.borderRadius / 200);
          ctx.beginPath();
          ctx.roundRect(-drawW / 2, -drawH / 2, drawW, drawH, r);
          ctx.clip();
        }

        if (needsGpuPass) {
          // Single-pass WebGL2 GPU Fragment Shader (10x faster than CPU getImageData + ctx.filter!)
          const gpuCanvas = gpuProcessor.processFrame(el, Math.max(drawW, 320), Math.max(drawH, 180), clip);
          if (gpuCanvas) {
            ctx.drawImage(gpuCanvas, -drawW / 2, -drawH / 2, drawW, drawH);
          } else {
            ctx.drawImage(el, -drawW / 2, -drawH / 2, drawW, drawH);
          }
        } else {
          // Fast Canvas 2D path (avoid setting no-op ctx.filter which forces Skia offscreen surface)
          const brightness = Math.max(0.1, 1 + (col.exposure || 0) * 0.6);
          const contrast = Math.max(0.2, 1 + (col.contrast || 0) / 100);
          const saturate = Math.max(0, 1 + (col.saturation || 0) / 100);
          const sepia = col.temperature > 0 ? (col.temperature / 140) : 0;
          const hueRotate = (col.tint || 0) * 0.6 + (col.temperature < 0 ? col.temperature * 0.35 : 0);
          const has2dFilter = Math.abs(brightness - 1) > 0.005 || Math.abs(contrast - 1) > 0.005 || Math.abs(saturate - 1) > 0.005 || sepia > 0.005 || Math.abs(hueRotate) > 0.1;
          ctx.filter = has2dFilter
            ? `brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)}) saturate(${saturate.toFixed(2)}) sepia(${sepia.toFixed(2)}) hue-rotate(${hueRotate.toFixed(1)}deg)`
            : 'none';

          if (clip.chromaKey?.enabled) {
            if (!offscreenRef.current) offscreenRef.current = document.createElement('canvas');
            const off = offscreenRef.current;
            const kw = Math.min(480, Math.round(drawW));
            const kh = Math.min(270, Math.round(drawH));
            if (kw > 0 && kh > 0) {
              off.width = kw;
              off.height = kh;
              const octx = off.getContext('2d', { willReadFrequently: true });
              octx.drawImage(el, 0, 0, kw, kh);
              const imgData = octx.getImageData(0, 0, kw, kh);
              const d = imgData.data;
              const [kr, kg, kb] = hexToRgb(clip.chromaKey.color || '#00ff00');
              const thresh = (clip.chromaKey.similarity ?? 28) * 3.8;
              const smooth = Math.max(1, (clip.chromaKey.smoothness ?? 12) * 2.5);
              for (let i = 0; i < d.length; i += 4) {
                const dist = Math.hypot(d[i] - kr, d[i + 1] - kg, d[i + 2] - kb);
                if (dist < thresh) {
                  d[i + 3] = 0;
                } else if (dist < thresh + smooth) {
                  d[i + 3] = Math.round(((dist - thresh) / smooth) * d[i + 3]);
                }
              }
              octx.putImageData(imgData, 0, 0);
              ctx.drawImage(off, -drawW / 2, -drawH / 2, drawW, drawH);
            }
          } else {
            ctx.drawImage(el, -drawW / 2, -drawH / 2, drawW, drawH);
          }
        }
        ctx.restore();

        // Vignette fallback overlay only when Canvas 2D path ran
        if (!needsGpuPass && (col.vignette || 0) > 2) {
          ctx.save();
          const grad = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.28, cw / 2, ch / 2, Math.max(cw, ch) * 0.72);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, col.vignette / 110)})`);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, cw, ch);
          ctx.restore();
        }

        if (flashOverlay) {
          ctx.save();
          ctx.globalAlpha = flashOverlay.alpha;
          ctx.fillStyle = flashOverlay.color;
          ctx.fillRect(0, 0, cw, ch);
          ctx.restore();
        }

        // Subtle selection transform frame when paused
        if (clip.id === selectedClipId && !isPlaying) {
          ctx.save();
          ctx.translate(cx, cy);
          if (kfRot) ctx.rotate((kfRot * Math.PI) / 180);
          ctx.strokeStyle = 'rgba(95, 241, 220, 0.97)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([]);
          ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();
        }
      }
    }

    // Sync dedicated audio tracks
    for (const track of project.tracks.filter((t) => t.type === 'audio')) {
      for (const clip of track.clips) {
        if (playhead < clip.start || playhead > clip.start + clip.duration) continue;
        const media = mediaMap.get(clip.mediaId);
        if (!media) continue;
        const el = getMediaElement(clip, media);
        if (!el) continue;
        activeElements.add(el);

        const localT = playhead - clip.start;
        const speed = clip.speed || 1;
        const targetTime = Math.max(0, (clip.sourceStart || 0) + localT * speed);
        if (el.readyState >= 1 && (!isPlaying || Math.abs(el.currentTime - targetTime) > 0.25)) {
          try { el.currentTime = Math.min(media.duration - 0.03, targetTime); } catch { /* ignore */ }
        }
        const duckFactor = duckEnabled && track.role === 'music' && dialogueActive ? 0.24 : 1;
        el.muted = monitorMuted || track.muted || Boolean(clip.audio?.muted) || !isPlaying;
        el.volume = Math.max(0, Math.min(1, ((clip.audio?.volume ?? 100) / 100) * duckFactor));
        el.playbackRate = Math.max(0.25, Math.min(4, Math.abs(speed * (shuttleRate || 1))));
        if (isPlaying && el.paused && el.readyState >= 2) {
          el.play().catch(() => {});
        }
      }
    }

    // Pause inactive media
    for (const el of mediaElementsRef.current.values()) {
      if (!activeElements.has(el) && el.pause && !el.paused) {
        el.pause();
      }
    }

    // Render Subtitle / Text Tracks on top
    for (const track of project.tracks.filter((t) => t.type === 'text' && !t.hidden)) {
      for (const clip of track.clips) {
        if (playhead < clip.start || playhead > clip.start + clip.duration) continue;
        const tx = clip.text || {};
        if (!tx.content?.trim()) continue;

        const localT = playhead - clip.start;
        const remT = clip.duration - localT;
        let alpha = (clip.transform?.opacity ?? 100) / 100;
        let scaleAnim = 1;
        let yOffset = 0;
        let visibleText = tx.content;

        if (tx.animation === 'fade') {
          if (localT < 0.18) alpha *= localT / 0.18;
          if (remT < 0.18) alpha *= remT / 0.18;
        } else if (tx.animation === 'pop' && localT < 0.18) {
          scaleAnim = 0.72 + 0.28 * (localT / 0.18);
        } else if (tx.animation === 'slideup' && localT < 0.22) {
          const p = localT / 0.22;
          yOffset = 24 * (1 - p);
          alpha *= p;
        } else if (tx.animation === 'typewriter') {
          const chars = Math.max(1, Math.ceil((localT / Math.max(0.3, clip.duration * 0.75)) * tx.content.length));
          visibleText = tx.content.slice(0, chars);
        }

        const fontSize = Math.round((tx.fontSize || 48) * (ch / 1080));
        const px = cw / 2 + ((clip.transform?.x || 0) / 100) * (cw / 2);
        const py = ((tx.yPercent ?? 84) / 100) * ch + ((clip.transform?.y || 0) / 100) * (ch / 2) + yOffset;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        ctx.translate(px, py);
        ctx.scale(scaleAnim, scaleAnim);
        ctx.font = `${tx.fontWeight || 700} ${fontSize}px "${tx.fontFamily || 'Microsoft YaHei'}", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const lines = visibleText.split('\n');
        const lineH = fontSize * 1.28;
        const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width));
        const boxH = lines.length * lineH + fontSize * 0.36;
        const boxW = maxW + fontSize * 0.7;

        if ((tx.bgOpacity ?? 45) > 0) {
          ctx.fillStyle = tx.bgColor || '#000000';
          ctx.globalAlpha = Math.max(0, Math.min(1, alpha * ((tx.bgOpacity ?? 45) / 100)));
          ctx.beginPath();
          ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 6);
          ctx.fill();
          ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        }

        lines.forEach((line, idx) => {
          const ly = (idx - (lines.length - 1) / 2) * lineH;
          if (tx.shadow) {
            ctx.shadowColor = 'rgba(0,0,0,0.75)';
            ctx.shadowBlur = 8;
            ctx.shadowOffsetY = 2;
          }
          if ((tx.strokeWidth ?? 3) > 0) {
            ctx.strokeStyle = tx.strokeColor || '#000000';
            ctx.lineWidth = (tx.strokeWidth ?? 3) * (ch / 1080) * 1.6;
            ctx.lineJoin = 'round';
            ctx.strokeText(line, 0, ly);
          }
          ctx.fillStyle = tx.color || '#FFFFFF';
          ctx.fillText(line, 0, ly);
        });
        ctx.restore();
      }
    }

    // Optional Safe-Area Overlay (Douyin / Xiaohongshu / Broadcast Action Safe)
    if (showSafeZone) {
      ctx.save();
      ctx.strokeStyle = 'rgba(249, 253, 255, 0.76)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 4]);
      if (project.settings.aspectRatio === '9:16') {
        // Douyin right buttons + bottom caption safe margin
        ctx.strokeRect(cw * 0.06, ch * 0.11, cw * 0.78, ch * 0.67);
      } else {
        ctx.strokeRect(cw * 0.08, ch * 0.08, cw * 0.84, ch * 0.84);
      }
      // Center crosshair
      ctx.beginPath();
      ctx.moveTo(cw / 2 - 12, ch / 2);
      ctx.lineTo(cw / 2 + 12, ch / 2);
      ctx.moveTo(cw / 2, ch / 2 - 12);
      ctx.lineTo(cw / 2, ch / 2 + 12);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [project, playhead, isPlaying, shuttleRate, selectedClipId, useProxy, useGPU, gpuProcessor, showSafeZone, effectiveMuted, mediaMap, projW, projH, frameTick]);

  // Direct-on-Canvas drag to reposition selected clip!
  const handleCanvasPointerDown = (e) => {
    if (!selectedClipId || !project || e.button !== 0 || !movable) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    let initX = 0;
    let initY = 0;
    for (const t of project.tracks) {
      const c = t.clips.find((x) => x.id === selectedClipId);
      if (c) {
        initX = c.transform?.x || 0;
        initY = c.transform?.y || 0;
        break;
      }
    }

    const onMove = (ev) => {
      const dxPct = ((ev.clientX - startX) / (rect.width / 2)) * 100;
      const dyPct = ((ev.clientY - startY) / (rect.height / 2)) * 100;
      updateProjectLocal((draft) => {
        for (const t of draft.tracks) {
          const c = t.clips.find((x) => x.id === selectedClipId);
          if (c) {
            let nx = Math.round((initX + dxPct) * 10) / 10;
            let ny = Math.round((initY + dyPct) * 10) / 10;
            if (Math.abs(nx) < 2) nx = 0;
            if (Math.abs(ny) < 2) ny = 0;
            c.transform.x = nx;
            c.transform.y = ny;
          }
        }
      }, { recordUndo: false });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const viewer = useRef(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const changed = () => setExpanded(document.fullscreenElement === viewer.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const { clip: active, track } = findSelection(project, selectedClipId);
  const movable = active && !track?.locked && !track?.hidden && active.type !== 'audio'
    && playhead >= active.start && playhead <= active.start + active.duration && !isPlaying;
  const toggleExpand = () => {
    const op = expanded ? document.exitFullscreen() : viewer.current.requestFullscreen();
    op?.catch(() => useEditorStore.getState().pushToast('当前窗口无法全屏预览', 'error'));
  };
  const seek = time => { setIsPlaying(false); setPlayhead(time); };
  const hasClips = totalDuration > 0;
  const ratio = project?.settings?.aspectRatio || '16:9';
  return <section ref={viewer} className="panel viewer" aria-label="播放器">
    <div className="pane-title viewer-top">
      <h2>播放器</h2>
      <div className="view-options">
        <PillGroup size="sm" aria-label="预览选项">
          {gpuProcessor.ready && (
            <PillButton
              aria-label={`WebGL2 GPU 实时着色器加速 (${gpuProcessor.rendererName})`}
              aria-pressed={useGPU}
              title={`WebGL2 GPU 实时着色器加速 (${gpuProcessor.rendererName})`}
              onClick={() => setUseGPU((v) => !v)}
              active={useGPU}
            >
              <Zap size={14}/>
              <span>GPU</span>
            </PillButton>
          )}
          <PillButton
            aria-label="优先使用代理文件预览"
            aria-pressed={useProxy}
            title="优先使用代理文件预览"
            onClick={toggleUseProxy}
            active={useProxy}
          >
            <Gauge size={14}/>
            <span>{useProxy ? '流畅' : '原片'}</span>
          </PillButton>
          <PillButton
            aria-label="显示安全区"
            aria-pressed={showSafeZone}
            title="显示安全区"
            onClick={toggleSafeZone}
            active={showSafeZone}
          >
            <Frame size={14}/>
            <span>安全区</span>
          </PillButton>
        </PillGroup>
        <AspectPicker value={ratio} disabled={!project} onChange={aspectRatio => executeActions([{type:'set_aspect_ratio',aspectRatio}])}/>
      </div>
    </div>
    <div className="stage" ref={containerRef}>
      <div className="video-frame" style={{ '--frame-ratio': projW / projH }}>
        <canvas ref={canvasRef} aria-label="视频预览" onPointerDown={handleCanvasPointerDown}
          className={movable ? 'movable' : ''} onDoubleClick={toggleExpand}/>
        {project && !hasClips && <div className="empty-frame"><Brand size={60}/><span>ClipForge</span></div>}
      </div>
      {isPlaying && shuttleRate !== 1 && <span className="speed-overlay">{shuttleRate}×</span>}
    </div>
    <div className="scrub-zone">
      <input aria-label="播放进度" type="range" className="player-scrub" min="0" max={totalDuration || 1}
        step="any" disabled={!hasClips} value={Math.min(playhead, totalDuration)} onChange={e => seek(+e.target.value)}
        style={{'--progress': `${Math.min(100, playhead / (totalDuration || 1) * 100)}%`}}/>
    </div>
    <footer className="transport">
      <div className="player-time mono">
        <span className="accent" title="当前时间">{formatTimecode(playhead, fps)}</span>
        <span className="time-slash">/</span>
        <span className="duration" title="项目时长">{formatTimecode(totalDuration, fps)}</span>
      </div>
      <div className="play-cluster">
        <PillGroup size="md" aria-label="播放控制">
          <PillButton className="jump icon-only" aria-label="跳到开头" title="跳到开头  (Home)" onClick={() => seek(0)}>
            <SkipBack size={16}/>
          </PillButton>
          <PillButton className="icon-only" aria-label="上一帧" title="上一帧  (←)" onClick={() => stepFrame(useEditorStore.getState(), -1)}>
            <StepBack size={16}/>
          </PillButton>
          <PillSep />
          <PillButton
            aria-label={isPlaying ? '暂停' : '播放'}
            title={isPlaying ? '暂停  (Space)' : '播放  (Space)'}
            onClick={() => togglePlayback(useEditorStore.getState())}
            active
            className="icon-only"
          >
            {isPlaying ? <Pause size={18} fill="currentColor"/> : <Play size={18} fill="currentColor"/>}
          </PillButton>
          <PillSep />
          <PillButton className="icon-only" aria-label="下一帧" title="下一帧  (→)" onClick={() => stepFrame(useEditorStore.getState(), 1)}>
            <StepForward size={16}/>
          </PillButton>
          <PillButton className="jump icon-only" aria-label="跳到结尾" title="跳到结尾  (End)" onClick={() => seek(totalDuration)}>
            <SkipForward size={16}/>
          </PillButton>
        </PillGroup>
      </div>
      <div className="player-right">
        <FpsPicker
          value={fps}
          disabled={!project}
          onChange={(newFps) => executeActions([{ type: 'set_fps', fps: newFps }])}
        />
        <PillGroup size="sm" aria-label="音频与全屏">
          <PillButton
            aria-label="实时跟画配音 (麦克风录音)"
            aria-pressed={voiceoverOpen}
            title="实时跟画配音 (麦克风录音)"
            onClick={() => setVoiceoverOpen((v) => !v)}
            active={voiceoverOpen}
            className="icon-only"
          >
            <Mic size={15}/>
          </PillButton>
          <PillButton
            aria-label={monitorMuted ? '取消预览静音' : '预览静音'}
            aria-pressed={monitorMuted}
            title={monitorMuted ? '取消预览静音' : '预览静音'}
            onClick={() => setMonitorMuted(v => !v)}
            danger={monitorMuted}
            className="icon-only"
          >
            {monitorMuted ? <VolumeX size={15}/> : <Volume2 size={15}/>}
          </PillButton>
          <PillButton
            aria-label={expanded ? '退出全屏预览' : '全屏预览'}
            title={expanded ? '退出全屏预览' : '全屏预览'}
            onClick={toggleExpand}
            className="icon-only"
          >
            {expanded ? <Minimize size={15}/> : <Maximize size={15}/>}
          </PillButton>
        </PillGroup>
      </div>
    </footer>
    {voiceoverOpen && (
      <Suspense fallback={null}>
        <VoiceoverBar
          onClose={() => {
            setRecordingMute(false);
            setVoiceoverOpen(false);
          }}
          onRecordingChange={setRecordingMute}
        />
      </Suspense>
    )}
  </section>;
}

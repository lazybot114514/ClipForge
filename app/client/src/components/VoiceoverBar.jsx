import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore.js';
import { apiRequest } from '../utils/timecode.js';

export default function VoiceoverBar({ onClose, onRecordingChange }) {
  const isDesktopApp = Boolean(typeof window !== 'undefined' && window.clipforgeDesktop?.isDesktop);
  const { project, setIsPlaying, setPlayhead, pushToast } = useEditorStore();
  const [nativeDevices, setNativeDevices] = useState([]);
  const [selectedDevice, setSelectedDevice] = useState('');
  const [captureMode, setCaptureMode] = useState(isDesktopApp ? 'native' : 'browser'); // browser mode uses Chrome/Edge standard mic API first
  const [status, setStatus] = useState('idle'); // 'idle' | 'countdown' | 'recording' | 'saving'
  const [countdown, setCountdown] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [vuLevel, setVuLevel] = useState(0); // 0..1

  const [useCountdown, setUseCountdown] = useState(true);
  const [syncPlayback, setSyncPlayback] = useState(true);
  const [muteMonitor, setMuteMonitor] = useState(true);
  const [autoCaptions, setAutoCaptions] = useState(false);

  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(0);
  const timerRef = useRef(null);
  const startTimeRef = useRef(0);
  const recStartWallRef = useRef(0);
  const nativeRecIdRef = useRef(null);

  // Load available audio input devices (prefer browser enumeration in Chrome/Edge, native DirectShow in Electron)
  useEffect(() => {
    let active = true;
    const loadDevices = async () => {
      if (!isDesktopApp) {
        try {
          if (navigator.mediaDevices?.enumerateDevices) {
            const list = await navigator.mediaDevices.enumerateDevices();
            const mics = list.filter((d) => d.kind === 'audioinput').map((d, i) => d.label || `系统麦克风 ${i + 1}`);
            if (active && mics.length) {
              setNativeDevices(mics);
              const preferred = mics.find((d) => /麦克风阵列|Microphone Array|智音/i.test(d)) || mics[0];
              setSelectedDevice(preferred);
              setCaptureMode('browser');
            }
          }
        } catch { /* ignore */ }
      }
      try {
        const res = await apiRequest('/api/audio/devices');
        if (active && res.devices?.length) {
          setNativeDevices(res.devices);
          const preferred = res.devices.find((d) => /麦克风阵列|Microphone Array|智音/i.test(d)) || res.devices[0];
          setSelectedDevice(preferred);
          setCaptureMode(isDesktopApp ? 'native' : 'browser');
          return;
        }
      } catch {
        // ignore
      }
      if (isDesktopApp) {
        try {
          if (navigator.mediaDevices?.enumerateDevices) {
            const list = await navigator.mediaDevices.enumerateDevices();
            const mics = list.filter((d) => d.kind === 'audioinput').map((d, i) => d.label || `麦克风 ${i + 1}`);
            if (active && mics.length) {
              setNativeDevices(mics);
              setSelectedDevice(mics[0]);
              setCaptureMode('browser');
            }
          }
        } catch { /* ignore */ }
      }
    };
    loadDevices();
    return () => {
      active = false;
      cleanupAudio();
    };
  }, [isDesktopApp]);

  useEffect(() => {
    onRecordingChange?.(status === 'recording' && muteMonitor);
  }, [status, muteMonitor, onRecordingChange]);

  const cleanupAudio = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (timerRef.current) clearInterval(timerRef.current);
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setVuLevel(0);
  };

  const tryOpenBrowserMic = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return null;
    // Try relaxed constraints first (Intel SST drivers reject echoCancellation:true & exact:'default')
    const attempts = [
      { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } },
      { audio: true },
    ];
    for (const constraints of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        // try next
      }
    }
    return null;
  };

  const startLiveRecording = async () => {
    if (!project) return;

    const beginCapture = async () => {
      const recStartPos = useEditorStore.getState().playhead;
      startTimeRef.current = recStartPos;
      recStartWallRef.current = performance.now();

      const startNativeCapture = async () => {
        const res = await apiRequest(`/api/projects/${project.id}/voiceover/native/start`, {
          method: 'POST',
          body: {
            deviceName: selectedDevice,
            startTime: recStartPos,
            autoCaptions,
          },
        });
        nativeRecIdRef.current = res.recId;
        setStatus('recording');
        if (syncPlayback) setIsPlaying(true);

        let phase = 0;
        timerRef.current = setInterval(() => {
          const dt = (performance.now() - recStartWallRef.current) / 1000;
          setElapsed(dt);
          phase += 0.45;
          setVuLevel(0.28 + Math.abs(Math.sin(phase)) * 0.42);
        }, 100);
      };

      // Desktop app: prefer native DirectShow first, silently fallback to browser capture
      if (captureMode === 'native') {
        try {
          await startNativeCapture();
          return;
        } catch {
          // silently fallback to Web Audio MediaRecorder below
        }
      }

      // Browser mode (Chrome/Edge) or Desktop fallback: standard Web Audio MediaRecorder with live VU meter
      const stream = await tryOpenBrowserMic();
      if (!stream) {
        // If browser capture failed in browser mode, try native DirectShow as second option
        if (captureMode !== 'native') {
          try {
            await startNativeCapture();
            return;
          } catch {
            // both paths failed
          }
        }
        setStatus('idle');
        pushToast(
          isDesktopApp
            ? '无法打开麦克风：若公司电脑装有安全软件，请改用「启动ClipForge-浏览器版.bat」或联系 IT 加白'
            : '无法打开麦克风，请在浏览器地址栏允许麦克风权限并确认系统录制设备已启用',
          'error'
        );
        return;
      }

      streamRef.current = stream;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        audioCtxRef.current = ctx;
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tickVu = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          setVuLevel(Math.min(1, Math.sqrt(sum / data.length) * 3.8));
          rafRef.current = requestAnimationFrame(tickVu);
        };
        rafRef.current = requestAnimationFrame(tickVu);
      } catch { /* ignore */ }

      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        setIsPlaying(false);
        cleanupAudio();
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) {
          setStatus('idle');
          pushToast('录音时间太短，未保存');
          return;
        }
        setStatus('saving');
        try {
          const fd = new FormData();
          fd.append('audio', blob, 'voiceover.webm');
          fd.append('startTime', String(startTimeRef.current));
          fd.append('autoCaptions', String(autoCaptions));
          const res = await apiRequest(`/api/projects/${project.id}/media/voiceover`, {
            method: 'POST',
            body: fd,
          });
          useEditorStore.setState({ project: res.project });
          if (res.clipId) useEditorStore.getState().selectClip(res.clipId);
          useEditorStore.getState().refreshStorage();
          setPlayhead(startTimeRef.current);
          pushToast(
            autoCaptions && res.captionCount > 0
              ? `配音已入「人声 A1」轨，并自动生成 ${res.captionCount} 条字幕`
              : `配音已保存至 D 盘并对齐到 ${startTimeRef.current.toFixed(1)}s（人声 A1 轨）`,
            'gold'
          );
        } catch (err) {
          pushToast(`保存配音失败：${err.message}`, 'error');
        } finally {
          setStatus('idle');
          setElapsed(0);
        }
      };

      recorder.start(250);
      setStatus('recording');
      if (syncPlayback) setIsPlaying(true);
      timerRef.current = setInterval(() => {
        setElapsed((performance.now() - recStartWallRef.current) / 1000);
      }, 100);
    };

    if (useCountdown) {
      setIsPlaying(false);
      setStatus('countdown');
      setCountdown(3);
      let left = 3;
      timerRef.current = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(timerRef.current);
          beginCapture();
        } else {
          setCountdown(left);
        }
      }, 1000);
    } else {
      beginCapture();
    }
  };

  const stopRecording = async () => {
    if (status === 'countdown') {
      if (timerRef.current) clearInterval(timerRef.current);
      cleanupAudio();
      setStatus('idle');
      return;
    }

    // Stop Native DirectShow recording
    if (nativeRecIdRef.current) {
      const recId = nativeRecIdRef.current;
      nativeRecIdRef.current = null;
      setIsPlaying(false);
      cleanupAudio();
      setStatus('saving');
      try {
        const res = await apiRequest(`/api/projects/${project.id}/voiceover/native/stop`, {
          method: 'POST',
          body: { recId },
        });
        useEditorStore.setState({ project: res.project });
        if (res.clipId) useEditorStore.getState().selectClip(res.clipId);
        useEditorStore.getState().refreshStorage();
        setPlayhead(startTimeRef.current);
        pushToast(
          autoCaptions && res.captionCount > 0
            ? `配音已入「人声 A1」轨，并自动生成 ${res.captionCount} 条字幕`
            : `原生硬件直录完成，已保存至 D 盘并对齐到 ${startTimeRef.current.toFixed(1)}s（人声 A1 轨）`,
          'gold'
        );
      } catch (err) {
        pushToast(`保存配音失败：${err.message}`, 'error');
      } finally {
        setStatus('idle');
        setElapsed(0);
      }
      return;
    }

    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const bars = 14;
  return (
    <div className="voiceover-bar" role="region" aria-label="实时跟画配音">
      <div className="vo-left">
        {status === 'recording' || status === 'countdown' ? (
          <button type="button" className="btn warning slim" onClick={stopRecording}>
            <Square size={13} fill="currentColor" />
            {status === 'countdown' ? `倒计时 ${countdown}… 取消` : `停止 (${elapsed.toFixed(1)}s)`}
          </button>
        ) : (
          <button
            type="button"
            className="btn main slim"
            disabled={status === 'saving' || !project}
            onClick={startLiveRecording}
          >
            {status === 'saving' ? <Loader2 size={14} className="animate-spin" /> : <Mic size={14} />}
            {status === 'saving' ? '保存入轨…' : '开始配音'}
          </button>
        )}

        {/* Live VU Level Meter */}
        <div className="vu-meter" title={captureMode === 'native' ? 'Windows 原生硬件直录（免驱动冲突）' : '实时麦克风音量'}>
          {Array.from({ length: bars }, (_, i) => {
            const thresh = (i + 1) / bars;
            const lit = vuLevel >= thresh * 0.85;
            const hot = i >= bars - 2;
            return (
              <span
                key={i}
                className={`vu-seg ${lit ? (hot ? 'hot' : 'lit') : ''}`}
              />
            );
          })}
        </div>

        <select
          aria-label="选择麦克风设备"
          className="field vo-device"
          value={selectedDevice}
          disabled={status !== 'idle'}
          onChange={(e) => setSelectedDevice(e.target.value)}
        >
          {nativeDevices.length === 0 ? (
            <option value="">系统默认麦克风</option>
          ) : (
            nativeDevices.map((name, idx) => (
              <option key={name + idx} value={name}>
                {name}
              </option>
            ))
          )}
        </select>
      </div>

      <div className="vo-options">
        <label title="开录时自动播放画面方便跟着口型/画面配音">
          <input type="checkbox" checked={syncPlayback} disabled={status !== 'idle'} onChange={(e) => setSyncPlayback(e.target.checked)} />
          跟画播放
        </label>
        <label title="录音前 3-2-1 倒计时准备">
          <input type="checkbox" checked={useCountdown} disabled={status !== 'idle'} onChange={(e) => setUseCountdown(e.target.checked)} />
          3s 倒计时
        </label>
        <label title="录音时静音播放器防外放串音回声">
          <input type="checkbox" checked={muteMonitor} onChange={(e) => setMuteMonitor(e.target.checked)} />
          防串音
        </label>
        <label title="录完自动调用本地 Whisper 识别成中文字幕">
          <input type="checkbox" checked={autoCaptions} disabled={status !== 'idle'} onChange={(e) => setAutoCaptions(e.target.checked)} />
          录完转字幕
        </label>
        <button
          type="button"
          className="tool-button"
          style={{ minWidth: 30, height: 30, minHeight: 30 }}
          disabled={status === 'recording' || status === 'saving'}
          onClick={onClose}
          title="关闭配音条"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore.js';
import { apiRequest } from '../utils/timecode.js';

export default function VoiceoverBar({ onClose, onRecordingChange }) {
  const { project, playhead, setIsPlaying, setPlayhead, pushToast } = useEditorStore();
  const [devices, setDevices] = useState([]);
  const [deviceId, setDeviceId] = useState('');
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

  // Enumerate microphones
  useEffect(() => {
    let active = true;
    const loadDevices = async () => {
      try {
        if (!navigator.mediaDevices?.enumerateDevices) return;
        const list = await navigator.mediaDevices.enumerateDevices();
        const mics = list.filter((d) => d.kind === 'audioinput');
        if (active) {
          setDevices(mics);
          if (mics.length > 0 && !deviceId) setDeviceId(mics[0].deviceId);
        }
      } catch {
        // ignore until permission granted
      }
    };
    loadDevices();
    return () => {
      active = false;
      cleanupAudio();
    };
  }, []);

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

  const startLiveRecording = async () => {
    if (!project) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      pushToast('当前环境不支持麦克风 API', 'error');
      return;
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      pushToast(`无法访问麦克风：${err.message || '请检查系统麦克风权限与设备连接'}`, 'error');
      return;
    }

    streamRef.current = stream;

    // Refresh device labels now that permission is granted
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const mics = list.filter((d) => d.kind === 'audioinput');
      if (mics.length) setDevices(mics);
    } catch { /* ignore */ }

    // Live Web Audio VU Meter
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
        const rms = Math.sqrt(sum / data.length);
        setVuLevel(Math.min(1, rms * 3.8));
        rafRef.current = requestAnimationFrame(tickVu);
      };
      rafRef.current = requestAnimationFrame(tickVu);
    } catch { /* ignore VU error */ }

    const beginCapture = () => {
      const recStartPos = useEditorStore.getState().playhead;
      startTimeRef.current = recStartPos;
      recStartWallRef.current = performance.now();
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
      if (syncPlayback) {
        setIsPlaying(true);
      }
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

  const stopRecording = () => {
    if (status === 'countdown') {
      if (timerRef.current) clearInterval(timerRef.current);
      cleanupAudio();
      setStatus('idle');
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
            {status === 'saving' ? '写入 D 盘…' : '开始配音'}
          </button>
        )}

        {/* Live VU Level Meter */}
        <div className="vu-meter" title="实时麦克风输入音量">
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
          value={deviceId}
          disabled={status !== 'idle'}
          onChange={(e) => setDeviceId(e.target.value)}
        >
          {devices.length === 0 ? (
            <option value="">系统默认麦克风</option>
          ) : (
            devices.map((d, idx) => (
              <option key={d.deviceId || idx} value={d.deviceId}>
                {d.label || `麦克风 ${idx + 1}`}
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

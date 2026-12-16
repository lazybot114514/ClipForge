import React, { useRef, useState } from 'react';
import { Diamond, RotateCcw } from 'lucide-react';
import { dragPointer } from '../utils/editor.js';

export default function PrecisionSlider({
  label, value, min = 0, max = 100, step = 1, defaultValue = 0, unit = '',
  bipolar = min < 0 && max > 0, onChange, hasKeyframe = false, onToggleKeyframe = null,
  color, commitOnRelease = false,
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [scrub, setScrub] = useState(null);
  const pending = useRef(null);
  const cancelled = useRef(false);
  const precision = String(step).split('.')[1]?.length || 0;
  const clamp = v => Math.min(max, Math.max(min, Number(v ?? defaultValue)));
  const snap = v => Number(clamp(min + Math.round((v - min) / step) * step).toFixed(precision));
  const current = clamp(scrub ?? value);
  const display = Number(current.toFixed(precision));
  const percent = (current - min) / (max - min) * 100;
  const neutral = bipolar ? -min / (max - min) * 100 : 0;
  const modified = Math.abs(current - defaultValue) > step * .4;
  const preview = v => {
    if (!commitOnRelease) { onChange(v); return; }
    pending.current = v;
    setScrub(v);
  };
  function commit() {
    if (pending.current !== null) onChange(pending.current);
    pending.current = null;
    setScrub(null);
  }
  function edit() {
    cancelled.current = false;
    setDraft(String(display));
    setEditing(true);
  }
  function beginScrub(e) {
    if (e.button !== 0) return;
    const initial = e.clientX;
    let moved = false;
    dragPointer(e, ev => {
      const dx = ev.clientX - initial;
      if (Math.abs(dx) > 2) moved = true;
      if (moved) preview(snap(current + dx * (max - min) / (ev.shiftKey ? 1200 : 240)));
    }, commit);
  }
  return <div className="parameter">
    <span className="parameter-label" title={label}>{label}</span>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={current}
      style={{ '--from': Math.min(neutral, percent) + '%', '--to': Math.max(neutral, percent) + '%', '--hue': color }}
      className={`slider-input ${color ? 'toned' : ''}`} onChange={e => preview(+e.target.value)}
      onDoubleClick={() => onChange(defaultValue)} onPointerUp={commit} onPointerCancel={commit} onBlur={commit} onKeyUp={commit}/>
    {editing ? <input className="value-input" autoFocus inputMode="decimal" value={draft} aria-label={label + '数值'}
      onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)}
      onBlur={() => {
        if (!cancelled.current && draft.trim() && Number.isFinite(Number(draft))) onChange(snap(Number(draft)));
        setEditing(false);
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); }
        if (e.key === 'Enter') e.currentTarget.blur();
      }}/> : <button className="parameter-value" title="左右拖动微调，双击输入数值" onDoubleClick={edit}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); edit(); } }} onPointerDown={beginScrub}>
        <span>{bipolar && display > 0 ? '+' : ''}{display}</span>{unit && <span className="unit">{unit}</span>}
      </button>}
    <div className="param-action">
      {onToggleKeyframe && <button aria-pressed={hasKeyframe} aria-label={label + '关键帧'}
        title={hasKeyframe ? '移除此处的关键帧' : '在播放头处添加关键帧'} onClick={onToggleKeyframe}>
        <Diamond size={15} fill={hasKeyframe ? 'currentColor' : 'none'}/>
      </button>}
      {modified && <button className="param-reset" title={'重置' + label} aria-label={'重置' + label} onClick={() => onChange(defaultValue)}>
        <RotateCcw size={14}/>
      </button>}
    </div>
  </div>;
}

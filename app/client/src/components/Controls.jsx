import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';
import { ASPECTS } from '../utils/editor.js';

export function Brand({ size = 30 }) {
  return <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <path d="M6 4h22.4c1.9 0 2.8 2.3 1.4 3.6l-5.3 5.2H10.3L4.5 7A1.8 1.8 0 0 1 6 4Z" fill="currentColor"/>
    <path d="m4.5 11 9.4 9.2-9.4 9.4V11ZM27 15.6c2.1 0 3 2.5 1.5 3.9l-11 11a4.4 4.4 0 0 1-3.1 1.3h-8l16.2-16.2H27Z" fill="currentColor"/>
  </svg>;
}

export function IconButton({ icon: Icon, label, shortcut, active, className = '', size = 18, children, ...props }) {
  const tip = shortcut ? `${label}  (${shortcut})` : label;
  return <button type="button" className={`tool-button ${active ? 'is-on' : ''} ${className}`}
    title={tip} aria-label={label} aria-pressed={active} {...props}>
    {Icon && <Icon size={size} aria-hidden="true"/>}{children}
  </button>;
}

export function Switch({ label, hint, checked, onChange, disabled }) {
  return <label className="switch-row"><span><span>{label}</span>{hint && <small>{hint}</small>}</span>
    <input type="checkbox" role="switch" aria-label={label} checked={!!checked} disabled={disabled} onChange={e => onChange(e.target.checked)}/>
  </label>;
}

// Render menus in the top layer so the resizable panes never crop them.
export function Menu({ label, title, trigger, align = 'left', className = '', menuClass = '', disabled, children, width = 214 }) {
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const panel = useRef(null);
  const [position, setPosition] = useState({});
  useLayoutEffect(() => {
    if (!open) return;
    const ref = button.current;
    const menu = panel.current;
    const rect = ref.getBoundingClientRect();
    const menuWidth = Math.min(window.innerWidth - 16, width);
    const h = Math.min(menu.scrollHeight + 2, innerHeight - 20);
    const below = rect.bottom + 5;
    const left = align === 'right' ? rect.right - menuWidth : align === 'center' ? (rect.left + rect.right - menuWidth) / 2 : rect.left;
    setPosition({
      left: Math.min(innerWidth - menuWidth - 8, Math.max(8, left)), width: menuWidth,
      top: below + h <= innerHeight - 6 ? below : Math.max(6, rect.top - h - 5),
    });
    const outside = e => { if (!ref.contains(e.target) && !menu.contains(e.target)) setOpen(false); };
    const close = () => setOpen(false);
    const key = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); ref.focus(); }
      if (e.key === 'Tab') setOpen(false);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        const items = [...menu.querySelectorAll('button:enabled')];
        const index = items.indexOf(document.activeElement);
        items[(index + (e.key === 'ArrowDown' ? 1 : index < 0 ? 0 : -1) + items.length) % items.length]?.focus();
      }
    };
    window.addEventListener('resize', close);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('wheel', outside, true);
    return () => {
      window.removeEventListener('resize', close);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('wheel', outside, true);
    };
  }, [open, align, width]);
  return <>
    <button ref={button} className={`menu-trigger ${className} ${open ? 'open' : ''}`} type="button"
      title={title || label} aria-expanded={open} aria-label={label} aria-haspopup="menu"
      disabled={disabled} onClick={() => setOpen(v => !v)}>{trigger}</button>
    {open && createPortal(<div ref={panel} className={`menu-pop ${menuClass}`} style={position}
      role="menu" aria-label={label} onClick={e => {
        if (e.target.closest('button:not(:disabled)')) setOpen(false);
      }}>{children}</div>, document.fullscreenElement || document.body)}
  </>;
}

export function MenuItem({ icon: Icon, children, hotkey, selected, ...props }) {
  return <button type="button" role="menuitem" className={`menu-item ${selected ? 'current' : ''}`} {...props}>
    {Icon && <Icon size={17}/>}<span className="truncate">{children}</span>
    {hotkey && <kbd>{hotkey}</kbd>}{selected && <Check size={16} className="accent"/>}
  </button>;
}

export const FPS_OPTIONS = [
  [24, '电影感'],
  [25, 'PAL 电视'],
  [30, '标准流畅'],
  [50, '高帧 PAL'],
  [60, '丝滑高帧'],
  [120, '超高帧 / 慢动作'],
];

export function AspectPicker({ value, onChange, disabled, align = 'right' }) {
  return <Menu label="画面比例" align={align} width={174} disabled={disabled}
    className="aspect-menu" trigger={<>{value}<ChevronDown size={14}/></>}>
    {ASPECTS.map(([ratio, name]) => <MenuItem key={ratio} selected={value === ratio}
      onClick={() => { if (value !== ratio) onChange(ratio); }}>
      <span className="ratio-value">{ratio}</span>{name}
    </MenuItem>)}
  </Menu>;
}

export function FpsPicker({ value = 30, onChange, disabled, align = 'right' }) {
  return <Menu label="项目帧率" align={align} width={192} disabled={disabled}
    className="aspect-menu fps-menu" trigger={<>{value} fps<ChevronDown size={13}/></>}>
    {FPS_OPTIONS.map(([fps, name]) => <MenuItem key={fps} selected={Number(value) === fps}
      onClick={() => { if (Number(value) !== fps) onChange(fps); }}>
      <span className="ratio-value">{fps} fps</span>{name}
    </MenuItem>)}
  </Menu>;
}

export function Modal({ title, onClose, children, icon: Icon, className = '', footer }) {
  const box = useRef(null);
  const closer = useRef(onClose);
  closer.current = onClose;
  useLayoutEffect(() => {
    const prev = document.activeElement;
    const dialog = box.current;
    (dialog.querySelector('[data-autofocus]') || dialog).focus();
    const trap = e => {
      if (e.isComposing) return;
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); closer.current(); }
      if (e.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll('button:enabled, input:not([type=hidden]):enabled, textarea:enabled, select:enabled, a[href], [tabindex="0"]')].filter(el => el.offsetWidth);
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (idx < 0 || (idx === 0 && e.shiftKey) || (idx === items.length - 1 && !e.shiftKey)) {
        e.preventDefault(); items[e.shiftKey ? items.length - 1 : 0].focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => { document.removeEventListener('keydown', trap); prev?.focus?.({preventScroll:true}); };
  }, []);
  return <div className="dialog-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" tabIndex={-1} aria-label={title} ref={box} className={`dialog-box ${className}`}>
      <header className="dialog-top">{Icon && <Icon size={20}/>}<h2>{title}</h2><IconButton label="关闭" shortcut="Esc" icon={X} onClick={onClose}/></header>
      <div className="dialog-content">{children}</div>
      {footer && <footer className="dialog-bottom">{footer}</footer>}
    </section>
  </div>;
}

export function useStoredValue(key, initial) {
  const [value, setValue] = useState(() => {
    try { return JSON.parse(localStorage.getItem('cf.ui.' + key)) ?? initial; } catch { return initial; }
  });
  useEffect(() => {
    try { localStorage.setItem('cf.ui.' + key, JSON.stringify(value)); } catch { /* private window */ }
  }, [key, value]);
  return [value, setValue];
}

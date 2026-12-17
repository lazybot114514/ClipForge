import React, { Children, Fragment, isValidElement, useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { ASPECTS } from '../utils/editor.js';
import { LiteMenu, LiteSwitch, useMenuClose } from './GlassLite.jsx';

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
  const toggle = (e) => {
    if (disabled) return;
    if (e.target.closest('button,[role=switch]')) return;
    onChange(!checked);
  };
  return (
    <div className="switch-row" onClick={toggle}>
      <span className="switch-row-copy">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <LiteSwitch
        aria-label={label}
        checked={!!checked}
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}

function flattenMenuChildren(children) {
  const out = [];
  Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (isValidElement(child) && child.type === Fragment) {
      out.push(...flattenMenuChildren(child.props.children));
    } else {
      out.push(child);
    }
  });
  return out;
}

// Lightweight CSS Frosted-Glass Dropdown Menu (zero DOM snapshot overhead)
export function Menu({
  label,
  title,
  trigger,
  align = 'left',
  className = '',
  menuClass = '',
  disabled,
  children,
  width = 224,
  customTrigger,
}) {
  const items = flattenMenuChildren(children);
  return (
    <LiteMenu
      label={label}
      title={title}
      trigger={trigger}
      align={align}
      className={className}
      menuClass={menuClass}
      disabled={disabled}
      width={width}
      customTrigger={customTrigger}
    >
      {items}
    </LiteMenu>
  );
}

export function MenuDivider() {
  return <div role="separator" className="cf-lite-menu-sep" />;
}

export function MenuItem({ icon: Icon, children, hotkey, selected, onClick, destructive, disabled, title, style, className = '', ...rest }) {
  const closeMenu = useMenuClose();
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      title={title}
      style={style}
      onClick={(e) => {
        if (disabled) return;
        closeMenu?.();
        onClick?.(e);
      }}
      className={`cf-lite-menu-item ${selected ? 'current' : ''} ${destructive ? 'destructive' : ''} ${className}`}
      {...rest}
    >
      {Icon && <Icon size={16} aria-hidden="true" />}
      <span className="truncate flex-1 text-left">{children}</span>
      {hotkey && <kbd>{hotkey}</kbd>}
      {selected && <Check size={15} className="accent shrink-0" />}
    </button>
  );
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
  return <Menu label="画面比例" align={align} width={186} disabled={disabled}
    className="aspect-menu" trigger={<>{value}<ChevronDown size={13}/></>}>
    {ASPECTS.map(([ratio, name]) => <MenuItem key={ratio} selected={value === ratio}
      onClick={() => { if (value !== ratio) onChange(ratio); }}>
      <span className="ratio-value">{ratio}</span>{name}
    </MenuItem>)}
  </Menu>;
}

export function FpsPicker({ value = 30, onChange, disabled, align = 'right' }) {
  return <Menu label="项目帧率" align={align} width={202} disabled={disabled}
    className="aspect-menu fps-menu" trigger={<>{value} fps<ChevronDown size={13}/></>}>
    {FPS_OPTIONS.map(([fps, name]) => <MenuItem key={fps} selected={Number(value) === fps}
      onClick={() => { if (Number(value) !== fps) onChange(fps); }}>
      <span className="ratio-value">{fps} fps</span>{name}
    </MenuItem>)}
  </Menu>;
}

export function Modal({ title, onClose, children, icon: Icon, className = '', footer }) {
  const [open, setOpen] = useState(true);
  const closingRef = useRef(false);
  const timerRef = useRef(null);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setOpen(false);
    timerRef.current = setTimeout(() => {
      onClose?.();
    }, 155);
  }, [onClose]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return (
    <GlassDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      <GlassDialogContent
        dim={0.48}
        tint={0.72}
        blur={12}
        className={`cf-glass-dialog ${className}`}
      >
        <header className="dialog-top">
          {Icon && <Icon size={20} />}
          <GlassDialogTitle className="flex-1 min-w-0 truncate text-[16px] font-semibold text-[var(--ink)]">
            {title}
          </GlassDialogTitle>
          <IconButton label="关闭" shortcut="Esc" icon={X} onClick={requestClose} />
        </header>
        <div className="dialog-content">{children}</div>
        {footer && <footer className="dialog-bottom">{footer}</footer>}
      </GlassDialogContent>
    </GlassDialog>
  );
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

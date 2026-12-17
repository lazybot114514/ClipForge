import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const MenuCloseCtx = createContext(null);

export function PillGroup({ size = 'sm', tone = 'default', className = '', children, ...props }) {
  return (
    <div
      role="toolbar"
      className={`cf-lite-group cf-lite-${size} ${tone === 'accent' ? 'cf-lite-accent' : ''} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function PillButton({ className = '', active = false, danger = false, children, ...props }) {
  return (
    <button
      type="button"
      className={`cf-lite-item ${active ? 'cf-glass-chip-active is-active' : ''} ${danger ? 'cf-glass-danger' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function PillSep() {
  return <span aria-hidden="true" className="cf-lite-sep" />;
}

export function PillTabs({
  value,
  onValueChange,
  options = [],
  size = 'sm',
  accent = false,
  className = '',
  ...props
}) {
  return (
    <div
      role="tablist"
      className={`cf-lite-tabs cf-lite-${size} ${accent ? 'cf-lite-tabs-accent' : ''} ${className}`}
      {...props}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={opt['aria-label'] || opt.label}
            title={opt['aria-label'] || opt.label}
            onClick={() => onValueChange?.(opt.value)}
            className={`cf-lite-tab ${selected ? 'is-selected' : ''}`}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function LiteSwitch({ checked, onChange, disabled, 'aria-label': ariaLabel }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange?.(!checked)}
      className={`cf-lite-switch ${checked ? 'is-on' : ''}`}
    >
      <span className="cf-lite-switch-thumb" />
    </button>
  );
}

export function LiteMenu({
  label,
  title,
  trigger,
  align = 'left',
  className = '',
  menuClass = '',
  disabled,
  children,
  width = 224,
  customTrigger = null,
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const popRef = useRef(null);
  const [pos, setPos] = useState({ top: 0, left: 0, ready: false });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popW = Math.min(width, 280);
    const popH = popRef.current?.offsetHeight || 220;
    let left = rect.left;
    if (align === 'right' || align === 'end') left = rect.right - popW;
    else if (align === 'center') left = rect.left + (rect.width - popW) / 2;
    left = Math.max(8, Math.min(window.innerWidth - popW - 8, left));
    let top = rect.bottom + 6;
    if (top + popH > window.innerHeight - 8 && rect.top - popH - 6 > 8) {
      top = rect.top - popH - 6;
    }
    setPos({ top, left, ready: true });
  }, [open, align, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (triggerRef.current?.contains(e.target) || popRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  const toggle = () => {
    if (disabled) return;
    setOpen((v) => !v);
  };

  return (
    <>
      {customTrigger ? (
        <span ref={triggerRef} className="inline-flex">
          {customTrigger({ open, toggle, disabled })}
        </span>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          title={title || label}
          disabled={disabled}
          onClick={toggle}
          className={`cf-lite-trigger ${open ? 'is-open' : ''} ${className}`}
        >
          {trigger}
        </button>
      )}
      {open && createPortal(
        <div
          ref={popRef}
          role="menu"
          className={`cf-lite-menu ${menuClass}`}
          style={{
            top: pos.top,
            left: pos.left,
            minWidth: Math.min(width, 280),
            opacity: pos.ready ? 1 : 0,
          }}
        >
          <MenuCloseCtx.Provider value={() => setOpen(false)}>
            {children}
          </MenuCloseCtx.Provider>
        </div>,
        document.body
      )}
    </>
  );
}

export function useMenuClose() {
  return useContext(MenuCloseCtx);
}

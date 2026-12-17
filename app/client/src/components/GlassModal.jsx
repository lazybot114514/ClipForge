import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { setGlassTempo } from '@/components/liquid-glass/engine';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { IconButton } from './Controls.jsx';

setGlassTempo('quick');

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

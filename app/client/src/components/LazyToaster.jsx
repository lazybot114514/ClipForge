import React from 'react';
import { setGlassTempo } from '@/components/liquid-glass/engine';
import { GlassToaster } from '@/components/liquid-glass/glass-toast';

setGlassTempo('quick');

export default function LazyToaster() {
  return (
    <GlassToaster
      side="bottom"
      align="end"
      offset={18}
      title="工作台通知"
      aria-label="工作台通知"
      labels={{ less: '收起', clear: '清空' }}
    />
  );
}

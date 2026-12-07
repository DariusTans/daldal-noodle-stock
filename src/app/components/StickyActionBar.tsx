import type { ReactNode } from 'react';
import { cn } from '../lib/utils';

/** Beige action bar pinned to the bottom of the viewport (above the mobile bottom nav). */
export function StickyActionBar({ start, end, className }: { start?: ReactNode; end?: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'sticky bottom-[65px] z-30 flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-card-border bg-surface/95 px-4 py-3 shadow-card backdrop-blur sm:bottom-4',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2">{start}</div>
      <div className="flex items-center gap-2">{end}</div>
    </div>
  );
}

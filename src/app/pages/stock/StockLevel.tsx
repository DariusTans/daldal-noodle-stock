import { useState } from 'react';
import type { StockLevel } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { cn } from '@/app/lib/utils';
import { fmtQty } from '../../lib/format';

/** Colour and word for each stock level; the word keeps it readable without colour. */
export const LEVEL: Record<StockLevel, { label: string; chip: string }> = {
  out: { label: 'หมด', chip: 'bg-destructive text-white border-destructive' },
  low: { label: 'น้อย', chip: 'bg-attention-wash text-attention-text border-attention-border' },
  ok: { label: 'พอใช้', chip: 'bg-muted text-muted-foreground border-border' },
  high: { label: 'เยอะ', chip: 'bg-plenty-wash text-plenty-text border-plenty-border' },
};
export const LEVEL_ORDER: StockLevel[] = ['out', 'low', 'ok', 'high'];

/** Levels picked in the filter chips; empty = every level. */
export function useLevelFilter() {
  const [levels, setLevels] = useState<StockLevel[]>([]);
  const toggle = (l: StockLevel) => setLevels((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));
  const matches = (l: StockLevel) => levels.length === 0 || levels.includes(l);
  return { levels, toggle, clear: () => setLevels([]), matches };
}

/** Clickable level chips with counts: pick one or more to filter the list. */
export function LevelChips({ counts, filter, label }: {
  counts: Record<StockLevel, number>; filter: ReturnType<typeof useLevelFilter>; label: string;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {LEVEL_ORDER.map((l) => {
        const on = filter.levels.includes(l);
        const dim = filter.levels.length > 0 && !on;
        return (
          <button
            key={l}
            type="button"
            aria-pressed={on}
            onClick={() => filter.toggle(l)}
            className={cn(
              'inline-flex cursor-pointer items-baseline gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition',
              'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none',
              LEVEL[l].chip,
              on && 'ring-2 ring-foreground/70 ring-offset-1',
              dim && 'opacity-45 hover:opacity-80',
            )}
          >
            {LEVEL[l].label}
            <span className="font-semibold tabular-nums">{counts[l]}</span>
          </button>
        );
      })}
      {filter.levels.length > 0 && (
        <Button size="sm" variant="ghost" className="h-8" onClick={filter.clear}>ล้างตัวกรอง</Button>
      )}
    </div>
  );
}

/** A quantity in its level's colour, with the level word. */
export function LevelBadge({ level, qty, className }: { level: StockLevel; qty: number; className?: string }) {
  const lv = LEVEL[level];
  return (
    <span className={cn('inline-flex min-w-[4.5rem] items-center justify-end gap-1.5 rounded-full border px-2 py-0.5 tabular-nums', lv.chip, className)}>
      <span className="text-xs font-normal">{lv.label}</span>
      <span className="font-semibold">{fmtQty(qty)}</span>
    </span>
  );
}

export const countLevels = (levels: StockLevel[]): Record<StockLevel, number> => {
  const n: Record<StockLevel, number> = { out: 0, low: 0, ok: 0, high: 0 };
  for (const l of levels) n[l]++;
  return n;
};

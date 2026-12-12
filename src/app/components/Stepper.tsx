import { Check } from 'lucide-react';
import type { RoundStep, StepKey } from '@/domain';
import { cn } from '../lib/utils';

/** Prototype 3-step round stepper: numbered circle, ✓ when done, locked steps disabled. */
export function Stepper({
  steps,
  value,
  onChange,
  label = 'ขั้นตอนของรอบ',
}: {
  steps: RoundStep[];
  value: StepKey;
  onChange: (key: StepKey) => void;
  label?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="grid grid-cols-3 border-b">
      {steps.map((s) => {
        const selected = s.key === value;
        const locked = s.state === 'locked';
        return (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-disabled={locked || undefined}
            disabled={locked}
            onClick={() => onChange(s.key)}
            className={cn(
              '-mb-px flex min-w-0 items-center justify-center gap-2 border-b-2 border-transparent px-1 py-3 text-xs font-medium text-muted-foreground transition-colors sm:text-sm',
              'focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
              selected && 'border-primary bg-primary-tint text-primary-text',
              !selected && !locked && 'hover:bg-accent/60',
            )}
          >
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                s.state === 'done' && !selected && 'border-primary-text text-primary-text',
                selected && 'border-primary bg-primary text-primary-foreground',
              )}
              aria-hidden
            >
              {s.state === 'done' ? <Check className="size-3.5" /> : s.n}
            </span>
            <span className="truncate">{s.label}</span>
          </button>
        );
      })}
    </div>
  );
}

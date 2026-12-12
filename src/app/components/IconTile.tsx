import type { LucideIcon } from 'lucide-react';
import { cn } from '../lib/utils';

const TONE = {
  plain: 'border bg-field text-foreground',
  primary: 'bg-primary text-primary-foreground',
  info: 'bg-info-wash text-info-text',
  attention: 'bg-attention-wash text-attention-text',
} as const;

/** 40px rounded icon square used in task rows and file rows. */
export function IconTile({ icon: Icon, tone = 'plain', className }: { icon: LucideIcon; tone?: keyof typeof TONE; className?: string }) {
  return (
    <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', TONE[tone], className)} aria-hidden>
      <Icon className="size-5" />
    </span>
  );
}

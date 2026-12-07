import type { ReactNode } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { Badge } from './ui/badge';
import type { Tone } from '../lib/status';

const VARIANT = {
  pending: 'pending',
  info: 'info',
  success: 'success',
  attention: 'attention',
  neutral: 'secondary',
} as const;

/** Status pill coloured by tone (prototype): success gets ✓, attention gets ←. */
export function StatusChip({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <Badge variant={VARIANT[tone]} className={className}>
      {tone === 'success' && <Check aria-hidden />}
      {tone === 'attention' && <ArrowLeft aria-hidden />}
      {children}
    </Badge>
  );
}

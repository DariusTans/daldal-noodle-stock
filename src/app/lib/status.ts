import type { RequestStatus } from '../../domain/types';
import type { RoundStatus } from '../../domain/rounds';

export type Tone = 'pending' | 'info' | 'success' | 'attention' | 'neutral';

/** Round status chip colour: in progress = amber, ready = blue, exported = lime ✓ (prototype). */
export const ROUND_TONE: Record<RoundStatus, Tone> = {
  awaitingPos: 'pending',
  reviewPlan: 'pending',
  recordPurchases: 'pending',
  reviewOpening: 'pending',
  readyToExport: 'info',
  exported: 'success',
};

/** Payment request status chip colour (prototype). */
export const REQUEST_TONE: Record<RequestStatus, Tone> = {
  review: 'pending',
  due: 'info',
  paid: 'success',
  returned: 'attention',
};

import type { ShopState } from './types.js';
import { validate } from './validate.js';

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainError';
  }
}
export function fail(msg: string): never {
  throw new DomainError(msg);
}

export const roundQty = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

export function toSatang(baht: number | string): number {
  const n = typeof baht === 'string' ? Number(baht.replace(/,/g, '').trim()) : baht;
  if (!Number.isFinite(n)) return fail('จำนวนเงินไม่ถูกต้อง');
  return Math.round(Number((n * 100).toPrecision(15)));
}

export function formatBaht(s: number): string {
  const t = (Math.abs(s) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return s < 0 ? '-' + t : t;
}

/** Wrap an op so state is validated before and after. */
export const mutation =
  <I, A>(op: (state: ShopState, input: I, actor: A) => ShopState) =>
  (state: ShopState, input: I, actor: A): ShopState => {
    validate(state);
    const next = op(state, input, actor);
    validate(next);
    return next;
  };

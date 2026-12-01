import { DEFAULT_FUNDS } from './funds';
import type { ShopState } from './types';

export function emptyShop(): ShopState {
  return {
    schemaVersion: 7, revision: 0, location: '', products: [], vendors: [], rounds: {},
    requests: [], nextRequestNo: 1,
    funds: DEFAULT_FUNDS.map((f) => ({ ...f, balance: 0 })),
    fundHistory: [], demo: false,
  };
}

/** Upgrade any older/partial document to v7. Pre-v7 data is not carried over (new model); only revision is kept. */
export function migrate(raw: unknown): ShopState {
  const base = emptyShop();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  if (r.schemaVersion === 7) return { ...base, ...(r as unknown as ShopState) };
  return { ...base, revision: typeof r.revision === 'number' ? r.revision : 0 };
}

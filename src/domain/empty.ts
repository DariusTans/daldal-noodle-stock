import { DEFAULT_FUNDS } from './funds.js';
import { isGeo } from './geo.js';
import type { ShopState } from './types.js';

export function emptyShop(): ShopState {
  return {
    schemaVersion: 7, revision: 0, location: '', products: [], vendors: [], rounds: {},
    requests: [], nextRequestNo: 1,
    funds: DEFAULT_FUNDS.map((f) => ({ ...f, balance: 0 })),
    fundHistory: [], demo: false, home: null,
  };
}

/** Upgrade any older/partial document to v7. Pre-v7 data is not carried over (new model); only revision is kept. */
export function migrate(raw: unknown): ShopState {
  const base = emptyShop();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  if (r.schemaVersion === 7) {
    const s = { ...base, ...(r as unknown as ShopState) };
    if (!Array.isArray(s.products)) s.products = base.products;
    if (!Array.isArray(s.vendors)) s.vendors = base.vendors;
    if (!Array.isArray(s.requests)) s.requests = base.requests;
    if (!Array.isArray(s.funds)) s.funds = base.funds;
    if (!Array.isArray(s.fundHistory)) s.fundHistory = base.fundHistory;
    if (!s.rounds || typeof s.rounds !== 'object') s.rounds = base.rounds;
    if (!isGeo(s.home)) s.home = null;
    return s;
  }
  return { ...base, revision: typeof r.revision === 'number' ? r.revision : 0 };
}

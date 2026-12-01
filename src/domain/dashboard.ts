import type { RequestStatus, Satang, ShopState } from './types.js';
import { boughtPosQty, planQty, roundStatus } from './rounds.js';

const day = (d: string): Date => new Date(`${d}T00:00:00Z`);
const iso = (d: Date): string => d.toISOString().slice(0, 10);

/** Monday of the week containing the date. */
function mondayOf(date: string): string {
  const d = day(date);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}
function addDays(date: string, n: number): string {
  const d = day(date);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

export function weeklyPurchases(s: ShopState, today: string, by: 'vendor' | 'product') {
  const last = mondayOf(today);
  const starts = [-21, -14, -7, 0].map((n) => addDays(last, n));
  return starts.map((weekStart) => {
    const end = addDays(weekStart, 7);
    const sums = new Map<string, number>();
    for (const r of Object.values(s.rounds)) {
      if (r.date < weekStart || r.date >= end) continue;
      for (const pu of r.purchases) {
        const key = by === 'vendor' ? pu.vendorId : pu.productId;
        sums.set(key, (sums.get(key) ?? 0) + pu.amount);
      }
    }
    const parts: { key: string; label: string; total: Satang }[] = [...sums].map(([key, total]) => ({
      key, total,
      label: (by === 'vendor' ? s.vendors.find((v) => v.id === key)?.name : s.products.find((p) => p.id === key)?.name) ?? key,
    }));
    parts.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
    return { weekStart, total: parts.reduce((n, p) => n + p.total, 0), parts };
  });
}

export function frequentStockouts(s: ShopState, limit = 5): { productId: string; days: number; dates: string[] }[] {
  const by = new Map<string, string[]>();
  for (const r of Object.values(s.rounds))
    for (const row of r.posImport?.rows ?? [])
      if (row.left <= 0) by.set(row.productId, [...(by.get(row.productId) ?? []), r.date]);
  const name = (id: string) => s.products.find((p) => p.id === id)?.name ?? id;
  return [...by].map(([productId, dates]) => ({ productId, days: dates.length, dates: dates.sort() }))
    .sort((a, b) => b.days - a.days || name(a.productId).localeCompare(name(b.productId)))
    .slice(0, limit);
}

export function planVsBought(s: ShopState, productId: string): { date: string; plan: number; bought: number }[] {
  const p = s.products.find((x) => x.id === productId);
  if (!p) return [];
  return Object.values(s.rounds)
    .filter((r) => roundStatus(r) === 'exported')
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((r) => {
      const row = r.posImport?.rows.find((x) => x.productId === productId);
      return row ? [{ date: r.date, plan: planQty(r, p, row.left), bought: boughtPosQty(r, p) }] : [];
    });
}

export function requestsByStatus(s: ShopState): Record<RequestStatus, number> {
  const out: Record<RequestStatus, number> = { review: 0, due: 0, paid: 0, returned: 0 };
  for (const q of s.requests) out[q.status]++;
  return out;
}

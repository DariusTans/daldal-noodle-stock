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

/** Four Monday-start weeks ending with the week of `today`; optional vendor filter. */
export function weeklyPurchases(s: ShopState, today: string, by: 'vendor' | 'product', vendorId?: string) {
  const last = mondayOf(today);
  const starts = [-21, -14, -7, 0].map((n) => addDays(last, n));
  return starts.map((weekStart) => {
    const end = addDays(weekStart, 7);
    const sunday = addDays(weekStart, 6);
    const weekEnd = sunday < today ? sunday : today;
    const sums = new Map<string, number>();
    for (const r of Object.values(s.rounds)) {
      if (r.date < weekStart || r.date >= end) continue;
      for (const pu of r.purchases) {
        if (vendorId && pu.vendorId !== vendorId) continue;
        const key = by === 'vendor' ? pu.vendorId : pu.productId;
        sums.set(key, (sums.get(key) ?? 0) + pu.amount);
      }
    }
    const parts: { key: string; label: string; total: Satang }[] = [...sums].map(([key, total]) => ({
      key, total,
      label: (by === 'vendor' ? s.vendors.find((v) => v.id === key)?.name : s.products.find((p) => p.id === key)?.name) ?? key,
    }));
    parts.sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
    return { weekStart, weekEnd, total: parts.reduce((n, p) => n + p.total, 0), parts };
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

/**
 * Stockouts at closing within the `days` window ending `end` (prototype "x/y วัน").
 * `total` = days the product had a closing count, `daily` newest first.
 */
export function stockoutWindow(s: ShopState, end: string, days: number, limit = 5) {
  const from = addDays(end, 1 - days);
  const by = new Map<string, { date: string; left: number }[]>();
  for (const r of Object.values(s.rounds)) {
    if (r.date < from || r.date > end) continue;
    for (const row of r.posImport?.rows ?? [])
      by.set(row.productId, [...(by.get(row.productId) ?? []), { date: r.date, left: row.left }]);
  }
  const name = (id: string) => s.products.find((p) => p.id === id)?.name ?? id;
  const rows = [...by]
    .map(([productId, daily]) => ({
      productId,
      out: daily.filter((d) => d.left <= 0).length,
      total: daily.length,
      daily: daily.sort((a, b) => b.date.localeCompare(a.date)),
    }))
    .filter((r) => r.out > 0)
    .sort((a, b) => b.out - a.out || name(a.productId).localeCompare(name(b.productId)))
    .slice(0, limit);
  return { from, to: end, rows };
}

export type PlanDiffStatus = 'over' | 'under' | 'on';

export function planVsBought(
  s: ShopState, productId: string,
): { date: string; plan: number; bought: number; diff: number; status: PlanDiffStatus }[] {
  const p = s.products.find((x) => x.id === productId);
  if (!p) return [];
  return Object.values(s.rounds)
    .filter((r) => roundStatus(r) === 'exported')
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((r) => {
      const row = r.posImport?.rows.find((x) => x.productId === productId);
      if (!row) return [];
      const plan = planQty(r, p, row.left);
      const bought = boughtPosQty(r, p);
      const diff = bought - plan;
      return [{ date: r.date, plan, bought, diff, status: diff > 0 ? 'over' as const : diff < 0 ? 'under' as const : 'on' as const }];
    });
}

/** Donut arcs: each non-zero part gets `length` of the circumference, starting at `offset`. */
export function donutSegments<K extends string>(parts: { key: K; value: number }[], circumference: number) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  if (total <= 0) return [];
  let offset = 0;
  return parts.filter((p) => p.value > 0).map((p) => {
    const length = (p.value / total) * circumference;
    const seg = { key: p.key, value: p.value, length, offset };
    offset += length;
    return seg;
  });
}

export function requestsByStatus(s: ShopState): Record<RequestStatus, number> {
  const out: Record<RequestStatus, number> = { review: 0, due: 0, paid: 0, returned: 0 };
  for (const q of s.requests) out[q.status]++;
  return out;
}

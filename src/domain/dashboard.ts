import type { FundChange, FundId, FundKind, RequestStatus, Satang, ShopState } from './types.js';
import { fundKind, isInflow } from './funds.js';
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

/** Calendar date in Bangkok (UTC+7, no DST) of an ISO timestamp. */
export const bangkokDate = (iso: string): string => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10);

export interface CashFlowDay { date: string; byKind: Record<FundKind, Satang>; inTotal: Satang; outTotal: Satang }
export interface CashFlowEntry { at: string; date: string; kind: FundKind; fundId: FundId; amount: Satang; title: string }
export interface CashFlow {
  from: string; to: string;
  /** Every day from..to, oldest first. */
  days: CashFlowDay[];
  totals: { inTotal: Satang; outTotal: Satang; net: Satang; byKind: Record<FundKind, Satang> };
  /** Newest first; `amount` is signed (in +, out −). */
  entries: CashFlowEntry[];
}

const zeroKinds = (): Record<FundKind, Satang> => ({ topup: 0, storefront: 0, bill: 0, other: 0 });

function entryTitle(s: ShopState, h: FundChange): string {
  if (!h.bill) return h.reason;
  const lines = s.rounds[h.bill.round]?.purchases.filter((p) => h.bill!.purchaseIds.includes(p.id)) ?? [];
  if (lines.length === 0) return h.reason;
  const vendor = s.vendors.find((v) => v.id === lines[0].vendorId)?.name ?? h.reason;
  const no = lines.find((p) => p.billNo)?.billNo;
  return no ? `${vendor} · บิล ${no}` : vendor;
}

/**
 * Money in and out per day for the `days` ending `end`, by fund kind. Out kinds count money leaving
 * as positive, so a bill refund lowers จ่ายตามบิล instead of counting as money in.
 */
export function cashFlow(s: ShopState, o: { end: string; days: number; fundId?: FundId }): CashFlow {
  const from = addDays(o.end, 1 - o.days);
  const days: CashFlowDay[] = Array.from({ length: o.days }, (_, i) => ({ date: addDays(from, i), byKind: zeroKinds(), inTotal: 0, outTotal: 0 }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  const byKind = zeroKinds();
  const entries: CashFlowEntry[] = [];
  for (const h of s.fundHistory) {
    if (o.fundId && h.fundId !== o.fundId) continue;
    const date = bangkokDate(h.at);
    const day = byDate.get(date);
    if (!day) continue;
    const kind = fundKind(h, s);
    const d = h.to - h.from;
    const v = isInflow(kind) ? d : -d;
    day.byKind[kind] += v;
    byKind[kind] += v;
    if (isInflow(kind)) day.inTotal += v; else day.outTotal += v;
    entries.push({ at: h.at, date, kind, fundId: h.fundId, amount: d, title: entryTitle(s, h) });
  }
  entries.reverse().sort((a, b) => b.at.localeCompare(a.at));
  const inTotal = byKind.topup + byKind.storefront;
  const outTotal = byKind.bill + byKind.other;
  return { from, to: o.end, days, totals: { inTotal, outTotal, net: inTotal - outTotal, byKind }, entries };
}

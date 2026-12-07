import type { Override, Product, Purchase, Round, ShopState } from './types.js';
import { fail, formatBaht, mutation, roundQty } from './util.js';
import { nowIso, uid } from './runtime.js';

export type RoundStatus = 'awaitingPos' | 'reviewPlan' | 'recordPurchases' | 'reviewOpening' | 'readyToExport' | 'exported';

export const ROUND_STATUS_LABEL: Record<RoundStatus, string> = {
  awaitingPos: 'รอรับยอดจาก POS',
  reviewPlan: 'รอตรวจรายการซื้อ',
  recordPurchases: 'รอบันทึกของซื้อ',
  reviewOpening: 'รอตรวจยอดเปิดร้าน',
  readyToExport: 'พร้อมส่งออก',
  exported: 'ส่งออกแล้ว',
};

export function roundStatus(r: Round): RoundStatus {
  if (!r.posImport) return 'awaitingPos';
  if (!r.planSaved) return 'reviewPlan';
  if (r.purchases.length === 0) return 'recordPurchases';
  if (!r.opening || r.openingStale) return 'reviewOpening';
  if (r.exports.length === 0) return 'readyToExport';
  return 'exported';
}

export type StepKey = 'plan' | 'purchases' | 'opening';
export type StepState = 'done' | 'current' | 'todo' | 'locked';
export interface RoundStep { key: StepKey; n: 1 | 2 | 3; label: string; state: StepState }

export const ROUND_STEP_LABEL: Record<StepKey, string> = {
  plan: 'เตรียมซื้อ',
  purchases: 'บันทึกของซื้อ',
  opening: 'เตรียมยอดเปิดร้าน',
};

const STEP_OF: Record<RoundStatus, StepKey | null> = {
  awaitingPos: 'plan', reviewPlan: 'plan', recordPurchases: 'purchases',
  reviewOpening: 'opening', readyToExport: null, exported: null,
};

/** Step to show when a round is opened. */
export function defaultStep(r: Round): StepKey {
  return STEP_OF[roundStatus(r)] ?? 'opening';
}

/** Stepper state. Steps 2–3 are locked only until POS is received; afterwards every step is open. */
export function roundSteps(r: Round): RoundStep[] {
  const st = roundStatus(r);
  const current = STEP_OF[st];
  const order: StepKey[] = ['plan', 'purchases', 'opening'];
  const at = current ? order.indexOf(current) : order.length;
  return order.map((key, i) => ({
    key,
    n: (i + 1) as 1 | 2 | 3,
    label: ROUND_STEP_LABEL[key],
    state: i < at ? 'done' : i === at ? 'current' : st === 'awaitingPos' ? 'locked' : 'todo',
  }));
}

/** The POS file is exported the night before the restock date. */
export function previousDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export const recommended = (p: Product, left: number): number => Math.max(0, roundQty(p.goal - Math.max(0, left)));
export const planQty = (r: Round, p: Product, left: number): number => r.plan[p.id] ?? recommended(p, left);

export type StockLevel = 'out' | 'low' | 'ok' | 'high';
/** Fallback thresholds (in POS units) for products that have no goal yet. */
export const STOCK_LOW_MAX = 5;
export const STOCK_HIGH_MIN = 20;
/**
 * How much is left, at a glance. With a goal: below half the goal is low, at or above
 * the goal is high. Without one: fixed thresholds.
 */
export const stockLevel = (goal: number, left: number): StockLevel => {
  if (left <= 0) return 'out';
  if (goal > 0) return left < goal / 2 ? 'low' : left >= goal ? 'high' : 'ok';
  return left <= STOCK_LOW_MAX ? 'low' : left >= STOCK_HIGH_MIN ? 'high' : 'ok';
};

export const boughtPosQty = (r: Round, p: Product): number =>
  roundQty(r.purchases.filter((x) => x.productId === p.id).reduce((n, x) => n + x.qty * p.ratio, 0));

const leftOf = (r: Round, productId: string): number => r.posImport?.rows.find((x) => x.productId === productId)?.left ?? 0;

export const computedOpening = (r: Round, p: Product): number =>
  roundQty(Math.max(0, leftOf(r, p.id)) + boughtPosQty(r, p));

export interface OpeningRow {
  productId: string;
  /** Left at closing (never negative), in POS units. */
  left: number;
  /** Bought this round, converted to POS units. */
  bought: number;
  computed: number;
  override: Override | null;
  qty: number;
}

/** "ซื้อแล้ว x/y": ticked items among the products this round's plan wants to buy. */
export function planProgress(s: ShopState, r: Round): { checked: number; total: number } {
  let checked = 0;
  let total = 0;
  for (const row of r.posImport?.rows ?? []) {
    const p = s.products.find((x) => x.id === row.productId);
    if (!p || planQty(r, p, row.left) <= 0) continue;
    total++;
    if (r.checks[p.id]) checked++;
  }
  return { checked, total };
}

export const purchasesTotal = (r: Round): number => r.purchases.reduce((n, p) => n + p.amount, 0);

export function openingRows(s: ShopState, date: string): OpeningRow[] {
  const r = s.rounds[date];
  if (!r) return fail(`ไม่พบรอบเติมสต็อกวันที่ ${date}`);
  const out: OpeningRow[] = [];
  // Products bought this round stay in the opening even if a later POS file dropped them (left counts as 0).
  const ids = (r.posImport?.rows ?? []).map((x) => x.productId);
  for (const pu of r.purchases) if (!ids.includes(pu.productId)) ids.push(pu.productId);
  for (const id of ids) {
    const p = s.products.find((x) => x.id === id);
    if (!p) continue;
    const computed = computedOpening(r, p);
    const override = r.overrides[p.id] ?? null;
    out.push({
      productId: p.id, left: Math.max(0, leftOf(r, p.id)), bought: boughtPosQty(r, p),
      computed, override, qty: override ? override.qty : computed,
    });
  }
  return out;
}

function getRound(s: ShopState, date: string): Round {
  return s.rounds[date] ?? fail(`ไม่พบรอบเติมสต็อกวันที่ ${date}`);
}
const put = (s: ShopState, r: Round): ShopState => ({ ...s, rounds: { ...s.rounds, [r.date]: r } });
const stale = (r: Round): Round => ({ ...r, openingStale: r.opening ? true : r.openingStale });

const validDate = (d: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const x = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d;
};

export const createRound = mutation<{ date: string }, string>((s, { date }, actor) => {
  if (!validDate(date)) fail('วันที่ไม่ถูกต้อง');
  if (s.rounds[date]) fail('มีรอบของวันที่นี้แล้ว เปิดรอบเดิมจากรายการรอบเติมสต็อกได้เลย');
  return put(s, { date, createdAt: nowIso(), createdBy: actor, posImport: null, plan: {}, planVendor: {}, planSaved: null, checks: {},
    purchases: [], overrides: {}, opening: null, openingStale: false, exports: [] });
});

export const setPlanQty = mutation<{ date: string; productId: string; qty: number }, string>((s, { date, productId, qty }) => {
  const r = getRound(s, date);
  if (!s.products.some((p) => p.id === productId)) fail('ไม่พบสินค้า');
  if (!Number.isFinite(qty) || qty < 0) fail('จำนวนต้องไม่ติดลบ');
  return put(s, { ...r, plan: { ...r.plan, [productId]: roundQty(qty) } });
});

/** Plan where products are bought this round; `vendorId: null` goes back to the automatic choice. */
export const setPlanVendor = mutation<{ date: string; productIds: string[]; vendorId: string | null }, string>(
  (s, { date, productIds, vendorId }) => {
    const r = getRound(s, date);
    if (!productIds.length) fail('ไม่ได้เลือกสินค้า');
    for (const id of productIds) if (!s.products.some((p) => p.id === id)) fail('ไม่พบสินค้า');
    if (vendorId !== null && !s.vendors.some((v) => v.id === vendorId)) fail('ไม่พบผู้ขาย');
    const planVendor = { ...(r.planVendor ?? {}) };
    for (const id of productIds) {
      if (vendorId === null) delete planVendor[id];
      else planVendor[id] = vendorId;
    }
    return put(s, { ...r, planVendor });
  },
);

export type VendorSource = 'plan' | 'bill' | 'default';

/**
 * productId → vendor of its latest purchase (latest round date, then latest `at`; any round).
 * One pass over the history: build it once per state and pass it to `plannedVendor`.
 */
export function lastBills(s: ShopState): Map<string, string> {
  const last = new Map<string, { date: string; at: string; vendorId: string }>();
  for (const r of Object.values(s.rounds))
    for (const pu of r.purchases) {
      if (!pu.vendorId) continue;
      const cur = last.get(pu.productId);
      if (!cur || r.date > cur.date || (r.date === cur.date && pu.at > cur.at))
        last.set(pu.productId, { date: r.date, at: pu.at, vendorId: pu.vendorId });
    }
  return new Map([...last].map(([id, x]) => [id, x.vendorId]));
}

/**
 * Where a product is meant to be bought in `round`: this round's plan, else the vendor of its
 * latest purchase (latest round date, then latest `at`; any round), else its regular vendor.
 */
export function plannedVendor(
  s: ShopState,
  round: Round,
  productId: string,
  bills: Map<string, string> = lastBills(s),
): { vendorId: string; source: VendorSource } | null {
  const planned = round.planVendor?.[productId];
  if (planned) return { vendorId: planned, source: 'plan' };
  const billed = bills.get(productId);
  if (billed) return { vendorId: billed, source: 'bill' };
  const def = s.products.find((p) => p.id === productId)?.defaultVendorId;
  return def ? { vendorId: def, source: 'default' } : null;
}

export const savePlan = mutation<{ date: string }, string>((s, { date }, actor) => {
  const r = getRound(s, date);
  if (!r.posImport) fail('ยังไม่ได้นำเข้ายอดจาก POS');
  return put(s, { ...r, planSaved: { at: nowIso(), by: actor } });
});

export const toggleCheck = mutation<{ date: string; productId: string; checked: boolean }, string>((s, { date, productId, checked }) => {
  const r = getRound(s, date);
  if (!s.products.some((p) => p.id === productId)) fail('ไม่พบสินค้า');
  const checks = { ...r.checks };
  if (checked) checks[productId] = true;
  else delete checks[productId];
  return put(s, { ...r, checks });
});

interface PurchaseInput { date: string; id?: string; productId: string; vendorId: string; qty: number; amount: number;
  evidenceId?: string | null; evidenceName?: string | null }

export const savePurchase = mutation<PurchaseInput, string>((s, i, actor) => {
  const r = getRound(s, i.date);
  if (!s.products.some((p) => p.id === i.productId)) fail('ไม่พบสินค้า');
  if (!s.vendors.some((v) => v.id === i.vendorId)) fail('ไม่พบผู้ขาย');
  if (!(i.qty > 0)) fail('จำนวนซื้อต้องมากกว่า 0');
  if (!Number.isInteger(i.amount) || i.amount < 0) fail('ยอดซื้อไม่ถูกต้อง');
  const existing = i.id ? r.purchases.find((x) => x.id === i.id) : undefined;
  if (i.id && !existing) fail('ไม่พบรายการซื้อ');
  const pu: Purchase = {
    id: existing?.id ?? uid('pu', 7), productId: i.productId, vendorId: i.vendorId, qty: roundQty(i.qty), amount: i.amount,
    evidenceId: i.evidenceId ?? existing?.evidenceId ?? null, evidenceName: i.evidenceName ?? existing?.evidenceName ?? null,
    requestId: existing?.requestId ?? null, at: nowIso(), by: actor,
  };
  const purchases = existing ? r.purchases.map((x) => (x.id === pu.id ? pu : x)) : [...r.purchases, pu];
  let next = put(s, stale({ ...r, purchases }));
  const q = existing?.requestId ? s.requests.find((x) => x.id === existing.requestId) : undefined;
  if (q && existing) {
    const changed = existing.amount !== pu.amount || existing.productId !== pu.productId || existing.qty !== pu.qty;
    if (q.status === 'paid' && changed) fail(`แก้ไม่ได้: คำขอจ่าย ${q.code} ของบิลนี้จ่ายแล้ว`);
    if (q.status !== 'paid' && existing.amount !== pu.amount) {
      if (pu.amount <= 0) fail('ยอดบิลต้องมากกว่า 0 เพราะมีคำขอจ่ายอยู่');
      const note = `แก้ยอดตามบิล ${formatBaht(q.amount)} → ${formatBaht(pu.amount)} บาท`;
      next = { ...next, requests: next.requests.map((x) => (x.id === q.id
        ? { ...x, amount: pu.amount, events: [...x.events, { at: nowIso(), by: actor, action: note, note: '' }] } : x)) };
    }
  }
  return next;
});

export const deletePurchase = mutation<{ date: string; purchaseId: string }, string>((s, { date, purchaseId }, actor) => {
  const r = getRound(s, date);
  const pu = r.purchases.find((x) => x.id === purchaseId);
  if (!pu) return fail('ไม่พบรายการซื้อ');
  if (pu.requestId && s.requests.find((q) => q.id === pu.requestId)?.status === 'paid')
    fail('ลบไม่ได้: คำขอจ่ายของรายการนี้จ่ายแล้ว');
  const q = pu.requestId ? s.requests.find((x) => x.id === pu.requestId) : undefined;
  if (q && (q.status === 'review' || q.status === 'due')) fail(`ลบบิลไม่ได้ มีคำขอจ่าย ${q.code} ที่ยังไม่ปิด ส่งกลับแก้ไขก่อน`);
  let next = put(s, stale({ ...r, purchases: r.purchases.filter((x) => x.id !== purchaseId) }));
  if (q && q.status === 'returned')
    next = { ...next, requests: next.requests.map((x) => (x.id === q.id
      ? { ...x, purchaseRef: null, events: [...x.events, { at: nowIso(), by: actor, action: 'ยกเลิกการผูกบิลซื้อ (ลบบิล)', note: '' }] } : x)) };
  return next;
});

export const setOverride = mutation<{ date: string; productId: string; qty: number | null; reason: string }, string>(
  (s, { date, productId, qty, reason }, actor) => {
    const r = getRound(s, date);
    if (!s.products.some((p) => p.id === productId)) fail('ไม่พบสินค้า');
    const overrides = { ...r.overrides };
    if (qty === null) delete overrides[productId];
    else {
      if (!reason.trim()) fail('ต้องระบุเหตุผลที่แก้ยอด');
      if (!Number.isFinite(qty) || qty < 0) fail('จำนวนต้องไม่ติดลบ');
      overrides[productId] = { qty: roundQty(qty), reason: reason.trim(), at: nowIso(), by: actor };
    }
    return put(s, stale({ ...r, overrides }));
  });

export const saveOpening = mutation<{ date: string }, string>((s, { date }, actor) => {
  const r = getRound(s, date);
  if (r.purchases.length === 0) fail('บันทึกและยืนยันบิลซื้ออย่างน้อยหนึ่งรายการก่อน');
  const rows = openingRows(s, date).map((x) => ({ productId: x.productId, qty: x.qty }));
  return put(s, { ...r, opening: { at: nowIso(), by: actor, rows }, openingStale: false });
});

export const recordExport = mutation<{ date: string }, string>((s, { date }, actor) => {
  const r = getRound(s, date);
  const st = roundStatus(r);
  if (st !== 'readyToExport' && st !== 'exported') fail('ยังส่งออกไม่ได้ ต้องตรวจยอดเปิดร้านให้เสร็จก่อน');
  return put(s, { ...r, exports: [...r.exports, { at: nowIso(), by: actor }] });
});

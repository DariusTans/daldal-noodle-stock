import type { FundId, Override, Product, Purchase, PurchaseSource, Round, ShopState } from './types.js';
import { spendFund } from './funds.js';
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

interface LineInput { productId: string; qty: number; amount: number }
interface PurchaseInput extends LineInput { date: string; id?: string; vendorId: string;
  evidenceId?: string | null; evidenceName?: string | null;
  /** Fund that pays for this line now; null = not paid yet; omitted = keep what the line had. */
  fundId?: FundId | null }

function checkLine(s: ShopState, l: LineInput): void {
  if (!s.products.some((p) => p.id === l.productId)) fail('ไม่พบสินค้า');
  if (!(l.qty > 0)) fail('จำนวนซื้อต้องมากกว่า 0');
  if (!Number.isInteger(l.amount) || l.amount < 0) fail('ยอดซื้อไม่ถูกต้อง');
}
const productName = (s: ShopState, id: string) => s.products.find((p) => p.id === id)?.name ?? id;
const vendorName = (s: ShopState, id: string) => s.vendors.find((v) => v.id === id)?.name ?? id;

interface BillLineInput extends LineInput {
  /** An existing line of the bill being edited (keeps its payment request). */
  id?: string;
}
interface BillInput {
  date: string; vendorId: string; fundId: FundId | null; lines: BillLineInput[];
  /** Number printed on the bill. */
  billNo?: string | null;
  /** How the bill was entered. undefined = keep the edited bill's, or 'manual' for a new one. */
  source?: PurchaseSource;
  /** Editing: every line the bill has now. The bill becomes exactly `lines`. */
  replaces?: string[];
  /** undefined = keep the bill's evidence. */
  evidenceId?: string | null; evidenceName?: string | null;
}

const sameLine = (a: Purchase, b: Purchase) => a.productId === b.productId && a.qty === b.qty && a.amount === b.amount;

/**
 * Turn the lines `old` of one bill into `next` (empty = delete the bill): keep its payment
 * requests in step and move the money each fund paid. `label` names the bill in the fund log.
 */
function rebill(s: ShopState, date: string, old: Purchase[], next: Purchase[], actor: string, label: string, removing: boolean): ShopState {
  let out = s;
  // payment requests: a paid one freezes its lines, an open one follows the new total
  for (const qid of new Set(old.map((o) => o.requestId).filter((x): x is string => !!x))) {
    const q = s.requests.find((x) => x.id === qid);
    if (!q) continue;
    const was = old.filter((o) => o.requestId === qid);
    const now = next.filter((n) => n.requestId === qid);
    const amount = now.reduce((n, l) => n + l.amount, 0);
    const changed = was.length !== now.length || was.some((w) => { const n = now.find((x) => x.id === w.id); return !n || !sameLine(w, n); });
    if (q.status === 'paid') {
      if (changed) fail(removing ? 'ลบไม่ได้: คำขอจ่ายของบิลนี้จ่ายแล้ว' : `แก้ไม่ได้: คำขอจ่าย ${q.code} ของบิลนี้จ่ายแล้ว`);
      continue;
    }
    if (now.length === 0) {
      if (q.status !== 'returned') fail(`ลบบิลไม่ได้ มีคำขอจ่าย ${q.code} ที่ยังไม่ปิด ส่งกลับแก้ไขก่อน`);
      out = { ...out, requests: out.requests.map((x) => (x.id === q.id
        ? { ...x, purchaseRef: null, events: [...x.events, { at: nowIso(), by: actor, action: 'ยกเลิกการผูกบิลซื้อ (ลบบิล)', note: '' }] } : x)) };
      continue;
    }
    if (amount <= 0) fail('ยอดบิลต้องมากกว่า 0 เพราะมีคำขอจ่ายอยู่');
    const ref = q.purchaseRef && { ...q.purchaseRef, purchaseId: now[0]!.id, ...(q.purchaseRef.purchaseIds ? { purchaseIds: now.map((n) => n.id) } : {}) };
    const events = amount === q.amount ? q.events
      : [...q.events, { at: nowIso(), by: actor, action: `แก้ยอดตามบิล ${formatBaht(q.amount)} → ${formatBaht(amount)} บาท`, note: '' }];
    out = { ...out, requests: out.requests.map((x) => (x.id === q.id ? { ...x, amount, purchaseRef: ref, events } : x)) };
  }
  // funds: what each fund paid before against what it pays now
  const paid = (ls: Purchase[]) => {
    const m = new Map<FundId, number>();
    for (const l of ls) if (l.paidFund) m.set(l.paidFund, (m.get(l.paidFund) ?? 0) + l.amount);
    return m;
  };
  const before = paid(old);
  const after = paid(next);
  const ref = { round: date, purchaseIds: [...new Set([...next, ...old].map((l) => l.id))] };
  for (const fund of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(fund) ?? 0;
    const a = after.get(fund) ?? 0;
    if (a === b) continue;
    const reason = b === 0 ? `จ่ายบิล ${label}`
      : a === 0 ? `คืนเงิน (${removing ? 'ลบบิล' : 'เปลี่ยนการจ่าย'}) ${label}`
      : `แก้ยอดบิล ${label} ${formatBaht(b)} → ${formatBaht(a)} บาท`;
    out = spendFund(out, fund, a - b, reason, actor, ref);
  }
  return out;
}

/**
 * Record one bill, or replace the lines of one (`replaces`): every line at once, and when
 * `fundId` is set the bill total comes out of that fund as a logged change linked to the lines.
 * Any bad line saves nothing.
 */
export const saveBill = mutation<BillInput, string>((s, i, actor) => {
  const r = getRound(s, i.date);
  if (!s.vendors.some((v) => v.id === i.vendorId)) fail('ไม่พบผู้ขาย');
  if (i.lines.length === 0) fail('บิลต้องมีอย่างน้อย 1 รายการ');
  for (const l of i.lines) checkLine(s, l);
  const old = (i.replaces ?? []).map((id) => r.purchases.find((x) => x.id === id) ?? fail('ไม่พบรายการซื้อ'));
  for (const l of i.lines) if (l.id && !old.some((o) => o.id === l.id)) fail('ไม่พบรายการซื้อ');
  const requests = [...new Set(old.map((o) => o.requestId).filter(Boolean))];
  if (i.fundId && requests.length) fail('บิลนี้มีคำขอจ่ายแล้ว จ่ายผ่านคำขอจ่ายแทน');
  // a bill paid through one request: lines added to it are paid by that request too
  const shared = requests.length === 1 && old.every((o) => o.requestId === requests[0]) ? requests[0]! : null;
  const billId = old.find((o) => o.billId)?.billId ?? uid('bl', 7);
  const billNo = i.billNo === undefined ? (old.find((o) => o.billNo)?.billNo ?? null) : (i.billNo?.trim() || null);
  const evidenceId = i.evidenceId === undefined ? (old[0]?.evidenceId ?? null) : i.evidenceId;
  const evidenceName = i.evidenceId === undefined ? (old[0]?.evidenceName ?? null) : (i.evidenceName ?? null);
  const source: PurchaseSource = i.source ?? old.find((o) => o.source)?.source ?? 'manual';
  const at = nowIso();
  const next: Purchase[] = i.lines.map((l) => {
    const o = l.id ? old.find((x) => x.id === l.id) : undefined;
    return {
      id: o?.id ?? uid('pu', 7), productId: l.productId, vendorId: i.vendorId, qty: roundQty(l.qty), amount: l.amount,
      evidenceId, evidenceName, requestId: o ? o.requestId : shared, at: o?.at ?? at, by: actor, billId, billNo, source,
      ...(i.fundId ? { paidFund: i.fundId } : {}),
    };
  });
  const oldIds = new Set(old.map((o) => o.id));
  const at0 = r.purchases.findIndex((x) => oldIds.has(x.id));
  const rest = r.purchases.filter((x) => !oldIds.has(x.id));
  const purchases = at0 < 0 ? [...rest, ...next]
    : [...r.purchases.slice(0, at0).filter((x) => !oldIds.has(x.id)), ...next, ...r.purchases.slice(at0).filter((x) => !oldIds.has(x.id))];
  const label = old.length ? vendorName(s, i.vendorId) : `${vendorName(s, i.vendorId)} · ${next.length} รายการ`;
  return rebill(put(s, stale({ ...r, purchases })), r.date, old, next, actor, label, false);
});

/** Delete every line of one bill, giving back what a fund paid for it. */
export const deleteBill = mutation<{ date: string; purchaseIds: string[] }, string>((s, { date, purchaseIds }, actor) => {
  const r = getRound(s, date);
  if (purchaseIds.length === 0) fail('ไม่พบรายการซื้อ');
  const old = purchaseIds.map((id) => r.purchases.find((x) => x.id === id) ?? fail('ไม่พบรายการซื้อ'));
  const ids = new Set(purchaseIds);
  const next = put(s, stale({ ...r, purchases: r.purchases.filter((x) => !ids.has(x.id)) }));
  return rebill(next, date, old, [], actor, vendorName(s, old[0]!.vendorId), true);
});

/** Move money for one line whose payment changed from `before` to `after` (fund + amount). */
function repay(s: ShopState, date: string, pu: Purchase, before: { fund: FundId | null; amount: number },
  after: { fund: FundId | null; amount: number }, actor: string): ShopState {
  const bill = { round: date, purchaseIds: [pu.id] };
  const name = productName(s, pu.productId);
  if (before.fund && before.fund === after.fund) {
    const delta = after.amount - before.amount;
    return delta === 0 ? s
      : spendFund(s, before.fund, delta, `แก้ยอดบิล ${name} ${formatBaht(before.amount)} → ${formatBaht(after.amount)} บาท`, actor, bill);
  }
  let next = s;
  if (before.fund) next = spendFund(next, before.fund, -before.amount, `คืนเงิน (เปลี่ยนการจ่าย) ${name}`, actor, bill);
  if (after.fund) next = spendFund(next, after.fund, after.amount, `จ่ายบิล ${vendorName(s, pu.vendorId)} · ${name}`, actor, bill);
  return next;
}

export const savePurchase = mutation<PurchaseInput, string>((s, i, actor) => {
  const r = getRound(s, i.date);
  checkLine(s, i);
  if (!s.vendors.some((v) => v.id === i.vendorId)) fail('ไม่พบผู้ขาย');
  const existing = i.id ? r.purchases.find((x) => x.id === i.id) : undefined;
  if (i.id && !existing) fail('ไม่พบรายการซื้อ');
  const fund = i.fundId === undefined ? (existing?.paidFund ?? null) : i.fundId;
  if (fund && existing?.requestId) fail('รายการนี้มีคำขอจ่ายแล้ว จ่ายผ่านคำขอจ่ายแทน');
  const pu: Purchase = {
    id: existing?.id ?? uid('pu', 7), productId: i.productId, vendorId: i.vendorId, qty: roundQty(i.qty), amount: i.amount,
    evidenceId: i.evidenceId ?? existing?.evidenceId ?? null, evidenceName: i.evidenceName ?? existing?.evidenceName ?? null,
    requestId: existing?.requestId ?? null, at: nowIso(), by: actor,
    ...(fund ? { paidFund: fund } : {}),
    // an edited line keeps how it was entered
    ...(existing?.source ? { source: existing.source } : {}),
  };
  const purchases = existing ? r.purchases.map((x) => (x.id === pu.id ? pu : x)) : [...r.purchases, pu];
  let next = put(s, stale({ ...r, purchases }));
  next = repay(next, r.date, pu, { fund: existing?.paidFund ?? null, amount: existing?.amount ?? 0 }, { fund, amount: pu.amount }, actor);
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
  if (pu.paidFund)
    next = spendFund(next, pu.paidFund, -pu.amount, `คืนเงิน (ลบบิล) ${productName(s, pu.productId)}`, actor,
      { round: r.date, purchaseIds: [pu.id] });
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

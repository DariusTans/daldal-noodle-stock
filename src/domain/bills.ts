import type { FundId, Purchase, PurchaseSource, Round, ShopState } from './types.js';
import { boughtPosQty, openingRows, planQty } from './rounds.js';
import { roundQty } from './util.js';

/** One bill of a round: the purchase lines bought together from one shop. */
export interface Bill {
  /** Stable key for the UI: the bill id, or for older lines their evidence + vendor (or vendor alone). */
  key: string;
  /** Number printed on the bill; null when unknown. */
  no: string | null;
  vendorId: string;
  evidenceId: string | null;
  evidenceName: string | null;
  lines: Purchase[];
  total: number;
  /** Funds the lines were paid from (normally one; older lines may differ). */
  funds: FundId[];
  /** Payment requests the lines are paid through (normally at most one). */
  requestIds: string[];
  at: string;
}

/**
 * Which bill a line belongs to. Lines saved as a bill carry a bill id; older lines are grouped
 * by the bill photo they share, and lines without a photo by shop ("บิลไม่มีเลขที่").
 */
export const billKeyOf = (pu: Purchase): string =>
  pu.billId ? `b:${pu.billId}` : pu.evidenceId ? `e:${pu.evidenceId}:${pu.vendorId}` : `v:${pu.vendorId}`;

const unique = <T,>(xs: (T | null | undefined)[]): T[] => [...new Set(xs.filter((x): x is T => x != null))];

/** The round's bills, in the order they were first recorded. */
export function roundBills(r: Round): Bill[] {
  const groups = new Map<string, Purchase[]>();
  for (const pu of r.purchases) {
    const k = billKeyOf(pu);
    groups.set(k, [...(groups.get(k) ?? []), pu]);
  }
  return [...groups].map(([key, lines]) => {
    const first = lines[0]!;
    return {
      key,
      no: lines.find((l) => l.billNo)?.billNo ?? null,
      vendorId: first.vendorId,
      evidenceId: first.evidenceId,
      evidenceName: first.evidenceName,
      lines,
      total: lines.reduce((n, l) => n + l.amount, 0),
      funds: unique(lines.map((l) => l.paidFund)),
      requestIds: unique(lines.map((l) => l.requestId)),
      at: lines.reduce((m, l) => (l.at < m ? l.at : m), first.at),
    };
  });
}

export type ReconcileStatus = 'notBought' | 'short' | 'over' | 'extra' | 'matched';

export const RECONCILE_LABEL: Record<ReconcileStatus, string> = {
  notBought: 'ยังไม่ซื้อ',
  short: 'ซื้อไม่ครบ',
  over: 'ซื้อเกิน',
  extra: 'นอกแผน',
  matched: 'กระทบยอดแล้ว',
};

/** "งานค้างก่อน": what still needs a look comes first. */
export const RECONCILE_ORDER: ReconcileStatus[] = ['notBought', 'short', 'over', 'extra', 'matched'];

export interface ReconcileRow {
  productId: string;
  /** Planned this round, POS units. */
  plan: number;
  /** Bought on every bill of the round, POS units. */
  bought: number;
  /** Opening stock this round will export (override when set), POS units. */
  opening: number;
  status: ReconcileStatus;
  /** How this product's bill lines were entered, typed-in first; empty when no bill has it. */
  sources: PurchaseSource[];
}

const EPS = 1e-9;
export function reconcileStatus(plan: number, bought: number): ReconcileStatus {
  if (plan <= 0) return 'extra';
  if (bought <= 0) return 'notBought';
  if (Math.abs(bought - plan) < EPS) return 'matched';
  return bought < plan ? 'short' : 'over';
}

/** A line counts as done when its product is bought at least as planned. */
export const meetsPlan = (st: ReconcileStatus): boolean => st === 'matched' || st === 'over';

/**
 * Per product: was it bought as planned, and what opening stock does that give? Covers every
 * product the plan wants to buy and every product on a bill.
 */
export function reconcileRows(s: ShopState, date: string): ReconcileRow[] {
  const r = s.rounds[date];
  if (!r) return [];
  const opening = new Map(openingRows(s, date).map((x) => [x.productId, x.qty]));
  const left = new Map((r.posImport?.rows ?? []).map((x) => [x.productId, x.left]));
  const ids = [...left.keys()];
  for (const pu of r.purchases) if (!ids.includes(pu.productId)) ids.push(pu.productId);
  const out: ReconcileRow[] = [];
  for (const id of ids) {
    const p = s.products.find((x) => x.id === id);
    if (!p) continue;
    const plan = left.has(id) ? planQty(r, p, left.get(id)!) : 0;
    const bought = boughtPosQty(r, p);
    if (plan <= 0 && bought <= 0) continue;
    const has = (src: PurchaseSource) => r.purchases.some((pu) => pu.productId === id && (pu.source ?? 'manual') === src);
    const sources = (['manual', 'scan'] as const).filter(has);
    out.push({ productId: id, plan: roundQty(plan), bought, opening: opening.get(id) ?? 0, status: reconcileStatus(plan, bought), sources });
  }
  return out;
}

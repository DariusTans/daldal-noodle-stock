import type { BillRef, Fund, FundChange, FundId, FundKind, ShopState } from './types.js';
import { fail, mutation } from './util.js';
import { nowIso } from './runtime.js';

export const DEFAULT_FUNDS: Omit<Fund, 'balance'>[] = [
  { id: 'working', name: 'เงินหมุนในร้าน', use: 'ซื้อวัตถุดิบจากเงินหมุนรายวัน' },
  { id: 'capital', name: 'เงินทุน', use: 'สำหรับอุปกรณ์และของชิ้นใหญ่' },
  { id: 'profit', name: 'กำไรสะสม', use: 'ยอดที่เก็บไว้' },
];

/** Legend and stacking order. */
export const FUND_KINDS: readonly FundKind[] = ['topup', 'storefront', 'bill', 'other'];
export const FUND_KIND_LABEL: Record<FundKind, string> = {
  topup: 'เติมเงิน', storefront: 'รับเงินหน้าร้าน', bill: 'จ่ายตามบิล', other: 'จ่ายอื่น ๆ',
};
export const isInflow = (kind: FundKind): boolean => kind === 'topup' || kind === 'storefront';

/** The kind of a fund change; rows saved before kinds existed are inferred from what they link to. */
export function fundKind(h: FundChange, s: ShopState): FundKind {
  if (h.kind) return h.kind;
  if (h.bill) return 'bill';
  if (h.requestId) return s.requests.find((q) => q.id === h.requestId)?.purchaseRef ? 'bill' : 'other';
  return h.to > h.from ? 'topup' : 'other';
}

/** Set a fund balance and record the change. Shared by payRequest and adjustFund. */
export function changeFund(
  s: ShopState, fundId: FundId, to: number, reason: string, actor: string, requestId: string | null, kind: FundKind, bill?: BillRef,
): ShopState {
  const fund = s.funds.find((f) => f.id === fundId) ?? fail('ไม่พบกองเงิน');
  return {
    ...s,
    funds: s.funds.map((f) => (f.id === fundId ? { ...f, balance: to } : f)),
    fundHistory: [...s.fundHistory, { fundId, from: fund.balance, to, reason, at: nowIso(), by: actor, requestId, ...(bill ? { bill } : {}), kind }],
  };
}

/** Take `amount` out of a fund (negative = put it back) for some purchase lines. */
export function spendFund(s: ShopState, fundId: FundId, amount: number, reason: string, actor: string, bill: BillRef): ShopState {
  const fund = s.funds.find((f) => f.id === fundId) ?? fail('ไม่พบกองเงิน');
  return changeFund(s, fundId, fund.balance - amount, reason, actor, null, 'bill', bill);
}

/** Kinds a person can record by hand; จ่ายตามบิล comes only from paying a bill. */
export type EntryKind = Exclude<FundKind, 'bill'>;
export const ENTRY_KINDS: readonly EntryKind[] = ['topup', 'storefront', 'other'];

/** Money in or out of a fund, tagged; the kind decides the direction. `from` = balance the person saw. */
export const recordFundEntry = mutation<{ fundId: FundId; kind: EntryKind; amount: number; from: number; note: string }, string>(
  (s, { fundId, kind, amount, from, note }, actor) => {
    if (!ENTRY_KINDS.includes(kind)) fail('ประเภทรายการไม่ถูกต้อง');
    if (!Number.isInteger(amount) || amount <= 0) fail('จำนวนเงินต้องมากกว่า 0');
    const fund = s.funds.find((f) => f.id === fundId) ?? fail('ไม่พบกองเงิน');
    if (fund.balance !== from) fail('ยอดกองเงินเปลี่ยนไปแล้ว กรุณาเปิดใหม่');
    const to = isInflow(kind) ? from + amount : from - amount;
    return changeFund(s, fundId, to, note.trim() || FUND_KIND_LABEL[kind], actor, null, kind);
  });

export const adjustFund =mutation<{ fundId: FundId; balance: number; from: number; reason: string }, string>((s, { fundId, balance, from, reason }, actor) => {
  if (!Number.isInteger(balance)) fail('ยอดกองเงินไม่ถูกต้อง');
  if (!reason.trim()) fail('ต้องระบุเหตุผลที่ปรับยอด');
  const fund = s.funds.find((f) => f.id === fundId) ?? fail('ไม่พบกองเงิน');
  if (fund.balance !== from) fail('ยอดกองเงินเปลี่ยนไปแล้ว กรุณาเปิดใหม่');
  return changeFund(s, fundId, balance, reason.trim(), actor, null, balance > fund.balance ? 'topup' : 'other');
});

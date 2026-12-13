import type { FundId, PayRequest, PurchaseRef, RequestStatus, ShopState } from './types.js';
import { fail, formatBaht, mutation } from './util.js';
import { nowIso, uid } from './runtime.js';
import { changeFund } from './funds.js';

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  review: 'รออนุมัติ', due: 'รอจ่าย', paid: 'จ่ายแล้ว', returned: 'ส่งกลับแก้ไข',
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function getRequest(s: ShopState, id: string): PayRequest {
  return s.requests.find((q) => q.id === id) ?? fail('ไม่พบคำขอจ่าย');
}
function need(q: PayRequest, ...allowed: RequestStatus[]): void {
  if (!allowed.includes(q.status)) fail(`สถานะคำขอไม่ใช่${allowed.map((a) => REQUEST_STATUS_LABEL[a]).join('หรือ')}`);
}
const put = (s: ShopState, q: PayRequest): ShopState => ({ ...s, requests: s.requests.map((x) => (x.id === q.id ? q : x)) });
const withEvent = (q: PayRequest, by: string, action: string, note = ''): PayRequest =>
  ({ ...q, events: [...q.events, { at: nowIso(), by, action, note }] });

/** Every purchase line a request pays for. */
export const refIds = (ref: PurchaseRef): string[] => ref.purchaseIds?.length ? ref.purchaseIds : [ref.purchaseId];

interface Fields { title: string; payee: string; amount: number; due: string }
function checkFields(i: Fields): Fields {
  const title = i.title.trim();
  const payee = i.payee.trim();
  if (!title) fail('ต้องระบุชื่อรายการ');
  if (!payee) fail('ต้องระบุผู้รับเงิน');
  if (!Number.isInteger(i.amount) || i.amount <= 0) fail('ยอดเงินต้องมากกว่า 0');
  if (!DATE.test(i.due)) fail('วันครบกำหนดไม่ถูกต้อง');
  return { title, payee, amount: i.amount, due: i.due };
}

export const createRequest = mutation<Fields & { purchaseRef?: PurchaseRef }, string>((s, i, actor) => {
  const f = checkFields(i);
  const id = uid('rq', 7);
  let next = s;
  const ref = i.purchaseRef ?? null;
  if (ref) {
    const r = s.rounds[ref.round] ?? fail('ไม่พบรอบเติมสต็อก');
    const ids = refIds(ref);
    for (const pid of ids) {
      const pu = r.purchases.find((x) => x.id === pid) ?? fail('ไม่พบรายการซื้อ');
      if (pu.requestId) fail('รายการซื้อนี้มีคำขอจ่ายแล้ว');
      if (pu.paidFund) fail('รายการซื้อนี้จ่ายจากกองเงินแล้ว');
    }
    const purchases = r.purchases.map((x) => (ids.includes(x.id) ? { ...x, requestId: id } : x));
    next = { ...s, rounds: { ...s.rounds, [r.date]: { ...r, purchases } } };
  }
  const q: PayRequest = { id, code: `GT-${String(s.nextRequestNo).padStart(3, '0')}`, ...f, status: 'review',
    purchaseRef: ref ? { round: ref.round, purchaseId: ref.purchaseId, ...(ref.purchaseIds ? { purchaseIds: [...ref.purchaseIds] } : {}) } : null,
    returnReason: null, paid: null, events: [] };
  return { ...next, nextRequestNo: s.nextRequestNo + 1, requests: [...s.requests, withEvent(q, actor, 'ส่งคำขอให้พิจารณา')] };
});

export const updateRequest = mutation<Fields & { id: string }, string>((s, i, actor) => {
  const q = getRequest(s, i.id);
  need(q, 'returned');
  const f = checkFields(i);
  if (q.purchaseRef) {
    const ids = refIds(q.purchaseRef);
    const lines = s.rounds[q.purchaseRef.round]?.purchases.filter((x) => ids.includes(x.id)) ?? [];
    if (lines.length && lines.reduce((n, l) => n + l.amount, 0) !== f.amount) fail('ยอดต้องตรงกับบิลซื้อ แก้ยอดที่บิลซื้อแทน');
  }
  return put(s, withEvent({ ...q, ...f }, actor, 'แก้ไขคำขอ'));
});

export const submitRequest = mutation<{ id: string }, string>((s, { id }, actor) => {
  const q = getRequest(s, id);
  need(q, 'returned');
  return put(s, withEvent({ ...q, status: 'review', returnReason: null }, actor, 'ส่งพิจารณาใหม่'));
});

export const approveRequest = mutation<{ id: string }, string>((s, { id }, actor) => {
  const q = getRequest(s, id);
  need(q, 'review');
  return put(s, withEvent({ ...q, status: 'due' }, actor, 'อนุมัติคำขอ'));
});

export const returnRequest = mutation<{ id: string; reason: string }, string>((s, { id, reason }, actor) => {
  const q = getRequest(s, id);
  need(q, 'review', 'due');
  const why = reason.trim();
  if (!why) fail('ต้องระบุเหตุผลที่ส่งกลับ');
  return put(s, withEvent({ ...q, status: 'returned', returnReason: why }, actor, 'ส่งกลับแก้ไข', why));
});

export const payRequest = mutation<{ id: string; date: string; fundId: FundId; evidenceId: string; evidenceName: string }, string>(
  (s, i, actor) => {
    const q = getRequest(s, i.id);
    need(q, 'due');
    if (!DATE.test(i.date)) fail('ต้องระบุวันที่จ่าย');
    if (!i.evidenceId?.trim() || !i.evidenceName?.trim()) fail('ต้องแนบหลักฐานการจ่าย');
    const fund = s.funds.find((f) => f.id === i.fundId) ?? fail('ไม่พบกองเงิน');
    const paid = { date: i.date, fundId: i.fundId, evidenceId: i.evidenceId, evidenceName: i.evidenceName, by: actor, at: nowIso() };
    const next = changeFund(s, i.fundId, fund.balance - q.amount, `จ่าย ${q.code}`, actor, q.id, q.purchaseRef ? 'bill' : 'other');
    return put(next, withEvent({ ...q, status: 'paid', paid }, actor, `บันทึกการจ่าย ${formatBaht(q.amount)} บาท`));
  });

/** Waiting for payment and due today or earlier ("ถึงกำหนด"). */
export const isOverdue = (q: PayRequest, today: string): boolean => q.status === 'due' && q.due <= today;

export const requestsDue = (s: ShopState, today: string): PayRequest[] =>
  s.requests.filter((q) => isOverdue(q, today));

/** Status dropdown on the money page (D-6): every status plus "ถึงกำหนดจ่าย". */
export type RequestFilter = RequestStatus | 'overdue';
export const REQUEST_FILTERS: { value: RequestFilter | null; label: string }[] = [
  { value: null, label: 'ทุกสถานะ' },
  { value: 'review', label: REQUEST_STATUS_LABEL.review },
  { value: 'due', label: REQUEST_STATUS_LABEL.due },
  { value: 'overdue', label: 'ถึงกำหนดจ่าย' },
  { value: 'paid', label: REQUEST_STATUS_LABEL.paid },
  { value: 'returned', label: REQUEST_STATUS_LABEL.returned },
];

/** URL → filter. Old links `status=due&overdue=1` still mean "ถึงกำหนดจ่าย". */
export function parseRequestFilter(status: string | null, overdue: string | null): RequestFilter | null {
  if (status === 'due' && overdue === '1') return 'overdue';
  return REQUEST_FILTERS.some((f) => f.value === status) ? (status as RequestFilter) : null;
}

export const filterRequests = (list: PayRequest[], f: RequestFilter | null, today: string): PayRequest[] =>
  list
    .filter((q) => (f === 'overdue' ? isOverdue(q, today) : !f || q.status === f))
    .sort((a, b) => a.due.localeCompare(b.due) || b.code.localeCompare(a.code));

/** Rows the prototype highlights: waiting for approval or due for payment. */
export const needsAttention = (q: PayRequest, today: string): boolean => q.status === 'review' || isOverdue(q, today);

/** Who acts next ("ผู้ทำต่อ"). */
export const NEXT_ACTOR: Record<RequestStatus, string> = {
  review: 'ผู้อนุมัติ', due: 'ผู้จ่ายเงิน', returned: 'ผู้ขอจ่าย', paid: 'เสร็จสิ้น',
};

export interface RequestDraft {
  title: string; payee: string; amount: number;
  ref: PurchaseRef; evidenceName: string | null;
}

/** Prefill for "สร้างคำขอจ่าย" from a bill in a round. */
export function requestDraftFromPurchase(s: ShopState, round: string, purchaseId: string): RequestDraft | null {
  const pu = s.rounds[round]?.purchases.find((p) => p.id === purchaseId);
  if (!pu) return null;
  return {
    title: `ค่าวัตถุดิบ · ${s.products.find((p) => p.id === pu.productId)?.name ?? pu.productId}`,
    payee: s.vendors.find((v) => v.id === pu.vendorId)?.name ?? '',
    amount: pu.amount,
    ref: { round, purchaseId },
    evidenceName: pu.evidenceName,
  };
}

/** Prefill for "สร้างคำขอจ่าย" for a whole bill (its lines `purchaseIds`). */
export function requestDraftFromBill(s: ShopState, round: string, purchaseIds: string[]): RequestDraft | null {
  const lines = s.rounds[round]?.purchases.filter((p) => purchaseIds.includes(p.id)) ?? [];
  const first = lines[0];
  if (!first || lines.length !== purchaseIds.length) return null;
  const vendor = s.vendors.find((v) => v.id === first.vendorId)?.name ?? '';
  const no = lines.find((l) => l.billNo)?.billNo;
  return {
    title: `ค่าวัตถุดิบ · ${vendor}${no ? ` บิล ${no}` : ''} · ${lines.length} รายการ`,
    payee: vendor,
    amount: lines.reduce((n, l) => n + l.amount, 0),
    ref: { round, purchaseId: first.id, purchaseIds: lines.map((l) => l.id) },
    evidenceName: first.evidenceName,
  };
}

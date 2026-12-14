/** Fund changes carry a kind tag (เติมเงิน / รับเงินหน้าร้าน / จ่ายตามบิล / จ่ายอื่น ๆ); older rows get one inferred on read. */
import { describe, it, expect } from 'vitest';
import { emptyShop } from '../../../src/domain/empty.js';
import { validate } from '../../../src/domain/validate.js';
import { adjustFund, fundKind, recordFundEntry } from '../../../src/domain/funds.js';
import { createRound, deleteBill, saveBill } from '../../../src/domain/rounds.js';
import { approveRequest, createRequest, payRequest } from '../../../src/domain/requests.js';
import type { FundChange, Product, ShopState } from '../../../src/domain/types.js';

const D = '2026-11-20';
const prod: Product = { id: 'A', sku: 'A', handle: 'A', name: 'PA', category: '', cost: 0, tracked: true, posRow: {}, goal: 0,
  posUnit: 'u', buyUnit: 'b', ratio: 1, defaultVendorId: null, active: true };
const base = (): ShopState => {
  const s = createRound({ ...emptyShop(), vendors: [{ id: 'v1', name: 'ตลาดสด' }], products: [prod] }, { date: D }, 'u');
  return { ...s, funds: s.funds.map((f) => (f.id === 'working' ? { ...f, balance: 10_000 } : f)) };
};
const bill = (s: ShopState, fundId: 'working' | null, billNo?: string) =>
  saveBill(s, { date: D, vendorId: 'v1', fundId, billNo, lines: [{ productId: 'A', qty: 1, amount: 1_000 }] }, 'u');
/** A request paid from `working`; `linked` ties it to an unpaid bill line. */
const paidRequest = (s: ShopState, linked: boolean) => {
  let t = s;
  let purchaseRef;
  if (linked) {
    t = bill(t, null);
    const pu = t.rounds[D].purchases.at(-1)!;
    purchaseRef = { round: D, purchaseId: pu.id };
  }
  t = createRequest(t, { title: 'T', payee: 'P', amount: 500, due: D, purchaseRef }, 'u');
  const id = t.requests.at(-1)!.id;
  t = approveRequest(t, { id }, 'u');
  return { s: payRequest(t, { id, date: D, fundId: 'working', evidenceId: 'e1', evidenceName: 'a.jpg' }, 'u'), id };
};

describe('fund kind tags', () => {
  it('TC-067 | fundKind เดาแท็กแถวเก่า: bill > requestId ตาม purchaseRef > ทิศยอด', () => {
    const linked = paidRequest(base(), true);
    const loose = paidRequest(linked.s, false);
    const s = loose.s;
    const row = { fundId: 'working' as const, reason: 'x', at: '2026-11-20T02:00:00Z', by: 'a', requestId: null };
    const ref = { round: D, purchaseIds: ['p'] };
    expect(fundKind({ ...row, from: 100, to: 50, bill: ref }, s)).toBe('bill');
    expect(fundKind({ ...row, from: 150, to: 50, bill: ref }, s)).toBe('bill');
    expect(fundKind({ ...row, from: 50, to: 150, bill: ref }, s)).toBe('bill');
    expect(fundKind({ ...row, from: 100, to: 50, requestId: linked.id }, s)).toBe('bill');
    expect(fundKind({ ...row, from: 100, to: 50, requestId: loose.id }, s)).toBe('other');
    expect(fundKind({ ...row, from: 100, to: 50, requestId: 'missing' }, s)).toBe('other');
    expect(fundKind({ ...row, from: 50, to: 100 }, s)).toBe('topup');
    expect(fundKind({ ...row, from: 100, to: 50 }, s)).toBe('other');
    expect(fundKind({ ...row, from: 50, to: 100, kind: 'storefront' }, s)).toBe('storefront');
  });

  it('TC-068 | การเปลี่ยนยอดใหม่ทุกทางบันทึก kind', () => {
    const last = (s: ShopState) => s.fundHistory.at(-1)!.kind;
    expect(last(adjustFund(base(), { fundId: 'working', balance: 12_000, from: 10_000, reason: 'นับได้' }, 'u'))).toBe('topup');
    expect(last(adjustFund(base(), { fundId: 'working', balance: 9_000, from: 10_000, reason: 'นับได้' }, 'u'))).toBe('other');
    const paid = bill(base(), 'working');
    expect(last(paid)).toBe('bill');
    const ids = paid.rounds[D].purchases.map((p) => p.id);
    expect(last(deleteBill(paid, { date: D, purchaseIds: ids }, 'u'))).toBe('bill');
    expect(last(paidRequest(base(), true).s)).toBe('bill');
    expect(last(paidRequest(base(), false).s)).toBe('other');
  });

  it('TC-070 | recordFundEntry: ทิศตามแท็ก และปฏิเสธข้อมูลผิด', () => {
    const s = base();
    let t = recordFundEntry(s, { fundId: 'working', kind: 'storefront', amount: 1600, from: 10_000, note: '' }, 'a');
    expect(t.funds.find((f) => f.id === 'working')!.balance).toBe(11_600);
    expect(t.fundHistory.at(-1)).toMatchObject({ from: 10_000, to: 11_600, kind: 'storefront', reason: 'รับเงินหน้าร้าน', by: 'a' });
    t = recordFundEntry(t, { fundId: 'working', kind: 'other', amount: 600, from: 11_600, note: ' ค่าน้ำแข็ง ' }, 'a');
    expect(t.fundHistory.at(-1)).toMatchObject({ from: 11_600, to: 11_000, kind: 'other', reason: 'ค่าน้ำแข็ง' });
    t = recordFundEntry(t, { fundId: 'working', kind: 'topup', amount: 4200, from: 11_000, note: '' }, 'a');
    expect(t.fundHistory.at(-1)).toMatchObject({ to: 15_200, kind: 'topup', reason: 'เติมเงิน' });
    for (const amount of [0, -5, 12.5])
      expect(() => recordFundEntry(s, { fundId: 'working', kind: 'topup', amount, from: 10_000, note: '' }, 'a')).toThrow('จำนวนเงินต้องมากกว่า 0');
    expect(() => recordFundEntry(s, { fundId: 'working', kind: 'bill' as never, amount: 1, from: 10_000, note: '' }, 'a')).toThrow('ประเภทรายการไม่ถูกต้อง');
    expect(() => recordFundEntry(s, { fundId: 'working', kind: 'topup', amount: 1, from: 9_999, note: '' }, 'a')).toThrow('ยอดกองเงินเปลี่ยนไปแล้ว กรุณาเปิดใหม่');
  });

  it('TC-069 | validate ปฏิเสธ kind ที่ไม่รู้จัก', () => {
    const s = adjustFund(base(), { fundId: 'working', balance: 12_000, from: 10_000, reason: 'นับได้' }, 'u');
    validate(s);
    const bad = structuredClone(s);
    bad.fundHistory.push({ ...bad.fundHistory[0], kind: 'gift' } as unknown as FundChange);
    expect(() => validate(bad)).toThrow('ประเภทรายการกองเงินไม่ถูกต้อง');
  });
});

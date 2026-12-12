/**
 * Paying a bill from a shop fund at the moment it is recorded (scan bill or the manual form):
 * the fund drops by the bill total, the change is logged with a link to the bill, and later
 * edits or deletes move the money back automatically.
 */
import { describe, expect, it } from 'vitest';
import { emptyShop } from '../../src/domain/empty.js';
import { createRound, deletePurchase, saveBill, savePurchase } from '../../src/domain/rounds.js';
import { createRequest } from '../../src/domain/requests.js';
import type { Product, ShopState } from '../../src/domain/types.js';

const D = '2026-12-02';
const prod = (id: string): Product => ({ id, sku: id, handle: id, name: `P${id}`, category: '', cost: 0, tracked: true,
  posRow: {}, goal: 0, posUnit: 'u', buyUnit: 'b', ratio: 1, defaultVendorId: null, active: true });
const base = (): ShopState => {
  const s = createRound({ ...emptyShop(), vendors: [{ id: 'v1', name: 'Makro' }], products: [prod('A'), prod('B')] }, { date: D }, 'u');
  return { ...s, funds: s.funds.map((f) => (f.id === 'working' ? { ...f, balance: 100_000 } : f)) };
};
const bal = (s: ShopState, id = 'working') => s.funds.find((f) => f.id === id)!.balance;
const bill = (fundId: 'working' | 'capital' | null) => (s: ShopState) =>
  saveBill(s, {
    date: D, vendorId: 'v1', fundId, evidenceId: 'ev1', evidenceName: 'bill.jpg',
    lines: [{ productId: 'A', qty: 2, amount: 30_000 }, { productId: 'B', qty: 1, amount: 12_550 }],
  }, 'u');

describe('TC-061 | saveBill', () => {
  it('records every line and takes the bill total from the fund once, linked to the bill', () => {
    const s = bill('working')(base());
    const pus = s.rounds[D].purchases;
    expect(pus.map((p) => [p.productId, p.amount, p.paidFund, p.evidenceId])).toEqual([
      ['A', 30_000, 'working', 'ev1'], ['B', 12_550, 'working', 'ev1'],
    ]);
    expect(bal(s)).toBe(100_000 - 42_550);
    expect(s.fundHistory).toHaveLength(1);
    expect(s.fundHistory[0]).toMatchObject({
      fundId: 'working', from: 100_000, to: 57_450, reason: 'จ่ายบิล Makro · 2 รายการ', requestId: null,
      bill: { round: D, purchaseIds: pus.map((p) => p.id) },
    });
  });
  it('"not paid yet" records the lines and leaves every fund alone', () => {
    const s = bill(null)(base());
    expect(s.rounds[D].purchases.map((p) => p.paidFund ?? null)).toEqual([null, null]);
    expect(bal(s)).toBe(100_000);
    expect(s.fundHistory).toEqual([]);
  });
  it('a bad line saves nothing', () => {
    const s = base();
    expect(() => saveBill(s, { date: D, vendorId: 'v1', fundId: 'working',
      lines: [{ productId: 'A', qty: 1, amount: 100 }, { productId: 'A', qty: 0, amount: 100 }] }, 'u')).toThrow('จำนวนซื้อต้องมากกว่า 0');
    expect(() => saveBill(s, { date: D, vendorId: 'v1', fundId: 'working', lines: [] }, 'u')).toThrow('บิลต้องมีอย่างน้อย 1 รายการ');
  });
  it('a fund may go below zero (the shop paid more than the books said)', () => {
    const s = bill('capital')(base());
    expect(bal(s, 'capital')).toBe(-42_550);
  });
});

describe('TC-062 | editing a bill paid from a fund', () => {
  const paid = () => bill('working')(base());
  const first = (s: ShopState) => s.rounds[D].purchases[0];
  const edit = (s: ShopState, patch: { amount?: number; fundId?: 'working' | 'capital' | null }) => {
    const p = first(s);
    return savePurchase(s, { date: D, id: p.id, productId: p.productId, vendorId: p.vendorId, qty: p.qty,
      amount: patch.amount ?? p.amount, ...('fundId' in patch ? { fundId: patch.fundId } : {}) }, 'u');
  };

  it('a new amount moves only the difference', () => {
    const s = edit(paid(), { amount: 25_000 });
    expect(bal(s)).toBe(57_450 + 5_000);
    expect(s.fundHistory.at(-1)).toMatchObject({ from: 57_450, to: 62_450, reason: 'แก้ยอดบิล PA 300.00 → 250.00 บาท',
      bill: { round: D, purchaseIds: [first(s).id] } });
  });
  it('the same amount logs nothing', () => {
    const s = edit(paid(), {});
    expect(s.fundHistory).toHaveLength(1);
  });
  it('another fund: refund the old one, charge the new one', () => {
    const s = edit(paid(), { fundId: 'capital' });
    expect(bal(s)).toBe(57_450 + 30_000);
    expect(bal(s, 'capital')).toBe(-30_000);
    expect(first(s).paidFund).toBe('capital');
    expect(s.fundHistory.slice(1).map((h) => [h.fundId, h.reason])).toEqual([
      ['working', 'คืนเงิน (เปลี่ยนการจ่าย) PA'], ['capital', 'จ่ายบิล Makro · PA'],
    ]);
  });
  it('back to "not paid": refund', () => {
    const s = edit(paid(), { fundId: null });
    expect(bal(s)).toBe(87_450);
    expect(first(s).paidFund ?? null).toBeNull();
  });
  it('a manual purchase can be paid from a fund too', () => {
    const s = savePurchase(base(), { date: D, productId: 'A', vendorId: 'v1', qty: 1, amount: 9_900, fundId: 'working' }, 'u');
    expect(bal(s)).toBe(90_100);
    expect(s.fundHistory[0]).toMatchObject({ reason: 'จ่ายบิล Makro · PA' });
  });
  it('deleting a paid line refunds it', () => {
    const s0 = paid();
    const s = deletePurchase(s0, { date: D, purchaseId: first(s0).id }, 'u');
    expect(bal(s)).toBe(87_450);
    expect(s.fundHistory.at(-1)).toMatchObject({ reason: 'คืนเงิน (ลบบิล) PA', bill: { round: D, purchaseIds: [first(s0).id] } });
  });
});

describe('TC-063 | a bill is paid one way only', () => {
  it('no payment request for a line already paid from a fund', () => {
    const s = bill('working')(base());
    const pu = s.rounds[D].purchases[0];
    expect(() => createRequest(s, { title: 't', payee: 'p', amount: pu.amount, due: D,
      purchaseRef: { round: D, purchaseId: pu.id } }, 'u')).toThrow('รายการซื้อนี้จ่ายจากกองเงินแล้ว');
  });
  it('no fund payment for a line that already has a payment request', () => {
    let s = bill(null)(base());
    const pu = s.rounds[D].purchases[0];
    s = createRequest(s, { title: 't', payee: 'p', amount: pu.amount, due: D, purchaseRef: { round: D, purchaseId: pu.id } }, 'u');
    expect(() => savePurchase(s, { date: D, id: pu.id, productId: 'A', vendorId: 'v1', qty: pu.qty, amount: pu.amount,
      fundId: 'working' }, 'u')).toThrow('รายการนี้มีคำขอจ่ายแล้ว');
  });
});

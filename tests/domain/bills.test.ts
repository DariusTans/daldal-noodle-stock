/**
 * Bills in a round: lines saved together form one bill that is edited, paid and deleted as a
 * whole; older lines are grouped into bills by their photo (or shop). Reconciliation compares
 * what every bill bought against the plan, per product.
 */
import { describe, expect, it } from 'vitest';
import { emptyShop } from '../../src/domain/empty.js';
import { createRound, deleteBill, saveBill, savePurchase, setPlanQty } from '../../src/domain/rounds.js';
import { approveRequest, createRequest, payRequest, requestDraftFromBill, returnRequest, updateRequest } from '../../src/domain/requests.js';
import { reconcileRows, reconcileStatus, roundBills } from '../../src/domain/bills.js';
import { validate } from '../../src/domain/validate.js';
import type { Product, ShopState } from '../../src/domain/types.js';

const D = '2026-12-02';
const prod = (id: string, ratio = 1): Product => ({ id, sku: id, handle: id, name: `P${id}`, category: '', cost: 0, tracked: true,
  posRow: {}, goal: 0, posUnit: 'u', buyUnit: 'b', ratio, defaultVendorId: null, active: true });
const base = (): ShopState => {
  const s = createRound({ ...emptyShop(), vendors: [{ id: 'v1', name: 'Makro' }, { id: 'v2', name: 'Lotus' }],
    products: [prod('A'), prod('B'), prod('C', 10)] }, { date: D }, 'u');
  return { ...s, funds: s.funds.map((f) => (f.id === 'working' ? { ...f, balance: 100_000 } : f)) };
};
const bal = (s: ShopState, id = 'working') => s.funds.find((f) => f.id === id)!.balance;
const lines = (s: ShopState) => s.rounds[D].purchases;
const two = (s: ShopState, fundId: 'working' | null = 'working') => saveBill(s, {
  date: D, vendorId: 'v1', fundId, billNo: ' 0831 ', evidenceId: 'ev1', evidenceName: 'bill.jpg',
  lines: [{ productId: 'A', qty: 2, amount: 30_000 }, { productId: 'B', qty: 1, amount: 12_000 }],
}, 'u');

describe('TC-056 | roundBills', () => {
  it('lines saved together are one bill with its number, total and fund', () => {
    const s = two(base());
    const [b, ...rest] = roundBills(s.rounds[D]);
    expect(rest).toEqual([]);
    expect(b).toMatchObject({ no: '0831', vendorId: 'v1', evidenceName: 'bill.jpg', total: 42_000, funds: ['working'], requestIds: [] });
    expect(b!.lines.map((l) => l.productId)).toEqual(['A', 'B']);
  });
  it('older lines without a bill id group by photo and shop; lines without a photo group by shop', () => {
    let s = base();
    const line = (productId: string, vendorId: string, evidenceId: string | null) =>
      (s = savePurchase(s, { date: D, productId, vendorId, qty: 1, amount: 100, ...(evidenceId ? { evidenceId, evidenceName: `${evidenceId}.jpg` } : {}) }, 'u'));
    line('A', 'v1', 'e1');
    line('B', 'v1', 'e1');
    line('C', 'v1', null);
    line('A', 'v2', null);
    line('B', 'v2', null);
    const bills = roundBills(s.rounds[D]);
    expect(bills.map((b) => [b.vendorId, b.evidenceName, b.no, b.lines.map((l) => l.productId).join('')])).toEqual([
      ['v1', 'e1.jpg', null, 'AB'], ['v1', null, null, 'C'], ['v2', null, null, 'AB'],
    ]);
  });
});

describe('TC-057 | editing a whole bill', () => {
  it('replaces its lines, keeps the bill id and moves only the difference out of the fund', () => {
    const s0 = two(base());
    const [a] = lines(s0);
    const s = saveBill(s0, { date: D, vendorId: 'v1', fundId: 'working', replaces: lines(s0).map((l) => l.id),
      lines: [{ id: a!.id, productId: 'A', qty: 3, amount: 45_000 }, { productId: 'C', qty: 1, amount: 5_000 }] }, 'u');
    expect(lines(s).map((l) => [l.productId, l.qty, l.amount, l.billNo, l.evidenceName])).toEqual([
      ['A', 3, 45_000, '0831', 'bill.jpg'], ['C', 1, 5_000, '0831', 'bill.jpg'],
    ]);
    expect(lines(s)[0]!.id).toBe(a!.id);
    expect(new Set(lines(s).map((l) => l.billId)).size).toBe(1);
    expect(bal(s)).toBe(100_000 - 50_000);
    expect(s.fundHistory.at(-1)).toMatchObject({ reason: 'แก้ยอดบิล Makro 420.00 → 500.00 บาท', from: 58_000, to: 50_000 });
    validate(s);
  });
  it('switching the fund gives the old fund its money back and charges the new one', () => {
    const s0 = two(base());
    const s = saveBill(s0, { date: D, vendorId: 'v1', fundId: 'capital', replaces: lines(s0).map((l) => l.id),
      lines: lines(s0).map((l) => ({ id: l.id, productId: l.productId, qty: l.qty, amount: l.amount })) }, 'u');
    expect(bal(s)).toBe(100_000);
    expect(bal(s, 'capital')).toBe(-42_000);
  });
  it('a legacy group becomes a real bill when edited', () => {
    let s = base();
    s = savePurchase(s, { date: D, productId: 'A', vendorId: 'v1', qty: 1, amount: 100, evidenceId: 'e1', evidenceName: 'e1.jpg' }, 'u');
    s = savePurchase(s, { date: D, productId: 'B', vendorId: 'v1', qty: 1, amount: 200, evidenceId: 'e1', evidenceName: 'e1.jpg' }, 'u');
    const b = roundBills(s.rounds[D])[0]!;
    s = saveBill(s, { date: D, vendorId: 'v1', fundId: null, billNo: '77', replaces: b.lines.map((l) => l.id),
      lines: b.lines.map((l) => ({ id: l.id, productId: l.productId, qty: l.qty, amount: l.amount })) }, 'u');
    expect(roundBills(s.rounds[D])).toHaveLength(1);
    expect(roundBills(s.rounds[D])[0]).toMatchObject({ no: '77', evidenceName: 'e1.jpg', total: 300 });
  });
  it('rejects a line id that is not on the bill', () => {
    const s = two(base());
    expect(() => saveBill(s, { date: D, vendorId: 'v1', fundId: null, replaces: [lines(s)[0]!.id],
      lines: [{ id: lines(s)[1]!.id, productId: 'B', qty: 1, amount: 1 }] }, 'u')).toThrow('ไม่พบรายการซื้อ');
  });
});

describe('TC-058 | deleteBill', () => {
  it('removes every line and refunds the fund once', () => {
    const s0 = two(base());
    const s = deleteBill(s0, { date: D, purchaseIds: lines(s0).map((l) => l.id) }, 'u');
    expect(lines(s)).toEqual([]);
    expect(bal(s)).toBe(100_000);
    expect(s.fundHistory.at(-1)).toMatchObject({ reason: 'คืนเงิน (ลบบิล) Makro', to: 100_000 });
  });
});

describe('TC-064 | a payment request for a whole bill', () => {
  const requested = () => {
    const s0 = two(base(), null);
    const draft = requestDraftFromBill(s0, D, lines(s0).map((l) => l.id))!;
    expect(draft).toMatchObject({ title: 'ค่าวัตถุดิบ · Makro บิล 0831 · 2 รายการ', payee: 'Makro', amount: 42_000 });
    return createRequest(s0, { title: draft.title, payee: draft.payee, amount: draft.amount, due: D, purchaseRef: draft.ref }, 'u');
  };
  it('links every line of the bill', () => {
    const s = requested();
    const q = s.requests[0]!;
    expect(lines(s).every((l) => l.requestId === q.id)).toBe(true);
    expect(roundBills(s.rounds[D])[0]!.requestIds).toEqual([q.id]);
  });
  it('editing the bill updates the open request total, and new lines join the request', () => {
    const s0 = requested();
    const s = saveBill(s0, { date: D, vendorId: 'v1', fundId: null, replaces: lines(s0).map((l) => l.id),
      lines: [...lines(s0).map((l) => ({ id: l.id, productId: l.productId, qty: l.qty, amount: l.amount })), { productId: 'C', qty: 1, amount: 8_000 }] }, 'u');
    expect(s.requests[0]!.amount).toBe(50_000);
    expect(s.requests[0]!.purchaseRef!.purchaseIds).toEqual(lines(s).map((l) => l.id));
    expect(lines(s).every((l) => l.requestId === s.requests[0]!.id)).toBe(true);
    expect(() => saveBill(s0, { date: D, vendorId: 'v1', fundId: 'working', replaces: lines(s0).map((l) => l.id),
      lines: [{ productId: 'A', qty: 1, amount: 1 }] }, 'u')).toThrow('บิลนี้มีคำขอจ่ายแล้ว');
  });
  it('a returned request is edited against the bill total', () => {
    const r0 = requested();
    const s = returnRequest(r0, { id: r0.requests[0]!.id, reason: 'x' }, 'u');
    const q = s.requests[0]!;
    expect(() => updateRequest(s, { id: q.id, title: q.title, payee: q.payee, amount: 1, due: D }, 'u')).toThrow('ยอดต้องตรงกับบิลซื้อ');
    expect(() => updateRequest(s, { id: q.id, title: 'ok', payee: q.payee, amount: 42_000, due: D }, 'u')).not.toThrow();
  });
  it('once paid, the bill lines are frozen and cannot be deleted', () => {
    let s = requested();
    const id = s.requests[0]!.id;
    s = approveRequest(s, { id }, 'u');
    s = payRequest(s, { id, date: D, fundId: 'working', evidenceId: 'p', evidenceName: 'slip.jpg' }, 'u');
    const ids = lines(s).map((l) => l.id);
    expect(() => saveBill(s, { date: D, vendorId: 'v1', fundId: null, replaces: ids,
      lines: [{ id: ids[0], productId: 'A', qty: 9, amount: 1 }] }, 'u')).toThrow('จ่ายแล้ว');
    expect(() => deleteBill(s, { date: D, purchaseIds: ids }, 'u')).toThrow('ลบไม่ได้: คำขอจ่ายของบิลนี้จ่ายแล้ว');
    // the number can still be fixed
    expect(() => saveBill(s, { date: D, vendorId: 'v1', fundId: null, billNo: '99', replaces: ids,
      lines: lines(s).map((l) => ({ id: l.id, productId: l.productId, qty: l.qty, amount: l.amount })) }, 'u')).not.toThrow();
  });
  it('an open request blocks deleting the bill', () => {
    const s = requested();
    expect(() => deleteBill(s, { date: D, purchaseIds: lines(s).map((l) => l.id) }, 'u')).toThrow('ที่ยังไม่ปิด');
  });
});

describe('TC-059 | reconcile', () => {
  it('status from plan and bought', () => {
    expect(reconcileStatus(10, 0)).toBe('notBought');
    expect(reconcileStatus(10, 4)).toBe('short');
    expect(reconcileStatus(10, 10)).toBe('matched');
    expect(reconcileStatus(10, 12)).toBe('over');
    expect(reconcileStatus(0, 3)).toBe('extra');
  });
  it('compares every bill against the plan in POS units', () => {
    let s = base();
    s = { ...s, rounds: { ...s.rounds, [D]: { ...s.rounds[D]!, posImport: { fileName: 'f', location: '', importedAt: D, by: 'u',
      rows: [{ productId: 'A', left: 1 }, { productId: 'B', left: 2 }, { productId: 'C', left: 0 }] } } } };
    s = setPlanQty(s, { date: D, productId: 'A', qty: 3 }, 'u');
    s = setPlanQty(s, { date: D, productId: 'B', qty: 0 }, 'u');
    s = setPlanQty(s, { date: D, productId: 'C', qty: 20 }, 'u');
    s = saveBill(s, { date: D, vendorId: 'v1', fundId: null, lines: [{ productId: 'A', qty: 2, amount: 1 }, { productId: 'C', qty: 2, amount: 1 }] }, 'u');
    s = saveBill(s, { date: D, vendorId: 'v2', fundId: null, lines: [{ productId: 'A', qty: 1, amount: 1 }, { productId: 'B', qty: 1, amount: 1 }] }, 'u');
    expect(reconcileRows(s, D).map((r) => [r.productId, r.plan, r.bought, r.opening, r.status])).toEqual([
      ['A', 3, 3, 4, 'matched'], ['B', 0, 1, 3, 'extra'], ['C', 20, 20, 20, 'matched'],
    ]);
  });
  it('tells how each product was entered: typed in, scanned, or both; an edit keeps the bill\'s way', () => {
    let s = base();
    s = { ...s, rounds: { ...s.rounds, [D]: { ...s.rounds[D]!, posImport: { fileName: 'f', location: '', importedAt: D, by: 'u',
      rows: [{ productId: 'A', left: 0 }, { productId: 'B', left: 0 }, { productId: 'C', left: 0 }] } } } };
    for (const id of ['A', 'B', 'C']) s = setPlanQty(s, { date: D, productId: id, qty: 5 }, 'u');
    s = saveBill(s, { date: D, vendorId: 'v1', fundId: null, lines: [{ productId: 'A', qty: 1, amount: 1 }] }, 'u');
    s = saveBill(s, { date: D, vendorId: 'v2', fundId: null, source: 'scan',
      lines: [{ productId: 'A', qty: 1, amount: 1 }, { productId: 'B', qty: 1, amount: 1 }] }, 'u');
    const scanned = lines(s).filter((l) => l.vendorId === 'v2');
    // editing the scanned bill by hand keeps it a scanned bill, new lines included
    s = saveBill(s, { date: D, vendorId: 'v2', fundId: null, replaces: scanned.map((l) => l.id),
      lines: [...scanned.map((l) => ({ id: l.id, productId: l.productId, qty: l.qty, amount: l.amount })), { productId: 'B', qty: 1, amount: 1 }] }, 'u');
    expect(lines(s).map((l) => l.source)).toEqual(['manual', 'scan', 'scan', 'scan']);
    expect(reconcileRows(s, D).map((r) => [r.productId, r.sources])).toEqual([
      ['A', ['manual', 'scan']], ['B', ['scan']], ['C', []],
    ]);
    expect(() => validate(s)).not.toThrow();
    // editing one scanned line on its own keeps it scanned too
    const one = lines(s).find((l) => l.source === 'scan')!;
    s = savePurchase(s, { date: D, id: one.id, productId: one.productId, vendorId: one.vendorId, qty: 3, amount: 1 }, 'u');
    expect(lines(s).find((l) => l.id === one.id)).toMatchObject({ qty: 3, source: 'scan' });
  });
});

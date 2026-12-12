import { describe, it, expect } from 'vitest';
import { emptyShop } from '../../src/domain/empty.js';
import type { Product, ShopState } from '../../src/domain/types.js';
import { buildOpeningCsv, applyPosImport } from '../../src/domain/pos.js';
import {
  ROUND_STATUS_LABEL, roundStatus, previousDay, recommended, planQty, stockLevel, boughtPosQty, computedOpening, openingRows,
  createRound, setPlanQty, savePlan, toggleCheck, savePurchase, deletePurchase, setOverride, saveOpening, recordExport,
  setPlanVendor, plannedVendor, lastBills,
} from '../../src/domain/rounds.js';
import { validate } from '../../src/domain/validate.js';
import type { Purchase } from '../../src/domain/types.js';

const D = '2026-12-02';
const prod = (id: string, goal: number, ratio: number): Product => ({ id, sku: id, handle: id, name: id, category: '', cost: 0,
  tracked: true, posRow: {}, goal, posUnit: 'u', buyUnit: 'b', ratio, defaultVendorId: null, active: true });
const base = (): ShopState =>
  createRound({ ...emptyShop(), location: 'L', vendors: [{ id: 'v1', name: 'V' }],
    products: [prod('A', 22, 1), prod('B', 10, 12), prod('C', 8, 1)] }, { date: D }, 'u');
const withPos = (): ShopState => {
  const s = base();
  s.rounds[D].posImport = { fileName: 'f', location: 'L', importedAt: 't', by: 'u',
    rows: [{ productId: 'A', left: 12 }, { productId: 'B', left: -2 }, { productId: 'C', left: 8 }] };
  return s;
};
const buy = (s: ShopState, productId: string, qty: number) =>
  savePurchase(s, { date: D, productId, vendorId: 'v1', qty, amount: 1000 }, 'u');

describe('rounds', () => {
  it('previousDay and labels', () => {
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
    expect(previousDay('2026-12-02')).toBe('2026-12-01');
    expect(ROUND_STATUS_LABEL.awaitingPos).toBe('รอรับยอดจาก POS');
    expect(ROUND_STATUS_LABEL.exported).toBe('ส่งออกแล้ว');
  });
  it('recommended', () => {
    const s = base();
    const [a, b, c] = s.products;
    expect([recommended(a, 12), recommended(b, -2), recommended(c, 8)]).toEqual([10, 10, 0]);
    expect(planQty(s.rounds[D], a, 12)).toBe(10);
  });
  it('stockLevel: relative to goal when set, fixed thresholds otherwise', () => {
    // with a goal of 10: <5 low, 5..9 ok, >=10 high
    expect([-1, 0, 4, 5, 9, 10, 30].map((l) => stockLevel(10, l))).toEqual(['out', 'out', 'low', 'ok', 'ok', 'high', 'high']);
    // no goal: 1..5 low, 6..19 ok, >=20 high
    expect([-1, 0, 1, 5, 6, 19, 20].map((l) => stockLevel(0, l))).toEqual(['out', 'out', 'low', 'low', 'ok', 'ok', 'high']);
  });
  it('createRound initialises and rejects duplicates', () => {
    const s = base();
    expect(s.rounds[D]).toMatchObject({ date: D, posImport: null, plan: {}, planSaved: null, checks: {}, purchases: [],
      overrides: {}, opening: null, openingStale: false, exports: [] });
    expect(() => createRound(s, { date: D }, 'u')).toThrow('มีรอบของวันที่นี้แล้ว เปิดรอบเดิมจากรายการรอบเติมสต็อกได้เลย');
  });
  it('walks statuses', () => {
    let s = base();
    expect(roundStatus(s.rounds[D])).toBe('awaitingPos');
    expect(() => savePlan(s, { date: D }, 'u')).toThrow();
    s = withPos();
    expect(roundStatus(s.rounds[D])).toBe('reviewPlan');
    s = setPlanQty(s, { date: D, productId: 'A', qty: 5 }, 'u');
    expect(planQty(s.rounds[D], s.products[0], 12)).toBe(5);
    expect(() => setPlanQty(s, { date: D, productId: 'A', qty: -1 }, 'u')).toThrow();
    s = toggleCheck(s, { date: D, productId: 'A', checked: true }, 'u');
    expect(s.rounds[D].checks.A).toBe(true);
    s = toggleCheck(s, { date: D, productId: 'A', checked: false }, 'u');
    expect('A' in s.rounds[D].checks).toBe(false);
    s = savePlan(s, { date: D }, 'u');
    expect(roundStatus(s.rounds[D])).toBe('recordPurchases');
    s = buy(s, 'B', 1);
    expect(roundStatus(s.rounds[D])).toBe('reviewOpening');
    s = saveOpening(s, { date: D }, 'u');
    expect(roundStatus(s.rounds[D])).toBe('readyToExport');
    s = recordExport(s, { date: D }, 'u');
    expect(roundStatus(s.rounds[D])).toBe('exported');
  });
  it('recordExport requires readiness; missing round fails', () => {
    expect(() => recordExport(withPos(), { date: D }, 'u')).toThrow();
    expect(() => savePlan(base(), { date: '2020-01-01' }, 'u')).toThrow('ไม่พบรอบเติมสต็อกวันที่ 2020-01-01');
  });
  it('purchases convert ratio into pos qty', () => {
    let s = withPos();
    s = buy(s, 'B', 1);
    s = buy(s, 'B', 0.5);
    const b = s.products[1];
    expect(boughtPosQty(s.rounds[D], b)).toBe(18);
    expect(computedOpening(s.rounds[D], b)).toBe(18);
    expect(() => buy(s, 'B', 0)).toThrow();
    expect(() => savePurchase(s, { date: D, productId: 'B', vendorId: 'zz', qty: 1, amount: 0 }, 'u')).toThrow();
    expect(() => savePurchase(s, { date: D, productId: 'zz', vendorId: 'v1', qty: 1, amount: 0 }, 'u')).toThrow();
    const id = s.rounds[D].purchases[0].id;
    s = savePurchase(s, { date: D, id, productId: 'B', vendorId: 'v1', qty: 2, amount: 5 }, 'u');
    expect(s.rounds[D].purchases).toHaveLength(2);
    expect(boughtPosQty(s.rounds[D], b)).toBe(24 + 6);
    s = deletePurchase(s, { date: D, purchaseId: id }, 'u');
    expect(s.rounds[D].purchases).toHaveLength(1);
  });
  it('deletePurchase blocked when request paid', () => {
    const s = buy(withPos(), 'A', 1);
    const pu = s.rounds[D].purchases[0];
    pu.requestId = 'r1';
    s.requests.push({ id: 'r1', code: 'R1', title: '', payee: '', amount: 1, due: D, status: 'paid', purchaseRef: null,
      returnReason: null, paid: null, events: [] });
    expect(() => deletePurchase(s, { date: D, purchaseId: pu.id }, 'u')).toThrow();
  });
  it('override', () => {
    let s = buy(withPos(), 'B', 1);
    expect(() => setOverride(s, { date: D, productId: 'B', qty: 20, reason: '  ' }, 'u')).toThrow();
    s = setOverride(s, { date: D, productId: 'B', qty: 20, reason: 'นับใหม่' }, 'u');
    const row = openingRows(s, D).find((r) => r.productId === 'B')!;
    expect(row.qty).toBe(20);
    expect(row.computed).toBe(12);
    s = setOverride(s, { date: D, productId: 'B', qty: null, reason: '' }, 'u');
    expect(openingRows(s, D).find((r) => r.productId === 'B')!.qty).toBe(12);
  });
  it('saveOpening needs purchases; later purchase makes stale', () => {
    expect(() => saveOpening(withPos(), { date: D }, 'u')).toThrow('บันทึกและยืนยันบิลซื้ออย่างน้อยหนึ่งรายการก่อน');
    let s = saveOpening(buy(savePlan(withPos(), { date: D }, 'u'), 'B', 1), { date: D }, 'u');
    s = buy(s, 'A', 1);
    expect(roundStatus(s.rounds[D])).toBe('reviewOpening');
    expect(() => buildOpeningCsv(s, D)).toThrow();
  });
  it('re-import after opening keeps work, marks stale, changes left', () => {
    let s = savePlan(withPos(), { date: D }, 'u');
    s = toggleCheck(s, { date: D, productId: 'A', checked: true }, 'u');
    s = buy(s, 'B', 1);
    s = saveOpening(s, { date: D }, 'u');
    expect(s.rounds[D].openingStale).toBe(false);
    const before = s.rounds[D];
    const parsed = { location: 'L', header: [], rows: s.products.map((p) => ({ sku: p.sku, handle: p.handle, name: p.name,
      category: p.category, cost: 0, tracked: true, inStock: 99, raw: {} })) };
    const s2 = applyPosImport(s, D, parsed, 'again.csv', 'u');
    const after = s2.rounds[D];
    expect(after.posImport!.rows.map((r) => r.left)).toEqual([99, 99, 99]);
    expect(after.posImport!.rows.map((r) => r.left)).not.toEqual(before.posImport!.rows.map((r) => r.left));
    expect(after.plan).toEqual(before.plan);
    expect(after.planSaved).toEqual(before.planSaved);
    expect(after.checks).toEqual(before.checks);
    expect(after.purchases).toEqual(before.purchases);
    expect(after.openingStale).toBe(true);
    expect(roundStatus(after)).toBe('reviewOpening');
  });
  it('setOverride rejects unknown product', () => {
    expect(() => setOverride(withPos(), { date: D, productId: 'zz', qty: 1, reason: 'x' }, 'u')).toThrow('ไม่พบสินค้า');
  });
  it('rejects unknown product checks and impossible dates', () => {
    expect(() => toggleCheck(base(), { date: D, productId: 'ZZ', checked: true }, 'u')).toThrow('ไม่พบสินค้า');
    for (const d of ['2026-13-45', '2026-02-30', '2026-1-2'])
      expect(() => createRound(base(), { date: d }, 'u')).toThrow('วันที่ไม่ถูกต้อง');
    expect(createRound(base(), { date: '2028-02-29' }, 'u').rounds['2028-02-29']).toBeDefined();
  });
});

describe('planned vendor', () => {
  const D1 = '2026-12-01';
  const D5 = '2026-12-05';
  const pv = (): ShopState => {
    let s: ShopState = {
      ...emptyShop(), location: 'L',
      vendors: [{ id: 'v1', name: 'V1' }, { id: 'v2', name: 'V2' }, { id: 'v3', name: 'V3' }],
      products: [{ ...prod('A', 10, 1), defaultVendorId: 'v3' }, prod('B', 10, 1)],
    };
    s = createRound(s, { date: D1 }, 'u');
    return createRound(s, { date: D5 }, 'u');
  };
  const bill = (s: ShopState, date: string, productId: string, vendorId: string, at: string): ShopState => {
    const pu: Purchase = { id: `pu-${date}-${at}`, productId, vendorId, qty: 1, amount: 100, evidenceId: null, evidenceName: null,
      requestId: null, at, by: 'u' };
    return { ...s, rounds: { ...s.rounds, [date]: { ...s.rounds[date], purchases: [...s.rounds[date].purchases, pu] } } };
  };

  it('plannedVendor falls back plan → bill → default → null', () => {
    let s = pv();
    expect(plannedVendor(s, s.rounds[D5], 'A')).toEqual({ vendorId: 'v3', source: 'default' });
    expect(plannedVendor(s, s.rounds[D5], 'B')).toBeNull();
    s = bill(s, D1, 'A', 'v2', '2026-12-01T09:00:00.000Z');
    expect(plannedVendor(s, s.rounds[D5], 'A')).toEqual({ vendorId: 'v2', source: 'bill' });
    s = setPlanVendor(s, { date: D5, productIds: ['A'], vendorId: 'v1' }, 'u');
    expect(plannedVendor(s, s.rounds[D5], 'A')).toEqual({ vendorId: 'v1', source: 'plan' });
  });
  it('last bill = latest round date, then latest at', () => {
    let s = bill(pv(), D5, 'A', 'v1', '2026-12-05T01:00:00.000Z');
    s = bill(s, D1, 'A', 'v2', '2026-12-09T01:00:00.000Z');
    expect(plannedVendor(s, s.rounds[D5], 'B')).toBeNull();
    expect(plannedVendor(s, s.rounds[D5], 'A')).toEqual({ vendorId: 'v1', source: 'bill' });
    let t = bill(pv(), D1, 'B', 'v1', '2026-12-01T09:00:00.000Z');
    t = bill(t, D1, 'B', 'v2', '2026-12-01T10:00:00.000Z');
    expect(plannedVendor(t, t.rounds[D5], 'B')).toEqual({ vendorId: 'v2', source: 'bill' });
  });
  it('lastBills indexes the latest vendor per product once', () => {
    let s = bill(pv(), D5, 'A', 'v1', '2026-12-05T01:00:00.000Z');
    s = bill(s, D1, 'A', 'v2', '2026-12-09T01:00:00.000Z');
    s = bill(s, D1, 'B', 'v1', '2026-12-01T09:00:00.000Z');
    s = bill(s, D1, 'B', 'v2', '2026-12-01T10:00:00.000Z');
    expect(lastBills(s)).toEqual(new Map([['A', 'v1'], ['B', 'v2']]));
  });
  it('plannedVendor uses a given bill index instead of rescanning', () => {
    const s = pv();
    expect(plannedVendor(s, s.rounds[D5], 'B', new Map([['B', 'v2']]))).toEqual({ vendorId: 'v2', source: 'bill' });
    expect(plannedVendor(s, s.rounds[D5], 'A', new Map())).toEqual({ vendorId: 'v3', source: 'default' });
  });
  it('setPlanVendor sets many and clears with null', () => {
    let s = setPlanVendor(pv(), { date: D5, productIds: ['A', 'B'], vendorId: 'v1' }, 'u');
    expect(s.rounds[D5].planVendor).toEqual({ A: 'v1', B: 'v1' });
    s = setPlanVendor(s, { date: D5, productIds: ['A'], vendorId: null }, 'u');
    expect('A' in s.rounds[D5].planVendor!).toBe(false);
    expect(s.rounds[D5].planVendor).toEqual({ B: 'v1' });
    expect(s.rounds[D1].planVendor).toEqual({});
  });
  it('setPlanVendor rejects bad input', () => {
    expect(() => setPlanVendor(pv(), { date: D5, productIds: ['A'], vendorId: 'zz' }, 'u')).toThrow('ไม่พบผู้ขาย');
    expect(() => setPlanVendor(pv(), { date: D5, productIds: ['ZZ'], vendorId: 'v1' }, 'u')).toThrow('ไม่พบสินค้า');
    expect(() => setPlanVendor(pv(), { date: D5, productIds: [], vendorId: 'v1' }, 'u')).toThrow();
    expect(() => setPlanVendor(pv(), { date: '2026-01-01', productIds: ['A'], vendorId: 'v1' }, 'u')).toThrow();
  });
  it('round without planVendor validates and resolves', () => {
    const s = bill(pv(), D1, 'B', 'v2', '2026-12-01T09:00:00.000Z');
    delete s.rounds[D5].planVendor;
    expect(() => validate(s)).not.toThrow();
    expect(plannedVendor(s, s.rounds[D5], 'B')).toEqual({ vendorId: 'v2', source: 'bill' });
    expect(setPlanVendor(s, { date: D5, productIds: ['B'], vendorId: 'v1' }, 'u').rounds[D5].planVendor).toEqual({ B: 'v1' });
  });
  it('validate rejects dangling planVendor', () => {
    const a = pv();
    a.rounds[D5].planVendor = { A: 'zz' };
    expect(() => validate(a)).toThrow();
    const b = pv();
    b.rounds[D5].planVendor = { ZZ: 'v1' };
    expect(() => validate(b)).toThrow();
  });
});

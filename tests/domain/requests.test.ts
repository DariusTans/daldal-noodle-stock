import { describe, it, expect } from 'vitest';
import { emptyShop } from '../../src/domain/empty.js';
import type { Product, ShopState } from '../../src/domain/types.js';
import { createRound, savePurchase, deletePurchase } from '../../src/domain/rounds.js';
import {
  REQUEST_STATUS_LABEL, createRequest, updateRequest, submitRequest, approveRequest, returnRequest, payRequest, requestsDue,
} from '../../src/domain/requests.js';
import { adjustFund } from '../../src/domain/funds.js';

const D = '2026-12-02';
const prod: Product = { id: 'A', sku: 'A', handle: 'A', name: 'A', category: '', cost: 0, tracked: true, posRow: {}, goal: 1,
  posUnit: 'u', buyUnit: 'b', ratio: 1, defaultVendorId: null, active: true };
const base = (): ShopState => {
  const s = emptyShop();
  s.funds[0].balance = 245000;
  return { ...s, vendors: [{ id: 'v1', name: 'V' }], products: [prod] };
};
const mk = (s: ShopState, amount = 20000) => createRequest(s, { title: ' T ', payee: 'P', amount, due: D }, 'u');
const pay = (s: ShopState, id: string) =>
  payRequest(s, { id, date: D, fundId: 'working', evidenceId: 'e1', evidenceName: 'a.jpg' }, 'u');

describe('requests', () => {
  it('labels', () => {
    expect(REQUEST_STATUS_LABEL).toEqual({ review: 'รออนุมัติ', due: 'รอจ่าย', paid: 'จ่ายแล้ว', returned: 'ส่งกลับแก้ไข' });
  });
  it('full path and fund change', () => {
    let s = mk(base());
    const id = s.requests[0].id;
    expect(s.requests[0]).toMatchObject({ code: 'GT-001', status: 'review', title: 'T' });
    expect(s.requests[0].events[0]).toMatchObject({ action: 'ส่งคำขอให้พิจารณา', by: 'u' });
    s = approveRequest(s, { id }, 'u');
    expect(requestsDue(s, D)).toHaveLength(1);
    expect(requestsDue(s, '2026-12-01')).toHaveLength(0);
    s = pay(s, id);
    expect(s.requests[0].status).toBe('paid');
    expect(s.funds[0].balance).toBe(225000);
    expect(s.fundHistory).toHaveLength(1);
    expect(s.fundHistory[0]).toMatchObject({ from: 245000, to: 225000, requestId: id, reason: 'จ่าย GT-001' });
    expect(s.requests[0].events.at(-1)?.action).toBe('บันทึกการจ่าย 200.00 บาท');
    expect(() => pay(s, id)).toThrow(/สถานะ/);
    expect(s.funds[0].balance).toBe(225000);
  });
  it('overdraft allowed', () => {
    let s = mk(base(), 300000);
    s = approveRequest(s, { id: s.requests[0].id }, 'u');
    s = pay(s, s.requests[0].id);
    expect(s.funds[0].balance).toBe(-55000);
  });
  it('validation', () => {
    let s = mk(base());
    const id = s.requests[0].id;
    expect(() => updateRequest(s, { id, title: 'x', payee: 'p', amount: 1, due: D }, 'u')).toThrow(/สถานะ/);
    expect(() => payRequest(s, { id, date: D, fundId: 'working', evidenceId: 'e', evidenceName: 'n' }, 'u')).toThrow(/สถานะ/);
    s = approveRequest(s, { id }, 'u');
    expect(() => payRequest(s, { id, date: D, fundId: 'working', evidenceId: '', evidenceName: 'n' }, 'u')).toThrow();
    expect(() => payRequest(s, { id, date: '', fundId: 'working', evidenceId: 'e', evidenceName: 'n' }, 'u')).toThrow();
    expect(() => returnRequest(s, { id, reason: '  ' }, 'u')).toThrow();
    expect(() => mk(base(), 0)).toThrow();
    expect(() => mk(base(), 1.5)).toThrow();
    expect(() => createRequest(base(), { title: '', payee: 'P', amount: 1, due: D }, 'u')).toThrow();
    expect(() => createRequest(base(), { title: 't', payee: 'P', amount: 1, due: '12/02' }, 'u')).toThrow();
  });
  it('return, update, resubmit', () => {
    let s = mk(base());
    const id = s.requests[0].id;
    s = returnRequest(s, { id, reason: 'ผิด' }, 'u');
    expect(s.requests[0]).toMatchObject({ status: 'returned', returnReason: 'ผิด' });
    s = updateRequest(s, { id, title: 'N', payee: 'P2', amount: 5000, due: D }, 'u');
    s = submitRequest(s, { id }, 'u');
    expect(s.requests[0]).toMatchObject({ status: 'review', title: 'N', amount: 5000 });
    expect(s.requests[0].events.at(-1)?.action).toBe('ส่งพิจารณาใหม่');
  });
  it('codes and purchase link', () => {
    let s = mk(mk(mk(base())));
    expect(s.requests.map((r) => r.code)).toEqual(['GT-001', 'GT-002', 'GT-003']);
    s = createRound(base(), { date: D }, 'u');
    s = savePurchase(s, { date: D, productId: 'A', vendorId: 'v1', qty: 1, amount: 1000 }, 'u');
    const purchaseId = s.rounds[D].purchases[0].id;
    const input = { title: 't', payee: 'p', amount: 1000, due: D, purchaseRef: { round: D, purchaseId } };
    s = createRequest(s, input, 'u');
    expect(s.rounds[D].purchases[0].requestId).toBe(s.requests[0].id);
    expect(() => createRequest(s, input, 'u')).toThrow();
    expect(() => createRequest(s, { ...input, purchaseRef: { round: D, purchaseId: 'zz' } }, 'u')).toThrow();
  });
  it('adjustFund', () => {
    const s = adjustFund(base(), { fundId: 'profit', balance: 5000, from: 0, reason: 'นับเงิน' }, 'u');
    expect(s.funds[2].balance).toBe(5000);
    expect(s.fundHistory[0]).toMatchObject({ fundId: 'profit', from: 0, to: 5000, reason: 'นับเงิน', requestId: null });
    expect(() => adjustFund(base(), { fundId: 'profit', balance: 5000, from: 0, reason: ' ' }, 'u')).toThrow();
  });
  it('adjustFund refuses a stale balance', () => {
    expect(() => adjustFund(base(), { fundId: 'working', balance: 1, from: 100, reason: 'x' }, 'u')).toThrow('ยอดกองเงินเปลี่ยนไปแล้ว กรุณาเปิดใหม่');
  });
  describe('bill and request stay in sync', () => {
    const linked = () => {
      let s = createRound(base(), { date: D }, 'u');
      s = savePurchase(s, { date: D, productId: 'A', vendorId: 'v1', qty: 2, amount: 20000 }, 'u');
      const purchaseId = s.rounds[D].purchases[0].id;
      s = createRequest(s, { title: 'T', payee: 'P', amount: 20000, due: D, purchaseRef: { round: D, purchaseId } }, 'u');
      return { s, purchaseId, id: s.requests[0].id };
    };
    const edit = (s: ShopState, purchaseId: string, patch: object) =>
      savePurchase(s, { date: D, id: purchaseId, productId: 'A', vendorId: 'v1', qty: 2, amount: 20000, ...patch }, 'u');
    it('review/due: amount follows the bill with an event, status kept', () => {
      const { s, purchaseId, id } = linked();
      let n = edit(s, purchaseId, { amount: 25000 });
      expect(n.requests[0]).toMatchObject({ amount: 25000, status: 'review' });
      expect(n.requests[0].events.at(-1)?.action).toBe('แก้ยอดตามบิล 200.00 → 250.00 บาท');
      n = approveRequest(n, { id }, 'u');
      n = edit(n, purchaseId, { amount: 30000 });
      expect(n.requests[0]).toMatchObject({ amount: 30000, status: 'due' });
    });
    it('returned: amount follows the bill; request edit must match the bill', () => {
      let { s, purchaseId, id } = linked();
      s = returnRequest(s, { id, reason: 'x' }, 'u');
      s = edit(s, purchaseId, { amount: 25000 });
      expect(s.requests[0].amount).toBe(25000);
      expect(() => updateRequest(s, { id, title: 'T', payee: 'P', amount: 1, due: D }, 'u')).toThrow();
    });
    it('paid: amount/product/qty are locked, other fields are not', () => {
      let { s, purchaseId, id } = linked();
      s = pay(approveRequest(s, { id }, 'u'), id);
      expect(() => edit(s, purchaseId, { amount: 25000 })).toThrow(/จ่ายแล้ว/);
      expect(() => edit(s, purchaseId, { qty: 3 })).toThrow(/จ่ายแล้ว/);
      expect(edit(s, purchaseId, {}).requests[0].amount).toBe(20000);
    });
    it('delete: review/due refused, returned unlinks', () => {
      let { s, purchaseId, id } = linked();
      const msg = 'ลบบิลไม่ได้ มีคำขอจ่าย GT-001 ที่ยังไม่ปิด ส่งกลับแก้ไขก่อน';
      expect(() => deletePurchase(s, { date: D, purchaseId }, 'u')).toThrow(msg);
      s = approveRequest(s, { id }, 'u');
      expect(() => deletePurchase(s, { date: D, purchaseId }, 'u')).toThrow(msg);
      s = returnRequest(s, { id, reason: 'x' }, 'u');
      s = deletePurchase(s, { date: D, purchaseId }, 'u');
      expect(s.rounds[D].purchases).toHaveLength(0);
      expect(s.requests[0].purchaseRef).toBeNull();
    });
  });
});

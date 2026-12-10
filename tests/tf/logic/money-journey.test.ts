import { describe, it, expect } from 'vitest';
import { demoShop } from '../../../src/domain/demo.js';
import {
  REQUEST_FILTERS, NEXT_ACTOR, filterRequests, isOverdue, needsAttention, parseRequestFilter, requestDraftFromPurchase,
} from '../../../src/domain/requests.js';
import type { PayRequest } from '../../../src/domain/types.js';

const s = demoShop();
const req = (p: Partial<PayRequest>): PayRequest => ({
  id: p.code ?? 'x', code: 'GT-x', title: 't', payee: 'p', amount: 100, due: '2026-12-07', status: 'review',
  purchaseRef: null, returnReason: null, paid: null, events: [], ...p,
});

describe('ตัวกรองสถานะเงินร้าน (D-6)', () => {
  it('dropdown มีครบตาม prototype: ทุกสถานะ / รออนุมัติ / รอจ่าย / ถึงกำหนดจ่าย / จ่ายแล้ว / ส่งกลับแก้ไข', () => {
    expect(REQUEST_FILTERS.map((f) => f.label)).toEqual(['ทุกสถานะ', 'รออนุมัติ', 'รอจ่าย', 'ถึงกำหนดจ่าย', 'จ่ายแล้ว', 'ส่งกลับแก้ไข']);
  });
  it('อ่านค่าจาก URL: status=overdue และลิงก์เก่า status=due&overdue=1 เป็นถึงกำหนดจ่าย; ค่าแปลกเป็นทุกสถานะ', () => {
    expect(parseRequestFilter('overdue', null)).toBe('overdue');
    expect(parseRequestFilter('due', '1')).toBe('overdue');
    expect(parseRequestFilter('due', null)).toBe('due');
    expect(parseRequestFilter('nope', null)).toBe(null);
    expect(parseRequestFilter(null, null)).toBe(null);
  });
  it('ถึงกำหนด = รอจ่ายและกำหนดจ่าย ≤ วันนี้', () => {
    expect(isOverdue(req({ status: 'due', due: '2026-12-07' }), '2026-12-07')).toBe(true);
    expect(isOverdue(req({ status: 'due', due: '2026-12-08' }), '2026-12-07')).toBe(false);
    expect(isOverdue(req({ status: 'review', due: '2026-12-01' }), '2026-12-07')).toBe(false);
  });
  it('กรองแล้วเรียงตามกำหนดจ่าย', () => {
    const list = [
      req({ code: 'GT-1', status: 'due', due: '2026-12-09' }),
      req({ code: 'GT-2', status: 'due', due: '2026-12-01' }),
      req({ code: 'GT-3', status: 'paid', due: '2026-11-01' }),
    ];
    expect(filterRequests(list, null, '2026-12-07').map((q) => q.code)).toEqual(['GT-3', 'GT-2', 'GT-1']);
    expect(filterRequests(list, 'due', '2026-12-07').map((q) => q.code)).toEqual(['GT-2', 'GT-1']);
    expect(filterRequests(list, 'overdue', '2026-12-07').map((q) => q.code)).toEqual(['GT-2']);
  });
  it('แถว highlight = รออนุมัติ หรือถึงกำหนดจ่าย', () => {
    expect(needsAttention(req({ status: 'review' }), '2026-12-07')).toBe(true);
    expect(needsAttention(req({ status: 'due', due: '2026-12-01' }), '2026-12-07')).toBe(true);
    expect(needsAttention(req({ status: 'due', due: '2026-12-20' }), '2026-12-07')).toBe(false);
    expect(needsAttention(req({ status: 'paid' }), '2026-12-07')).toBe(false);
  });
});

describe('ผู้ทำต่อ (C-52)', () => {
  it('ตามสถานะ', () => {
    expect(NEXT_ACTOR).toEqual({ review: 'ผู้อนุมัติ', due: 'ผู้จ่ายเงิน', returned: 'ผู้ขอจ่าย', paid: 'เสร็จสิ้น' });
  });
});

describe('ร่างคำขอจากบิลซื้อ (A-35)', () => {
  it('ใช้ชื่อสินค้า ร้าน ยอด และชื่อไฟล์บิล', () => {
    const round = Object.values(s.rounds).find((r) => r.purchases.length > 0)!;
    const pu = round.purchases[0]!;
    const d = requestDraftFromPurchase(s, round.date, pu.id)!;
    const prod = s.products.find((p) => p.id === pu.productId)!;
    expect(d.title).toBe(`ค่าวัตถุดิบ · ${prod.name}`);
    expect(d.payee).toBe(s.vendors.find((v) => v.id === pu.vendorId)?.name ?? '');
    expect(d.amount).toBe(pu.amount);
    expect(d.ref).toEqual({ round: round.date, purchaseId: pu.id });
    expect(d.evidenceName).toBe(pu.evidenceName);
  });
  it('ไม่พบบิล → null', () => {
    expect(requestDraftFromPurchase(s, '1999-01-01', 'x')).toBeNull();
  });
});

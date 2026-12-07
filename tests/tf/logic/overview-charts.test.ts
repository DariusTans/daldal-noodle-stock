import { describe, it, expect } from 'vitest';
import { demoShop } from '../../../src/domain/demo.js';
import {
  weeklyPurchases, stockoutWindow, planVsBought, donutSegments,
} from '../../../src/domain/dashboard.js';

const s = demoShop();

describe('weeklyPurchases (prototype: กรองร้าน + ช่วงสัปดาห์)', () => {
  it('weekEnd = วันอาทิตย์ หรือวันสุดท้ายของข้อมูลถ้ายังไม่จบสัปดาห์', () => {
    const w = weeklyPurchases(s, '2026-11-26', 'vendor');
    expect(w.map((x) => x.weekEnd)).toEqual(['2026-11-08', '2026-11-15', '2026-11-22', '2026-11-26']);
  });
  it('กรองร้านแล้วเหลือเฉพาะบิลของร้านนั้น และยอดไม่เกินทุกร้าน', () => {
    const all = weeklyPurchases(s, '2026-11-26', 'product');
    const vendorId = Object.values(s.rounds).flatMap((r) => r.purchases)[0].vendorId;
    const one = weeklyPurchases(s, '2026-11-26', 'product', vendorId);
    const expected = Object.values(s.rounds)
      .filter((r) => r.date >= '2026-11-02' && r.date <= '2026-11-29')
      .flatMap((r) => r.purchases).filter((p) => p.vendorId === vendorId)
      .reduce((n, p) => n + p.amount, 0);
    expect(one.reduce((n, x) => n + x.total, 0)).toBe(expected);
    one.forEach((x, i) => expect(x.total).toBeLessThanOrEqual(all[i].total));
  });
});

describe('stockoutWindow (ย้อนหลัง 7/30 วัน, x/y วัน)', () => {
  const end = '2026-11-25';
  it('นับเฉพาะรอบในช่วง และ out ≤ total = จำนวนวันที่มียอดปิดร้าน', () => {
    for (const days of [7, 30] as const) {
      const w = stockoutWindow(s, end, days);
      expect(w.from).toBe(days === 7 ? '2026-11-19' : '2026-10-27');
      expect(w.to).toBe(end);
      expect(w.rows.length).toBeLessThanOrEqual(5);
      for (const r of w.rows) {
        expect(r.out).toBeGreaterThan(0);
        expect(r.out).toBeLessThanOrEqual(r.total);
        expect(r.daily).toHaveLength(r.total);
        expect(r.daily.filter((d) => d.left <= 0)).toHaveLength(r.out);
        for (const d of r.daily) expect(d.date >= w.from && d.date <= end).toBe(true);
        const dates = r.daily.map((d) => d.date);
        expect(dates).toEqual([...dates].sort().reverse());
      }
      const outs = w.rows.map((r) => r.out);
      expect(outs).toEqual([...outs].sort((a, b) => b - a));
    }
  });
  it('ช่วง 30 วันมีสินค้าหมดอย่างน้อยเท่าช่วง 7 วัน', () => {
    const a = stockoutWindow(s, end, 7).rows[0]?.out ?? 0;
    const b = stockoutWindow(s, end, 30).rows[0]?.out ?? 0;
    expect(b).toBeGreaterThanOrEqual(a);
    expect(b).toBeGreaterThan(0);
  });
  it('ร้านว่าง → ไม่มีแถว', () => {
    expect(stockoutWindow({ ...s, rounds: {} }, end, 7).rows).toEqual([]);
  });
});

describe('planVsBought diff', () => {
  it('diff = ซื้อจริง − แผน และ status ตามเครื่องหมาย', () => {
    const pid = Object.values(s.rounds)[0].purchases[0].productId;
    const pv = planVsBought(s, pid);
    expect(pv.length).toBeGreaterThan(0);
    for (const x of pv) {
      expect(x.diff).toBe(x.bought - x.plan);
      expect(x.status).toBe(x.diff > 0 ? 'over' : x.diff < 0 ? 'under' : 'on');
    }
  });
});

describe('donutSegments', () => {
  it('สัดส่วนรวมเท่าเส้นรอบวง ข้ามค่าศูนย์ และ offset ต่อเนื่อง', () => {
    const seg = donutSegments([
      { key: 'review', value: 2 }, { key: 'due', value: 0 }, { key: 'paid', value: 6 },
    ], 100);
    expect(seg.map((x) => x.key)).toEqual(['review', 'paid']);
    expect(seg[0]).toMatchObject({ length: 25, offset: 0 });
    expect(seg[1]).toMatchObject({ length: 75, offset: 25 });
  });
  it('ทั้งหมดเป็นศูนย์ → ไม่มีส่วน', () => {
    expect(donutSegments([{ key: 'a', value: 0 }], 100)).toEqual([]);
  });
});

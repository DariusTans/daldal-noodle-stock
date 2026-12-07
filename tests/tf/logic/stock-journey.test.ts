import { describe, it, expect } from 'vitest';
import { demoShop } from '../../../src/domain/demo.js';
import { openingRows, planProgress, purchasesTotal, planQty, roundStatus } from '../../../src/domain/rounds.js';

const s = demoShop();
const exported = Object.values(s.rounds).find((r) => roundStatus(r) === 'exported')!;

describe('openingRows แยกคอลัมน์ เหลือ / ซื้อเข้าแปลงแล้ว (prototype step 3)', () => {
  it('computed = เหลือ + ซื้อเข้าแปลงแล้ว และเหลือไม่ติดลบ', () => {
    const rows = openingRows(s, exported.date);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.left).toBeGreaterThanOrEqual(0);
      expect(r.computed).toBeCloseTo(r.left + r.bought, 6);
    }
    expect(rows.some((r) => r.bought > 0)).toBe(true);
  });
});

describe('planProgress (ซื้อแล้ว x/y)', () => {
  it('นับเฉพาะสินค้าที่แผนซื้อ > 0 และ checked ≤ total', () => {
    const p = planProgress(s, exported);
    const want = (exported.posImport?.rows ?? []).filter((row) => {
      const prod = s.products.find((x) => x.id === row.productId);
      return prod && planQty(exported, prod, row.left) > 0;
    });
    expect(p.total).toBe(want.length);
    expect(p.checked).toBe(want.filter((row) => exported.checks[row.productId]).length);
  });
  it('ติ๊กเพิ่ม 1 รายการ → checked เพิ่ม 1', () => {
    const before = planProgress(s, exported);
    const row = (exported.posImport?.rows ?? []).find((x) => {
      const prod = s.products.find((p) => p.id === x.productId)!;
      return planQty(exported, prod, x.left) > 0 && !exported.checks[x.productId];
    });
    if (!row) return;
    const r2 = { ...exported, checks: { ...exported.checks, [row.productId]: true } };
    expect(planProgress(s, r2).checked).toBe(before.checked + 1);
  });
  it('ยังไม่รับยอด POS → 0/0', () => {
    expect(planProgress(s, { ...exported, posImport: null })).toEqual({ checked: 0, total: 0 });
  });
});

describe('purchasesTotal', () => {
  it('รวมยอดเงินทุกบิลในรอบ (สตางค์)', () => {
    expect(purchasesTotal(exported)).toBe(exported.purchases.reduce((n, p) => n + p.amount, 0));
    expect(purchasesTotal({ ...exported, purchases: [] })).toBe(0);
  });
});

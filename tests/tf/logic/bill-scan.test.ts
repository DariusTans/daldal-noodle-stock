import { describe, it, expect } from 'vitest';
import { foldDiscounts, mergeScannedBills, type ScannedBill, type ScannedLine } from '../../../src/app/pages/stock/billReader.js';

const line = (key: string, amount: number, discountFor: string | null = null, label = key) => ({ key, label, amount, discountFor });

describe('TC-049 | foldDiscounts (ส่วนลดในบิล)', () => {
  it('หักส่วนลดจากรายการที่เลือก แล้วคืนยอดเฉพาะรายการปกติ', () => {
    expect(foldDiscounts([line('a', 90), line('b', 47), line('d', -30, 'b')])).toEqual({ ok: true, amounts: { a: 90, b: 17 } });
  });

  it('ส่วนลดสองบรรทัดที่หักรายการเดียวกัน หักทั้งคู่', () => {
    expect(foldDiscounts([line('a', 100), line('d1', -10, 'a'), line('d2', -15, 'a')])).toEqual({ ok: true, amounts: { a: 75 } });
  });

  it('ส่วนลดที่ยังไม่เลือกรายการ → แจ้งให้เลือก', () => {
    expect(foldDiscounts([line('a', 100), line('d', -10, null)])).toEqual({ ok: false, error: 'เลือกว่าส่วนลดหักจากรายการไหน' });
  });

  it('ส่วนลดมากกว่ายอดของรายการ → แจ้งด้วยชื่อรายการนั้น', () => {
    expect(foldDiscounts([line('a', 20, null, 'มาม่า'), line('d', -30, 'a', 'ส่วนลด')])).toEqual({
      ok: false,
      error: 'ส่วนลดมากกว่ายอดของ “มาม่า”',
    });
  });

  it('ปัดยอดเป็นทศนิยม 2 ตำแหน่ง', () => {
    // 0.3 - 0.1 = 0.19999999999999998, 1.1 - 0.8 = 0.30000000000000004
    expect(foldDiscounts([line('a', 0.3), line('d', -0.1, 'a')])).toEqual({ ok: true, amounts: { a: 0.2 } });
    expect(foldDiscounts([line('a', 1.1), line('d', -0.8, 'a')])).toEqual({ ok: true, amounts: { a: 0.3 } });
  });
});

const bill = (o: Partial<ScannedBill> & { lines: ScannedLine[] }): ScannedBill => ({
  vendorName: '',
  receiptNo: '',
  total: o.lines.reduce((s, l) => s + l.amount, 0),
  ...o,
});
const L = (name: string, amount: number) => ({ name, qty: 1, amount });

describe('TC-050 | mergeScannedBills (บิลหลายภาพ)', () => {
  it('ภาพเดียว: คืนค่าเดิม ทุกบรรทัด photo 0', () => {
    expect(mergeScannedBills([bill({ vendorName: 'แม็คโคร', receiptNo: '1', total: 50, lines: [L('a', 50)] })])).toEqual({
      vendorName: 'แม็คโคร',
      receiptNo: '1',
      total: 50,
      lines: [{ ...L('a', 50), photo: 0 }],
    });
  });

  it('ต่อรายการตามลำดับภาพ และติดเลขภาพ', () => {
    const m = mergeScannedBills([bill({ lines: [L('a', 10), L('b', 20)] }), bill({ lines: [L('c', 30)] })]);
    expect(m.lines.map((l) => [l.name, l.photo])).toEqual([['a', 0], ['b', 0], ['c', 1]]);
  });

  it('ร้านและเลขบิลจากภาพแรกที่มีค่า', () => {
    const m = mergeScannedBills([bill({ receiptNo: '77', lines: [] }), bill({ vendorName: 'บิ๊กซี', receiptNo: '88', lines: [] })]);
    expect([m.vendorName, m.receiptNo]).toEqual(['บิ๊กซี', '77']);
  });

  it('ยอดจากภาพสุดท้ายที่มียอดพิมพ์ (ไม่ใช่ผลรวมของภาพแรก)', () => {
    // ภาพ 1 ไม่มียอดพิมพ์ → total = ผลรวมของตัวเอง (30), ภาพ 2 พิมพ์ยอดทั้งบิล 60
    expect(mergeScannedBills([bill({ lines: [L('a', 10), L('b', 20)] }), bill({ total: 60, lines: [L('c', 30)] })]).total).toBe(60);
  });

  it('ไม่มีภาพไหนพิมพ์ยอด → ผลรวมทุกรายการ ปัด 2 ตำแหน่ง', () => {
    expect(mergeScannedBills([bill({ lines: [L('a', 0.1)] }), bill({ lines: [L('b', 0.2)] })]).total).toBe(0.3);
  });
});

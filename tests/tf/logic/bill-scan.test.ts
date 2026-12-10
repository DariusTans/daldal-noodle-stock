import { describe, it, expect } from 'vitest';
import { foldDiscounts } from '../../../src/app/pages/stock/billReader.js';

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

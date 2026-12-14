/** Paging for long lists, e.g. the overview's "รายการในช่วงนี้". */
import { describe, it, expect } from 'vitest';
import { paginate } from '../../../src/app/lib/paginate.js';

const items = Array.from({ length: 28 }, (_, i) => i + 1);

describe('paginate', () => {
  it('TC-077 | แบ่งหน้าละ 10 รายการ หน้าสุดท้ายเหลือเท่าที่มี', () => {
    expect(paginate(items, 1, 10)).toMatchObject({ page: 1, pages: 3, from: 1, to: 10, total: 28 });
    expect(paginate(items, 1, 10).items).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const last = paginate(items, 3, 10);
    expect(last).toMatchObject({ page: 3, pages: 3, from: 21, to: 28 });
    expect(last.items).toEqual([21, 22, 23, 24, 25, 26, 27, 28]);
  });

  it('TC-078 | หน้าเกินช่วง (เช่น กรองแล้วรายการลดลง) ถูกดึงกลับมาอยู่ในช่วง', () => {
    expect(paginate(items.slice(0, 5), 3, 10)).toMatchObject({ page: 1, pages: 1, from: 1, to: 5 });
    expect(paginate(items, 0, 10).page).toBe(1);
    expect(paginate(items, 99, 10).page).toBe(3);
  });

  it('TC-079 | ไม่มีรายการ ยังมี 1 หน้า และ from/to เป็น 0', () => {
    expect(paginate([], 1, 10)).toEqual({ items: [], page: 1, pages: 1, from: 0, to: 0, total: 0 });
  });
});

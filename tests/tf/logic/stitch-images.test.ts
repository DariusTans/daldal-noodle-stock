import { describe, it, expect } from 'vitest';
import { stitchLayout } from '../../../src/app/lib/stitchImages.js';

describe('TC-051 | stitchLayout (ต่อภาพบิล)', () => {
  it('ความกว้าง = ภาพที่แคบที่สุด แต่ไม่เกิน 1600 แล้วย่อความสูงตามสัดส่วน', () => {
    expect(stitchLayout([{ width: 3000, height: 4000 }, { width: 2000, height: 1000 }])).toEqual({
      width: 1600,
      height: 2133 + 800,
      rows: [{ y: 0, height: 2133 }, { y: 2133, height: 800 }],
    });
  });

  it('ภาพเล็กกว่า maxWidth ไม่ขยาย', () => {
    expect(stitchLayout([{ width: 800, height: 1000 }, { width: 1000, height: 500 }]).width).toBe(800);
  });

  it('maxWidth กำหนดเองได้', () => {
    expect(stitchLayout([{ width: 3000, height: 3000 }], 900)).toEqual({ width: 900, height: 900, rows: [{ y: 0, height: 900 }] });
  });
});

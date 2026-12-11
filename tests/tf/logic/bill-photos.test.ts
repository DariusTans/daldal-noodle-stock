import { describe, it, expect } from 'vitest';
import { addBillPhoto, applyReads, replaceBillPhoto, type BillPhoto } from '../../../src/app/pages/stock/billPhotos.js';
import type { ScannedBill } from '../../../src/domain/index.js';

const photo = (key: string, extra: Partial<BillPhoto> = {}): BillPhoto =>
  ({ key, file: {} as File, small: {} as File, preview: `blob:${key}`, ...extra });
const bill: ScannedBill = { vendorName: '', receiptNo: '', total: 1, lines: [] };

describe('TC-054 | รายการภาพบิล: จำกัด 4 ภาพ ถ่ายใหม่ และรวมผลอ่านตาม key', () => {
  it('เพิ่มภาพที่ 5 ไม่ได้ ภาพนั้นถูกคืนมาให้ปล่อย URL', () => {
    const four = ['a', 'b', 'c', 'd'].map((k) => photo(k));
    const r = addBillPhoto(four, photo('e'));
    expect(r.photos.map((p) => p.key)).toEqual(['a', 'b', 'c', 'd']);
    expect(r.dropped.map((p) => p.key)).toEqual(['e']);
    expect(addBillPhoto([photo('a')], photo('b')).photos.map((p) => p.key)).toEqual(['a', 'b']);
  });

  it('ถ่ายใหม่แทนตำแหน่งเดิม ภาพเก่าถูกคืนมา; ภาพที่ถูกลบไปแล้ว → ภาพใหม่ถูกคืนมา', () => {
    const r = replaceBillPhoto([photo('a'), photo('b', { error: 'x' })], 'b', photo('n'));
    expect(r.photos.map((p) => [p.key, p.error])).toEqual([['a', undefined], ['n', undefined]]);
    expect(r.dropped.map((p) => p.key)).toEqual(['b']);
    const gone = replaceBillPhoto([photo('a')], 'b', photo('n'));
    expect(gone.photos.map((p) => p.key)).toEqual(['a']);
    expect(gone.dropped.map((p) => p.key)).toEqual(['n']);
  });

  it('ผลอ่านใส่ตาม key: ภาพที่เพิ่มระหว่างอ่านยังอยู่ ภาพที่ถูกลบระหว่างอ่านไม่กลับมา', () => {
    const now = [photo('a'), photo('c')]; // b removed and c added while a and b were being read
    const out = applyReads(now, new Map([['a', { bill }], ['b', { error: 'ล้ม' }]]));
    expect(out.map((p) => [p.key, !!p.bill, p.error])).toEqual([['a', true, undefined], ['c', false, undefined]]);
  });

  it('ภาพที่อ่านล้มได้ข้อความ error และล้างผลเดิม', () => {
    const out = applyReads([photo('a', { error: 'old' }), photo('b')], new Map([['a', { bill }], ['b', { error: 'ล้ม' }]]));
    expect(out.map((p) => [p.key, !!p.bill, p.error])).toEqual([['a', true, undefined], ['b', false, 'ล้ม']]);
  });
});

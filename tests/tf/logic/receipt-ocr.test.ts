import { describe, it, expect } from 'vitest';
import {
  checkReceiptFile, normalizeReceipt, normalizeReceiptDocs, ocrErrorText, parseReceiptDate, receiptToScannedBill,
} from '../../../src/domain/receipt-ocr.js';
import { LIVE } from '../../fixtures/receipt-live.js';

describe('TC-046 | normalizeReceiptDocs (รูปแบบจริงจาก API: docs[])', () => {
  it('อ่านใบเสร็จจริงที่มีวันที่เดือนไทยและบรรทัดส่วนลดติดลบ', () => {
    const [r, ...rest] = normalizeReceiptDocs(LIVE);
    expect(rest).toEqual([]);
    expect(r.number).toBe('RCKSG001261210170');
    expect(r.date).toBe('2026-12-10');
    expect(r.items).toHaveLength(5);
    expect(r.items[4]).toMatchObject({ net: -30, discount: null });
    expect(r.itemsSum).toBe(277);
    expect(r.itemsMatch).toBe(true);
    expect(r.discountText).toBe('ส่วนลด Flavor Kick Salmon Vol.2');
    expect(r.paymentMethod).toBe('โอนเงินผ่านธนาคารกสิกรไทย');
    expect(r.raw).toBeNull();
    expect(r.processMs).toBe(9450);
  });
  it('raw แบบ { text } อ่านเป็นข้อความ และหน้าที่อ่านไม่ออกยังไม่พัง', () => {
    const [r] = normalizeReceiptDocs({ docs: [{ raw: { text: '- page 1 -' }, processed: { items: [], grandTotal: 0 }, confidence: {} }] });
    expect(r.raw).toBe('- page 1 -');
    expect(r.itemsMatch).toBeNull();
  });
  it('รับรูปแบบในเอกสาร (ไม่มี docs) และหลายหน้า', () => {
    expect(normalizeReceiptDocs(SAMPLE)).toHaveLength(1);
    expect(normalizeReceiptDocs({ docs: [LIVE.docs[0], LIVE.docs[0]] })).toHaveLength(2);
  });
  it('ไม่มีหน้าไหนมี processed ให้ throw', () => {
    expect(() => normalizeReceiptDocs({ docs: [] })).toThrow();
    expect(() => normalizeReceiptDocs({ message: 'error' })).toThrow();
  });
  it('ยอดรวมรายการไม่ตรงทั้งก่อนและหลังส่วนลด ได้ itemsMatch = false', () => {
    const bad = { processed: { ...LIVE.docs[0].processed, totalCost: 400, totalCostAfterDiscount: 370 } };
    expect(normalizeReceipt(bad).itemsMatch).toBe(false);
  });
});

// Shape and values from the example on https://iapp.co.th/docs/ocr/receipt
const SAMPLE = {
  message: 'success',
  processed: {
    invoiceType: 'ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ',
    invoiceBook: null,
    invoiceID: '4504RC112566/004044',
    invoiceDate: '27/11/2566',
    issuerName: 'หจก.บุญรอดคอฟฟี (ตลาดรัตนบุรี)',
    issuerTaxID: '0323560000723',
    items: [{ itemNo: 1, itemCode: '', itemName: 'ชาเขียวนม ร้อน ขนาดใหญ่', itemUnit: 1, itemUnitCost: 60.0, itemTotalCost: 60.0 }],
    totalCost: 60.0,
    discount: 0.0,
    totalCostAfterDiscount: 60.0,
    vat: 3.93,
    grandTotal: 60.0,
  },
  confidence: { invoiceID: 0.98, issuerName: 0.91, grandTotal: 0.99, items: 0.87 },
  process_ms: 6821,
};

describe('TC-047 | normalizeReceipt (iApp Receipt OCR v3)', () => {
  it('อ่านหัวใบเสร็จ ยอดรวม และรายการตามตัวอย่างในเอกสาร', () => {
    const r = normalizeReceipt(SAMPLE);
    expect(r.issuer.name).toBe('หจก.บุญรอดคอฟฟี (ตลาดรัตนบุรี)');
    expect(r.issuer.taxId).toBe('0323560000723');
    expect(r.number).toBe('4504RC112566/004044');
    expect(r.book).toBeNull();
    expect(r.dateText).toBe('27/11/2566');
    expect(r.date).toBe('2023-11-27');
    expect(r.items).toEqual([{ no: 1, code: null, name: 'ชาเขียวนม ร้อน ขนาดใหญ่', qty: 1, unitCost: 60, total: 60, discount: null, net: 60 }]);
    expect([r.totalCost, r.discount, r.vat, r.grandTotal]).toEqual([60, 0, 3.93, 60]);
    expect(r.itemsSum).toBe(60);
    expect(r.confidence.items).toBe(0.87);
    expect(r.processMs).toBe(6821);
    expect(r.raw).toBeNull();
  });
  it('ฟิลด์ที่หายหรือเป็นสตริงว่างกลายเป็น null ไม่พัง และตัวเลขที่มีจุลภาคอ่านได้', () => {
    const r = normalizeReceipt({ processed: { issuerName: '  ', grandTotal: '1,234.50', items: [{ itemName: 'ไข่', itemTotalCost: 'x' }] } });
    expect(r.issuer.name).toBeNull();
    expect(r.grandTotal).toBe(1234.5);
    expect(r.items[0]).toMatchObject({ name: 'ไข่', total: null, qty: null });
    expect(r.itemsSum).toBe(0);
    expect(r.date).toBeNull();
  });
  it('ไม่มี processed ถือว่าผลผิดรูป', () => {
    expect(() => normalizeReceipt({ message: 'error' })).toThrow();
    expect(() => normalizeReceipt(null)).toThrow();
  });
  it('เก็บข้อความดิบเมื่อขอ return_ocr', () => {
    expect(normalizeReceipt({ ...SAMPLE, raw: 'line1\nline2' }).raw).toBe('line1\nline2');
  });
});

describe('TC-047 | parseReceiptDate', () => {
  it('แปลง พ.ศ. ปี 4 หลัก / 2 หลัก และ ค.ศ.', () => {
    expect(parseReceiptDate('01/02/2569')).toBe('2026-02-01');
    expect(parseReceiptDate('1-2-69')).toBe('2026-02-01');
    expect(parseReceiptDate('15/12/2026')).toBe('2026-12-15');
  });
  it('ชื่อเดือนภาษาไทยแบบเต็มและแบบย่อ', () => {
    expect(parseReceiptDate('10 ธันวาคม 2569')).toBe('2026-12-10');
    expect(parseReceiptDate('3 ก.พ. 69')).toBe('2026-02-03');
    expect(parseReceiptDate('3 กพ 2026')).toBe('2026-02-03');
    expect(parseReceiptDate('3 ธันวา 2569')).toBeNull();
  });
  it('วันที่ไม่มีจริงหรือรูปแบบอื่นได้ null', () => {
    expect(parseReceiptDate('31/02/2569')).toBeNull();
    expect(parseReceiptDate('2026-12-15')).toBeNull();
    expect(parseReceiptDate(null)).toBeNull();
  });
});

describe('TC-047 | checkReceiptFile', () => {
  it('รับรูปและ PDF ไม่เกิน 50 MB', () => {
    expect(checkReceiptFile({ name: 'a.jpg', type: 'image/jpeg', size: 1000 })).toBeNull();
    expect(checkReceiptFile({ name: 'a.pdf', type: 'application/pdf', size: 1000 })).toBeNull();
    expect(checkReceiptFile({ name: 'IMG_1.HEIC', type: '', size: 1000 })).toBeNull();
  });
  it('ปฏิเสธไฟล์ว่าง ใหญ่เกิน และชนิดที่ไม่รองรับ', () => {
    expect(checkReceiptFile({ name: 'a.jpg', type: 'image/jpeg', size: 0 })).toMatch(/ว่าง/);
    expect(checkReceiptFile({ name: 'a.jpg', type: 'image/jpeg', size: 50 * 1024 * 1024 + 1 })).toMatch(/50 MB/);
    expect(checkReceiptFile({ name: 'a.docx', type: 'application/msword', size: 10 })).toMatch(/รองรับ/);
  });
});

describe('TC-047 | ocrErrorText', () => {
  it('แยกกรณียังไม่ตั้ง key กับระบบไม่ว่าง', () => {
    expect(ocrErrorText(503, 'not_configured')).toMatch(/IAPP_API_KEY/);
    expect(ocrErrorText(503, 'PROCESSING_BUSY')).toMatch(/ไม่ว่าง/);
    expect(ocrErrorText(402)).toMatch(/เครดิต/);
    expect(ocrErrorText(418)).toMatch(/418/);
  });
});

describe('TC-046 | receiptToScannedBill', () => {
  const live = () => normalizeReceiptDocs(LIVE);
  const withP = (over: Record<string, unknown>) =>
    normalizeReceiptDocs({ docs: [{ processed: { ...LIVE.docs[0].processed, ...over }, confidence: {} }] });

  it('แปลงใบเสร็จจริงเป็น ScannedBill พร้อมบรรทัดส่วนลดติดลบ', () => {
    const b = receiptToScannedBill(live());
    expect(b).toMatchObject({ vendorName: 'บริษัท มากโระ กรุ๊ป จำกัด (มหาชน)', receiptNo: 'RCKSG001261210170', total: 326.03 });
    expect(b.lines).toHaveLength(5);
    expect(b.lines[4]).toEqual({ name: 'ส่วนลด Flavor Kick Salmon Vol.2', qty: 6, amount: -30 });
  });
  it('ยอดรวม: grandTotal -> afterDiscount -> ผลรวมบรรทัด', () => {
    expect(receiptToScannedBill(withP({ grandTotal: null })).total).toBe(277);
    expect(receiptToScannedBill(withP({ grandTotal: null, totalCostAfterDiscount: null, totalCost: null })).total).toBe(277);
  });
  it('หลายหน้า: ต่อบรรทัดตามลำดับ และ vendor/receiptNo มาจากหน้าแรกที่มี', () => {
    const p2 = normalizeReceipt({ processed: { items: [{ itemName: 'ไข่', itemUnit: 1, itemTotalCost: 10 }] } });
    const b = receiptToScannedBill([p2, ...live()]);
    expect(b.lines.map((l) => l.name)).toEqual(['ไข่', 'Salmon Toro', 'Salmon Sushi', 'Salmon Zuke Nigiri', 'Ginger Lime Salmon Sushi', 'ส่วนลด Flavor Kick Salmon Vol.2']);
    expect(b.vendorName).toBe('บริษัท มากโระ กรุ๊ป จำกัด (มหาชน)');
    expect(b.receiptNo).toBe('RCKSG001261210170');
  });
  it('qty ว่าง = 1, ไม่มีราคาถูกตัดทิ้ง, ไม่มีผู้ออกบิล = ว่าง', () => {
    const r = normalizeReceipt({ processed: { items: [{ itemName: 'ไข่', itemTotalCost: 10 }, { itemName: 'ผี' }] } });
    const b = receiptToScannedBill([r]);
    expect(b.lines).toEqual([{ name: 'ไข่', qty: 1, amount: 10 }]);
    expect(b.vendorName).toBe('');
    expect(b.receiptNo).toBe('');
  });
});

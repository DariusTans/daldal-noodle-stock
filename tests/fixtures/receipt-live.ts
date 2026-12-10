// Live API shape (2026-12): pages wrapped in `docs`, raw as { text }, item discount/net, payment fields.
const item = (itemName: string, itemUnit: number, itemUnitCost: number, itemTotalCost: number) =>
  ({ itemNo: null, itemCode: null, itemName, itemUnit, itemUnitCost, itemTotalCost, itemDiscount: null, itemNetAmount: itemTotalCost });
export const LIVE = {
  docs: [{
    message: 'success',
    raw: {},
    processed: {
      invoiceType: 'ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ', invoiceBook: null, invoiceID: 'RCKSG001261210170',
      invoiceDate: '10 ธันวาคม 2569', issuerName: 'บริษัท มากโระ กรุ๊ป จำกัด (มหาชน)', issuerTaxID: '0107566000453',
      customerName: 'ลูกค้าทั่วไป',
      items: [
        item('Salmon Toro', 2, 45, 90), item('Salmon Sushi', 2, 40, 80), item('Salmon Zuke Nigiri', 2, 45, 90),
        item('Ginger Lime Salmon Sushi', 1, 47, 47), item('ส่วนลด Flavor Kick Salmon Vol.2', 6, -5, -30),
      ],
      totalCost: 307, discount: 30, discountDescription: 'ส่วนลด Flavor Kick Salmon Vol.2', discountPercentage: null,
      totalCostAfterDiscount: 277, vat: 21.33, grandTotal: 326.03, totalAmountInWords: null,
      paymentMethod: 'โอนเงินผ่านธนาคารกสิกรไทย', paymentReference: null,
    },
    confidence: { items: 0.95, grandTotal: 1, paymentMethod: 0.95 },
    process_ms: 9450,
  }],
  docs_count: 1,
  process_ms: 9450,
};

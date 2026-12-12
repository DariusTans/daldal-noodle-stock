/**
 * Receipt OCR (iApp Receipt OCR v3, https://iapp.co.th/docs/ocr/receipt).
 * Pure helpers shared by the dev test page and, later, the purchase-bill feature:
 * file checks before upload, a normalized shape of the response, and Thai error text.
 */

export const OCR_MAX_BYTES = 50 * 1024 * 1024;
export const OCR_ACCEPT = [
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/tiff', 'image/gif',
] as const;
const OCR_EXT = /\.(pdf|jpe?g|png|webp|heic|heif|tiff?|gif)$/i;

/** Thai reason the file can't be sent, or null when it is fine. */
export function checkReceiptFile(f: { name: string; type: string; size: number }): string | null {
  if (f.size <= 0) return 'ไฟล์ว่าง';
  if (f.size > OCR_MAX_BYTES) return 'ไฟล์ใหญ่เกิน 50 MB';
  const typeOk = (OCR_ACCEPT as readonly string[]).includes(f.type.toLowerCase());
  if (!typeOk && !OCR_EXT.test(f.name)) return 'รองรับเฉพาะ PDF, JPG, PNG, WebP, HEIC, TIFF, GIF';
  return null;
}

export interface ReceiptItem {
  no: number | null;
  code: string | null;
  name: string;
  qty: number | null;
  unitCost: number | null;
  total: number | null;
  discount: number | null;
  /** Line amount after its own discount (falls back to total). */
  net: number | null;
}

export interface ReceiptOcr {
  type: string | null;
  book: string | null;
  number: string | null;
  /** As printed (often dd/mm/yyyy in Buddhist Era). */
  dateText: string | null;
  /** ISO yyyy-mm-dd in CE when dateText parses, else null. */
  date: string | null;
  poNumber: string | null;
  issuer: { name: string | null; address: string | null; taxId: string | null; phone: string | null };
  customer: { name: string | null; address: string | null; taxId: string | null; phone: string | null };
  items: ReceiptItem[];
  totalCost: number | null;
  discount: number | null;
  discountText: string | null;
  discountPercent: number | null;
  afterDiscount: number | null;
  vat: number | null;
  grandTotal: number | null;
  amountInWords: string | null;
  paymentMethod: string | null;
  paymentRef: string | null;
  /** Field → 0..1 as returned. */
  confidence: Record<string, number>;
  processMs: number | null;
  raw: string | null;
  /** Sum of item net amounts (discount lines are negative). */
  itemsSum: number;
  /** Whether itemsSum matches totalCost or totalCostAfterDiscount; null when there is nothing to compare. */
  itemsMatch: boolean | null;
}

const str = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const TH_MONTHS = [
  ['มกราคม', 'ม.ค.'], ['กุมภาพันธ์', 'ก.พ.'], ['มีนาคม', 'มี.ค.'], ['เมษายน', 'เม.ย.'], ['พฤษภาคม', 'พ.ค.'], ['มิถุนายน', 'มิ.ย.'],
  ['กรกฎาคม', 'ก.ค.'], ['สิงหาคม', 'ส.ค.'], ['กันยายน', 'ก.ย.'], ['ตุลาคม', 'ต.ค.'], ['พฤศจิกายน', 'พ.ย.'], ['ธันวาคม', 'ธ.ค.'],
];
const thMonth = (t: string) => {
  const k = t.replace(/\s/g, '');
  const i = TH_MONTHS.findIndex(([full, abbr]) => k === full || k === abbr || k === abbr.replace(/\./g, ''));
  return i < 0 ? null : i + 1;
};

function isoDate(d: number, mo: number, yRaw: string): string | null {
  let y = Number(yRaw);
  if (yRaw.length === 2) y += 2500;
  if (y > 2400) y -= 543;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/**
 * Receipt date → ISO CE date. Accepts dd/mm/yyyy (also - or .) and Thai month names
 * ("10 ธันวาคม 2569", "10 ธ.ค. 69"). Years above 2400 are BE; 2-digit years are BE 25xx.
 */
export function parseReceiptDate(text: string | null): string | null {
  if (!text) return null;
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\s*$/.exec(text);
  if (m) return isoDate(Number(m[1]), Number(m[2]), m[3]);
  const t = /^\s*(\d{1,2})\s*([ก-๙.\s]+?)\s*(\d{2}|\d{4})\s*$/.exec(text);
  if (t) {
    const mo = thMonth(t[2]);
    return mo ? isoDate(Number(t[1]), mo, t[3]) : null;
  }
  return null;
}

/**
 * Normalize an iApp receipt response into one entry per page.
 * The live API wraps pages as `{ docs: [{ processed, confidence, raw: { text }, process_ms }], docs_count }`;
 * the docs page shows a single top-level `{ processed, ... }`. Both are accepted.
 * Throws when no page has a `processed` object.
 */
export function normalizeReceiptDocs(body: unknown): ReceiptOcr[] {
  const b = obj(body);
  const pages = Array.isArray(b.docs) ? b.docs : [b];
  const out = pages.filter((d) => obj(d).processed && typeof obj(d).processed === 'object').map(normalizeReceipt);
  if (out.length === 0) throw new Error('ผลลัพธ์จาก OCR ไม่มีข้อมูลใบเสร็จ');
  return out;
}

/** Normalize one page (`{ processed, confidence, raw?, process_ms? }`). Throws when it has no `processed` object. */
export function normalizeReceipt(body: unknown): ReceiptOcr {
  const b = obj(body);
  if (!b.processed || typeof b.processed !== 'object') throw new Error('ผลลัพธ์จาก OCR ไม่มีข้อมูลใบเสร็จ');
  const p = obj(b.processed);
  const items: ReceiptItem[] = (Array.isArray(p.items) ? p.items : []).map((raw) => {
    const it = obj(raw);
    return {
      no: num(it.itemNo),
      code: str(it.itemCode),
      name: str(it.itemName) ?? '',
      qty: num(it.itemUnit),
      unitCost: num(it.itemUnitCost),
      total: num(it.itemTotalCost),
      discount: num(it.itemDiscount),
      net: num(it.itemNetAmount) ?? num(it.itemTotalCost),
    };
  });
  const confidence: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(b.confidence))) {
    const n = num(v);
    if (n !== null) confidence[k] = n;
  }
  const dateText = str(p.invoiceDate);
  const itemsSum = Math.round(items.reduce((s, i) => s + (i.net ?? 0), 0) * 100) / 100;
  const targets = [num(p.totalCost), num(p.totalCostAfterDiscount)].filter((n): n is number => n !== null);
  const itemsMatch = items.length === 0 || targets.length === 0 ? null : targets.some((t) => Math.abs(t - itemsSum) <= 0.01);
  return {
    type: str(p.invoiceType),
    book: str(p.invoiceBook),
    number: str(p.invoiceID),
    dateText,
    date: parseReceiptDate(dateText),
    poNumber: str(p.purchaseOrderID),
    issuer: { name: str(p.issuerName), address: str(p.issuerAddress), taxId: str(p.issuerTaxID), phone: str(p.issuerPhone) },
    customer: { name: str(p.customerName), address: str(p.customerAddress), taxId: str(p.customerTaxID), phone: str(p.customerPhone) },
    items,
    totalCost: num(p.totalCost),
    discount: num(p.discount),
    discountText: str(p.discountDescription),
    discountPercent: num(p.discountPercentage),
    afterDiscount: num(p.totalCostAfterDiscount),
    vat: num(p.vat),
    grandTotal: num(p.grandTotal),
    amountInWords: str(p.totalAmountInWords),
    paymentMethod: str(p.paymentMethod),
    paymentRef: str(p.paymentReference),
    confidence,
    processMs: num(b.process_ms),
    raw: typeof b.raw === 'object' && b.raw !== null ? str(obj(b.raw).text) : str(b.raw),
    itemsSum,
    itemsMatch,
  };
}

/** Thai message for an HTTP status from the OCR proxy / iApp. */
export function ocrErrorText(status: number, code?: string | null): string {
  switch (status) {
    case 400: return 'ไฟล์หรือพารามิเตอร์ไม่ถูกต้อง';
    case 401:
    case 403: return 'API key ของ iApp ไม่ถูกต้องหรือไม่มีสิทธิ์';
    case 402: return 'เครดิต iApp ไม่พอ';
    case 404: return 'ไม่พบ endpoint ของ OCR';
    case 413: return 'ไฟล์ใหญ่เกินไป';
    case 429: return 'ส่งถี่เกินไป รอสักครู่แล้วลองใหม่';
    case 502: return 'ประมวลผลไม่สำเร็จชั่วคราว ลองใหม่ได้ (ไม่คิดเครดิต)';
    case 503: return code === 'not_configured' ? 'ยังไม่ได้ตั้งค่า IAPP_API_KEY ฝั่งเซิร์ฟเวอร์' : 'ระบบ OCR ไม่ว่าง ลองใหม่อีกครั้ง (ไม่คิดเครดิต)';
    case 504: return 'ประมวลผลนานเกินเวลา ลองใหม่ได้ (ไม่คิดเครดิต)';
    default: return status >= 500 ? 'ระบบ OCR ผิดพลาด' : `ส่งไม่สำเร็จ (${status})`;
  }
}

export interface ScannedLine {
  /** Text as printed on the bill. */
  name: string;
  qty: number;
  /** Line total in baht. May be negative for a discount line. */
  amount: number;
}
export interface ScannedBill {
  vendorName: string;
  receiptNo: string;
  /** Bill total in baht, as printed. */
  total: number;
  lines: ScannedLine[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Pages of an OCR result -> one bill for the stock review step. Lines keep page order; items without any amount are dropped. */
export function receiptToScannedBill(docs: ReceiptOcr[]): ScannedBill {
  const lines: ScannedLine[] = [];
  for (const d of docs) {
    for (const it of d.items) {
      const amount = it.net ?? it.total;
      if (amount === null) continue;
      lines.push({ name: it.name, qty: it.qty ?? 1, amount: r2(amount) });
    }
  }
  const printed = docs.map((d) => d.grandTotal ?? d.afterDiscount ?? d.totalCost).find((n): n is number => n !== null);
  return {
    vendorName: docs.find((d) => d.issuer.name)?.issuer.name ?? '',
    receiptNo: docs.find((d) => d.number)?.number ?? '',
    total: r2(printed ?? lines.reduce((s, l) => s + l.amount, 0)),
    lines,
  };
}

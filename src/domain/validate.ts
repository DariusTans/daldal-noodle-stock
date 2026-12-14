import type { ShopState } from './types.js';
import { fail } from './util.js';
import { isGeo } from './geo.js';

const FUNDS = ['working', 'capital', 'profit'];
const FUND_KINDS = ['topup', 'storefront', 'bill', 'other'];
const isInt = (n: unknown) => Number.isInteger(n);

export function validate(s: ShopState): void {
  if (s.schemaVersion !== 7) fail('เอกสารเวอร์ชันไม่ถูกต้อง');
  const products = new Set(s.products.map((p) => p.id));
  const vendors = new Set(s.vendors.map((v) => v.id));
  const badGeo = (g: unknown) => g != null && !isGeo(g);
  if (badGeo(s.home)) fail('พิกัดไม่ถูกต้อง');
  for (const v of s.vendors) if (badGeo(v.geo)) fail('พิกัดไม่ถูกต้อง');
  for (const p of s.products) {
    if (p.cost !== undefined && !isInt(p.cost)) fail('ต้นทุนสินค้าต้องเป็นสตางค์จำนวนเต็ม');
    if (p.defaultVendorId && !vendors.has(p.defaultVendorId)) fail('ไม่พบผู้ขายประจำของสินค้า');
  }
  for (const [date, r] of Object.entries(s.rounds)) {
    for (const id of Object.keys(r.plan)) if (!products.has(id)) fail(`แผนซื้อรอบ ${date} อ้างสินค้าที่ไม่มี`);
    for (const [id, v] of Object.entries(r.planVendor ?? {}))
      if (!products.has(id) || !vendors.has(v)) fail(`แผนร้านรอบ ${date} อ้างสินค้าหรือร้านที่ไม่มี`);
    for (const row of r.posImport?.rows ?? []) if (!products.has(row.productId)) fail(`นำเข้า POS รอบ ${date} อ้างสินค้าที่ไม่มี`);
    for (const row of r.opening?.rows ?? []) if (!products.has(row.productId)) fail(`ยอดเปิดรอบ ${date} อ้างสินค้าที่ไม่มี`);
    for (const id of Object.keys(r.overrides)) if (!products.has(id)) fail(`ค่าแก้รอบ ${date} อ้างสินค้าที่ไม่มี`);
    const bills = new Map<string, { vendorId: string; fund: string | null }>();
    for (const pu of r.purchases) {
      if (pu.billId) {
        const b = bills.get(pu.billId);
        if (!b) bills.set(pu.billId, { vendorId: pu.vendorId, fund: pu.paidFund ?? null });
        else if (b.vendorId !== pu.vendorId || b.fund !== (pu.paidFund ?? null)) fail(`บิลรอบ ${date} มีร้านหรือกองเงินไม่ตรงกันในบิลเดียว`);
      }
      if (!products.has(pu.productId)) fail(`รายการซื้อรอบ ${date} อ้างสินค้าที่ไม่มี`);
      if (!isInt(pu.amount)) fail('ยอดซื้อต้องเป็นสตางค์จำนวนเต็ม');
      if (pu.vendorId && !vendors.has(pu.vendorId)) fail(`รายการซื้อรอบ ${date} อ้างผู้ขายที่ไม่มี`);
      if (pu.paidFund && !FUNDS.includes(pu.paidFund)) fail('กองเงินไม่ถูกต้อง');
      if (pu.source !== undefined && pu.source !== 'manual' && pu.source !== 'scan') fail('รูปแบบการบันทึกรายการซื้อไม่ถูกต้อง');
      if (pu.paidFund && pu.requestId) fail(`รายการซื้อรอบ ${date} จ่ายทั้งจากกองเงินและคำขอจ่าย`);
    }
  }
  const codes = new Set<string>();
  for (const q of s.requests) {
    if (!isInt(q.amount)) fail('ยอดคำขอจ่ายต้องเป็นสตางค์จำนวนเต็ม');
    if (codes.has(q.code)) fail(`รหัสคำขอจ่ายซ้ำ: ${q.code}`);
    codes.add(q.code);
    if (q.paid && !FUNDS.includes(q.paid.fundId)) fail('กองเงินไม่ถูกต้อง');
  }
  for (const f of s.funds) {
    if (!FUNDS.includes(f.id)) fail(`กองเงินไม่ถูกต้อง: ${f.id}`);
    if (!isInt(f.balance)) fail('ยอดกองเงินต้องเป็นสตางค์จำนวนเต็ม');
  }
  for (const h of s.fundHistory) {
    if (!FUNDS.includes(h.fundId)) fail('ประวัติกองเงินอ้างกองที่ไม่มี');
    if (!isInt(h.from) || !isInt(h.to)) fail('ประวัติกองเงินต้องเป็นสตางค์จำนวนเต็ม');
    if (h.kind !== undefined && !FUND_KINDS.includes(h.kind)) fail('ประเภทรายการกองเงินไม่ถูกต้อง');
  }
}

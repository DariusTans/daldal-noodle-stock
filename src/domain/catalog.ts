import type { ShopState } from './types.js';
import { fail, mutation, roundQty } from './util.js';
import { uid } from './runtime.js';

interface ProductInput { id: string; goal: number; posUnit: string; buyUnit: string; ratio: number; defaultVendorId: string | null }

/** Only the shop-owned fields are editable; POS-owned fields come from the POS import. */
export const saveProduct = mutation<ProductInput, string>((s, i) => {
  if (!s.products.some((p) => p.id === i.id)) fail('ไม่พบสินค้า');
  if (!Number.isFinite(i.goal) || i.goal < 0) fail('เป้าสต็อกต้องไม่ติดลบ');
  if (!Number.isFinite(i.ratio) || i.ratio <= 0) fail('อัตราแปลงหน่วยต้องมากกว่า 0');
  if (i.defaultVendorId && !s.vendors.some((v) => v.id === i.defaultVendorId)) fail('ไม่พบผู้ขาย');
  return {
    ...s,
    products: s.products.map((p) => p.id === i.id
      ? { ...p, goal: roundQty(i.goal), posUnit: i.posUnit.trim(), buyUnit: i.buyUnit.trim(), ratio: i.ratio, defaultVendorId: i.defaultVendorId || null }
      : p),
  };
});

export const addVendor = mutation<{ name: string }, string>((s, { name }): ShopState => {
  const n = name.trim();
  if (!n) fail('ต้องระบุชื่อผู้ขาย');
  if (s.vendors.some((v) => v.name.trim().toLowerCase() === n.toLowerCase())) fail('มีผู้ขายชื่อนี้แล้ว');
  return { ...s, vendors: [...s.vendors, { id: uid('v', 7), name: n }] };
});

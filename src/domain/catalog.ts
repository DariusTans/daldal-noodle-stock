import type { ShopState } from './types.js';
import { isGeo, roundGeo, type Geo } from './geo.js';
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

const checkGeo = (g: Geo | null | undefined): Geo | null => {
  if (g == null) return null;
  if (!isGeo(g)) fail('พิกัดไม่ถูกต้อง');
  return roundGeo(g);
};
const vendorName = (s: ShopState, name: string, selfId: string | null): string => {
  const n = name.trim();
  if (!n) fail('ต้องระบุชื่อผู้ขาย');
  if (s.vendors.some((v) => v.id !== selfId && v.name.trim().toLowerCase() === n.toLowerCase())) fail('มีผู้ขายชื่อนี้แล้ว');
  return n;
};

export const addVendor = mutation<{ name: string; geo?: Geo | null }, string>((s, i): ShopState => {
  const name = vendorName(s, i.name, null);
  const geo = checkGeo(i.geo);
  return { ...s, vendors: [...s.vendors, { id: uid('v', 7), name, ...(geo ? { geo } : {}) }] };
});

export const updateVendor = mutation<{ id: string; name: string; geo: Geo | null }, string>((s, i): ShopState => {
  if (!s.vendors.some((v) => v.id === i.id)) fail('ไม่พบผู้ขาย');
  const name = vendorName(s, i.name, i.id);
  const geo = checkGeo(i.geo);
  return { ...s, vendors: s.vendors.map((v) => (v.id === i.id ? { ...v, name, geo } : v)) };
});

export const setHome = mutation<{ geo: Geo | null }, string>((s, i): ShopState => ({ ...s, home: checkGeo(i.geo) }));

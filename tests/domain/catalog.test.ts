import { describe, it, expect } from 'vitest';
import { emptyShop } from '../../src/domain/empty.js';
import type { Product, ShopState } from '../../src/domain/types.js';
import { saveProduct, addVendor, updateVendor, setHome } from '../../src/domain/catalog.js';

const prod: Product = { id: 'A', sku: 'A', handle: 'h', name: 'N', category: 'c', cost: 100, tracked: true, posRow: {}, goal: 1,
  posUnit: 'u', buyUnit: 'b', ratio: 1, defaultVendorId: null, active: true };
const base = (): ShopState => ({ ...emptyShop(), vendors: [{ id: 'v1', name: 'V' }], products: [prod] });
const input = { id: 'A', goal: 10, posUnit: 'ชิ้น', buyUnit: 'แพ็ค', ratio: 6, defaultVendorId: 'v1' };

describe('catalog', () => {
  it('saves editable fields only', () => {
    const p = saveProduct(base(), input, 'u').products[0];
    expect(p).toMatchObject({ goal: 10, posUnit: 'ชิ้น', buyUnit: 'แพ็ค', ratio: 6, defaultVendorId: 'v1', name: 'N', cost: 100 });
  });
  it('rejects bad input', () => {
    expect(() => saveProduct(base(), { ...input, ratio: 0 }, 'u')).toThrow();
    expect(() => saveProduct(base(), { ...input, goal: -1 }, 'u')).toThrow();
    expect(() => saveProduct(base(), { ...input, defaultVendorId: 'zz' }, 'u')).toThrow();
    expect(() => saveProduct(base(), { ...input, id: 'zz' }, 'u')).toThrow();
  });
  it('addVendor trims and rejects case-insensitive duplicates', () => {
    const s = addVendor(base(), { name: ' ร้านA ' }, 'u');
    expect(s.vendors.at(-1)?.name).toBe('ร้านA');
    expect(() => addVendor(s, { name: 'ร้านa' }, 'u')).toThrow();
    expect(() => addVendor(s, { name: '  ' }, 'u')).toThrow();
  });
  it('addVendor stores rounded geo', () => {
    const v = addVendor(base(), { name: 'B', geo: { lat: 13.81234567, lng: 100.5612345 } }, 'u').vendors.at(-1)!;
    expect(v.geo).toEqual({ lat: 13.812346, lng: 100.561235 });
  });
  it('updateVendor renames, sets and clears geo', () => {
    const s1 = updateVendor(base(), { id: 'v1', name: 'V2', geo: { lat: 13.8, lng: 100.5 } }, 'u');
    expect(s1.vendors[0]).toEqual({ id: 'v1', name: 'V2', geo: { lat: 13.8, lng: 100.5 } });
    const s2 = updateVendor(s1, { id: 'v1', name: 'V2', geo: null }, 'u');
    expect(s2.vendors[0].geo).toBeNull();
    expect(() => updateVendor(base(), { id: 'zz', name: 'X', geo: null }, 'u')).toThrow('ไม่พบผู้ขาย');
    const two = addVendor(base(), { name: 'Other' }, 'u');
    expect(() => updateVendor(two, { id: 'v1', name: 'other', geo: null }, 'u')).toThrow();
    expect(() => updateVendor(base(), { id: 'v1', name: '  ', geo: null }, 'u')).toThrow();
    // renaming to its own name (different case) is fine
    expect(updateVendor(base(), { id: 'v1', name: 'v', geo: null }, 'u').vendors[0].name).toBe('v');
  });
  it('rejects out-of-range geo', () => {
    const bad = { lat: 100.5, lng: 13.8 };
    expect(() => addVendor(base(), { name: 'B', geo: bad }, 'u')).toThrow('พิกัดไม่ถูกต้อง');
    expect(() => updateVendor(base(), { id: 'v1', name: 'V', geo: bad }, 'u')).toThrow('พิกัดไม่ถูกต้อง');
    expect(() => setHome(base(), { geo: bad }, 'u')).toThrow('พิกัดไม่ถูกต้อง');
    expect(() => setHome(base(), { geo: { lat: NaN, lng: 100 } }, 'u')).toThrow('พิกัดไม่ถูกต้อง');
  });
  it('setHome sets and clears', () => {
    const s = setHome(base(), { geo: { lat: 13.8, lng: 100.5 } }, 'u');
    expect(s.home).toEqual({ lat: 13.8, lng: 100.5 });
    expect(setHome(s, { geo: null }, 'u').home).toBeNull();
  });
});

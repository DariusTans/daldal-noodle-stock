import { describe, it, expect } from 'vitest';
import { emptyShop } from '../../src/domain/empty.js';
import type { Product, ShopState } from '../../src/domain/types.js';
import { saveProduct, addVendor } from '../../src/domain/catalog.js';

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
});

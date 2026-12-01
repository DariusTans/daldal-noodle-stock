import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { parsePosExport, applyPosImport, buildOpeningCsv, posColumns } from '../../src/domain/pos.js';
import { parseCsv, toCsv } from '../../src/domain/csv.js';
import { emptyShop } from '../../src/domain/empty.js';
import type { Round, ShopState } from '../../src/domain/types.js';

const exp = fs.readFileSync('docs/export_items.csv', 'utf8');
const tpl = fs.readFileSync('docs/import_items_template.csv', 'utf8');
const DATE = '2026-12-02';
const round = (): Round => ({ date: DATE, createdAt: 't', createdBy: 'u', posImport: null, plan: {}, planSaved: null,
  checks: {}, purchases: [], overrides: {}, opening: null, openingStale: false, exports: [] });
const shop = (): ShopState => ({ ...emptyShop(), rounds: { [DATE]: round() } });

describe('parsePosExport', () => {
  it('parses the fixture', () => {
    const p = parsePosExport(exp);
    expect(p.location).toBe('DALDAL.NOODLEHOUSE');
    expect(p.rows).toHaveLength(179);
    expect(p.rows.filter((r) => r.tracked)).toHaveLength(159);
    const r = p.rows.find((x) => x.sku === '100')!;
    expect(r.name).toBe('Buldak 2X spicy');
    expect(r.cost).toBe(3000);
    expect(r.inStock).toBe(13);
  });
  it('rejects missing SKU header', () => {
    expect(() => parsePosExport(exp.replace(',SKU,', ',Sku2,'))).toThrow(/SKU/);
  });
  it('rejects bad number with line', () => {
    const rows = parseCsv(exp);
    const i = rows[0].findIndex((h) => h.startsWith('In stock'));
    rows[4][i] = 'abc';
    expect(() => parsePosExport(toCsv(rows))).toThrow(/บรรทัด 5/);
  });
});

describe('applyPosImport', () => {
  it('creates products and round rows, then untracks missing', () => {
    const p = parsePosExport(exp);
    const s1 = applyPosImport(shop(), DATE, p, 'a.csv', 'u');
    expect(s1.products).toHaveLength(179);
    expect(s1.rounds[DATE].posImport!.rows).toHaveLength(159);
    expect(s1.location).toBe('DALDAL.NOODLEHOUSE');
    const p2 = { ...p, rows: p.rows.filter((r) => r.sku !== '100') };
    const s2 = applyPosImport(s1, DATE, p2, 'b.csv', 'u');
    expect(s2.products).toHaveLength(179);
    expect(s2.products.find((x) => x.sku === '100')!.tracked).toBe(false);
  });
  it('rejects other location', () => {
    const p = parsePosExport(exp);
    const s1 = applyPosImport(shop(), DATE, p, 'a.csv', 'u');
    expect(() => applyPosImport(s1, DATE, { ...p, location: 'OTHER' }, 'b.csv', 'u')).toThrow(/สาขา/);
  });
});

describe('buildOpeningCsv', () => {
  it('matches template header and round-trips', () => {
    expect(posColumns('DALDAL.NOODLEHOUSE').join(',')).toBe(tpl.split(/\r?\n/)[0]);
    const p = parsePosExport(exp);
    let s = applyPosImport(shop(), DATE, p, 'a.csv', 'u');
    const prod = s.products.find((x) => x.sku === '100')!;
    const weird = s.products.find((x) => x.sku !== '100' && x.tracked)!;
    weird.name = 'Tteok, "rice" cake';
    s.rounds[DATE].opening = { at: 't', by: 'u', rows: [{ productId: prod.id, qty: 7.5 }, { productId: weird.id, qty: 2 }] };
    s.rounds[DATE].openingStale = false;
    const csv = buildOpeningCsv(s, DATE);
    expect(csv.split('\r\n')[0]).toBe(tpl.split(/\r?\n/)[0]);
    const back = parsePosExport(csv);
    expect(back.rows).toHaveLength(2);
    expect(back.rows.find((r) => r.sku === '100')!.inStock).toBe(7.5);
    const w = back.rows.find((r) => r.sku === weird.sku)!;
    expect(w.name).toBe('Tteok, "rice" cake');
    expect(w.inStock).toBe(2);
    expect(w.raw['Cost']).toBe(weird.posRow['Cost']);
    expect(w.raw['Barcode']).toBe(weird.posRow['Barcode']);
    expect(w.raw['Price [DALDAL.NOODLEHOUSE]']).toBe(weird.posRow['Price [DALDAL.NOODLEHOUSE]']);
  });
  it('throws when stale or missing', () => {
    const s = applyPosImport(shop(), DATE, parsePosExport(exp), 'a.csv', 'u');
    expect(() => buildOpeningCsv(s, DATE)).toThrow();
  });
});

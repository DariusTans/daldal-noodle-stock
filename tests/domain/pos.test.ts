import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { parsePosExport, applyPosImport, buildOpeningCsv, posColumns } from '../../src/domain/pos.js';
import { parseCsv, toCsv } from '../../src/domain/csv.js';
import { emptyShop } from '../../src/domain/empty.js';
import { savePurchase, saveOpening } from '../../src/domain/rounds.js';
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

describe('review carry-overs', () => {
  it('keeps original posRow for products missing from a later file', () => {
    const p = parsePosExport(exp);
    let s = applyPosImport(shop(), DATE, p, 'a.csv', 'u');
    const prod = s.products.find((x) => x.sku === '100')!;
    s = { ...s, vendors: [{ id: 'v1', name: 'V' }] };
    s = savePurchase(s, { date: DATE, productId: prod.id, vendorId: 'v1', qty: 1, amount: 100 }, 'u');
    s = saveOpening(s, { date: DATE }, 'u');
    s = applyPosImport(s, DATE, { ...p, rows: p.rows.filter((r) => r.sku !== '100') }, 'b.csv', 'u');
    expect(s.rounds[DATE].openingStale).toBe(true);
    s = saveOpening(s, { date: DATE }, 'u');
    const r = parsePosExport(buildOpeningCsv(s, DATE)).rows.find((x) => x.sku === '100')!;
    expect(r.raw['Barcode']).toBe('8801073113428');
    expect(r.raw['Price [DALDAL.NOODLEHOUSE]']).toBe('50.00');
  });
  it('BOM + CRLF + quoted Thai name parses the same', () => {
    const header = posColumns('L');
    const vals: Record<string, string> = { Handle: 'h', SKU: '1', Name: 'ต้มยำ, "เผ็ด"', Category: 'c', Cost: '1.00', 'Track stock': 'Y', 'In stock [L]': '3' };
    const table = [header, header.map((h) => vals[h] ?? '')];
    const plain = toCsv(table).replace(/\r\n/g, '\n');
    const fancy = '\uFEFF' + toCsv(table);
    expect(fancy).toContain('\r\n');
    expect(fancy).toContain('"ต้มยำ, ""เผ็ด"""');
    const a = parsePosExport(plain);
    const b = parsePosExport(fancy);
    expect(b.rows).toEqual(a.rows);
    expect(b.rows[0].name).toBe('ต้มยำ, "เผ็ด"');
  });
  it('rejects duplicate SKU in one file', () => {
    const rows = parseCsv(exp);
    rows.push([...rows[1]]);
    expect(() => parsePosExport(toCsv(rows))).toThrow(/SKU .+ ซ้ำในไฟล์ \(บรรทัด \d+\)/);
  });
});

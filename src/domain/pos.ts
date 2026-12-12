import type { PosRow, Product, Satang, ShopState } from './types.js';
import { fail, mutation, roundQty, toSatang } from './util.js';
import { nowIso, uid } from './runtime.js';
import { parseCsv, toCsv } from './csv.js';

/** The 21 LOY POS import-template headers, with the shop location filled in. */
export function posColumns(location: string): string[] {
  const l = `[${location}]`;
  return ['Handle', 'SKU', 'Name', 'Category', 'Description', 'Sold by weight',
    'Option 1 name', 'Option 1 value', 'Option 2 name', 'Option 2 value', 'Option 3 name', 'Option 3 value',
    'Cost', 'Barcode', 'SKU of included item', 'Quantity of included item', 'Track stock',
    `Available for sale ${l}`, `Price ${l}`, `In stock ${l}`, `Low stock ${l}`];
}

export interface PosParsed {
  location: string; header: string[];
  rows: { sku: string; handle: string; name: string; category: string; cost: Satang;
    tracked: boolean; inStock: number; raw: PosRow }[];
}

export function parsePosExport(text: string): PosParsed {
  const table = parseCsv(text);
  const header = table[0] ?? [];
  for (const need of ['Handle', 'SKU', 'Name', 'Category', 'Cost', 'Track stock'])
    if (!header.includes(need)) fail(`ไฟล์ไม่ถูกต้อง: ไม่พบคอลัมน์ ${need}`);
  const stockCols = header.filter((h) => /^In stock \[.*\]$/.test(h));
  if (stockCols.length !== 1) fail('ไฟล์ไม่ถูกต้อง: ต้องมีคอลัมน์ In stock [สาขา] หนึ่งคอลัมน์');
  const stockCol = stockCols[0];
  const location = stockCol.slice('In stock ['.length, -1);
  const rows: PosParsed['rows'] = [];
  const seen = new Set<string>();
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const raw: PosRow = {};
    header.forEach((h, k) => { raw[h] = cells[k] ?? ''; });
    if (!raw['SKU'].trim()) return;
    if (seen.has(raw['SKU'].trim())) fail(`SKU ${raw['SKU'].trim()} ซ้ำในไฟล์ (บรรทัด ${line})`);
    seen.add(raw['SKU'].trim());
    const num = (col: string, v: string): number => {
      const s = v.trim().replace(/,/g, '');
      if (s === '') return 0;
      const n = Number(s);
      if (!Number.isFinite(n)) return fail(`บรรทัด ${line}: ค่า ${col} ไม่ใช่ตัวเลข ("${v}")`);
      return n;
    };
    rows.push({
      sku: raw['SKU'].trim(), handle: raw['Handle'], name: raw['Name'], category: raw['Category'],
      cost: toSatang(num('Cost', raw['Cost'])), tracked: raw['Track stock'] === 'Y',
      inStock: num(stockCol, raw[stockCol]), raw,
    });
  });
  return { location, header, rows };
}

interface ImportInput { date: string; parsed: PosParsed; fileName: string }

const applyOp = mutation<ImportInput, string>((state, { date, parsed, fileName }, actor) => {
  const round = state.rounds[date];
  if (!round) return fail('ยังไม่มีรอบนี้');
  if (state.location && state.location !== parsed.location)
    fail(`ไฟล์นี้เป็นของสาขา ${parsed.location} ไม่ตรงกับร้าน ${state.location}`);
  const products: Product[] = state.products.map((p) => ({ ...p }));
  const inFile = new Set<string>();
  for (const r of parsed.rows) {
    inFile.add(r.sku);
    const ex = products.find((p) => p.sku === r.sku);
    if (ex) Object.assign(ex, { handle: r.handle, name: r.name, category: r.category, cost: r.cost, tracked: r.tracked, posRow: r.raw });
    else products.push({ id: uid('p', 7), sku: r.sku, handle: r.handle, name: r.name, category: r.category,
      cost: r.cost, tracked: r.tracked, posRow: r.raw, goal: 0, posUnit: '', buyUnit: '', ratio: 1,
      defaultVendorId: null, active: true });
  }
  for (const p of products) if (!inFile.has(p.sku)) p.tracked = false;
  const bySku = new Map(products.map((p) => [p.sku, p]));
  const rows = parsed.rows
    .map((r) => ({ p: bySku.get(r.sku)!, r }))
    .filter(({ p }) => p.tracked && p.active)
    .map(({ p, r }) => ({ productId: p.id, left: roundQty(r.inStock) }));
  return {
    ...state, location: state.location || parsed.location, products,
    rounds: { ...state.rounds, [date]: {
      ...round,
      posImport: { fileName, location: parsed.location, importedAt: nowIso(), by: actor, rows },
      openingStale: round.opening ? true : round.openingStale,
    } },
  };
});

export const applyPosImport = (state: ShopState, date: string, parsed: PosParsed, fileName: string, actor: string): ShopState =>
  applyOp(state, { date, parsed, fileName }, actor);

export function buildOpeningCsv(state: ShopState, date: string): string {
  const round = state.rounds[date];
  if (!round) return fail('ยังไม่มีรอบนี้');
  if (!round.opening) return fail('ยังไม่ได้บันทึกยอดเปิดร้าน');
  if (round.openingStale) return fail('ยอดเปิดร้านเก่าแล้ว กรุณาบันทึกใหม่');
  const header = posColumns(state.location);
  const stockCol = `In stock [${state.location}]`;
  const out: string[][] = [header];
  for (const o of round.opening.rows) {
    const p = state.products.find((x) => x.id === o.productId);
    if (!p) continue;
    const src: PosRow = { ...p.posRow, Name: p.name, [stockCol]: o.qty.toFixed(3) };
    out.push(header.map((h) => src[h] ?? ''));
  }
  return toCsv(out);
}

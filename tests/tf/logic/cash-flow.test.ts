/** Daily money in/out by fund kind for the overview's "เงินเข้าและเงินออก" card. */
import { describe, it, expect } from 'vitest';
import { emptyShop } from '../../../src/domain/empty.js';
import { cashFlow, bangkokDate } from '../../../src/domain/dashboard.js';
import { demoShop } from '../../../src/domain/demo.js';
import { validate } from '../../../src/domain/validate.js';
import { FUND_KINDS } from '../../../src/domain/funds.js';
import { createRound, saveBill } from '../../../src/domain/rounds.js';
import type { FundChange, FundId, FundKind, Product, ShopState } from '../../../src/domain/types.js';

const row = (fundId: FundId, kind: FundKind, delta: number, at: string, extra: Partial<FundChange> = {}): FundChange =>
  ({ fundId, from: 100_000, to: 100_000 + delta, reason: `r-${kind}`, at, by: 'u', requestId: null, kind, ...extra });
const shop = (history: FundChange[]): ShopState => ({ ...emptyShop(), fundHistory: history });
// 00:30 น. เวลาไทย = 17:30Z ของวันก่อน
const th = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}:00+07:00`).toISOString();

describe('cashFlow', () => {
  it('TC-071 | ช่วง 7 วันมีครบทุกวันแม้ไม่มีรายการ', () => {
    const f = cashFlow(emptyShop(), { end: '2026-11-26', days: 7 });
    expect(f.from).toBe('2026-11-20');
    expect(f.to).toBe('2026-11-26');
    expect(f.days.map((d) => d.date)).toEqual(['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26']);
    expect(f.totals).toEqual({ inTotal: 0, outTotal: 0, net: 0, byKind: { topup: 0, storefront: 0, bill: 0, other: 0 } });
    expect(f.entries).toEqual([]);
  });

  it('TC-072 | รวมตามแท็ก ตัวเลขสรุป และกรองกอง', () => {
    const s = shop([
      row('working', 'topup', 4200, th('2026-11-20')),
      row('capital', 'other', -740, th('2026-11-22')),
      row('working', 'storefront', 1600, th('2026-11-26', '20:00')),
      row('working', 'bill', -1915, th('2026-11-26', '10:00')),
    ]);
    const f = cashFlow(s, { end: '2026-11-26', days: 7 });
    expect(f.totals).toEqual({ inTotal: 5800, outTotal: 2655, net: 3145, byKind: { topup: 4200, storefront: 1600, bill: 1915, other: 740 } });
    expect(f.days.at(-1)).toMatchObject({ inTotal: 1600, outTotal: 1915 });
    expect(f.days[2]).toMatchObject({ date: '2026-11-22', outTotal: 740, byKind: { other: 740 } });
    expect(f.entries.map((e) => e.kind)).toEqual(['storefront', 'bill', 'other', 'topup']);
    expect(f.entries[1]).toMatchObject({ date: '2026-11-26', fundId: 'working', amount: -1915, title: 'r-bill' });
    expect(cashFlow(s, { end: '2026-11-26', days: 7, fundId: 'capital' }).totals).toMatchObject({ inTotal: 0, outTotal: 740 });
    expect(cashFlow(s, { end: '2026-11-25', days: 7 }).totals.inTotal).toBe(4200);
    expect(cashFlow(s, { end: '2026-11-26', days: 6 }).totals.inTotal).toBe(1600);
  });

  it('TC-073 | ตัดวันตามเวลาไทย', () => {
    expect(bangkokDate('2026-11-24T17:30:00.000Z')).toBe('2026-11-25');
    expect(bangkokDate('2026-11-24T16:59:59.000Z')).toBe('2026-11-24');
    const f = cashFlow(shop([row('working', 'storefront', 500, th('2026-11-25', '00:30'))]), { end: '2026-11-25', days: 2 });
    expect(f.days.map((d) => d.inTotal)).toEqual([0, 500]);
  });

  it('TC-074 | เงินคืนบิลลดยอดจ่ายตามบิล ไม่นับเป็นเงินเข้า', () => {
    const s = shop([row('working', 'bill', -1000, th('2026-11-25')), row('working', 'bill', 300, th('2026-11-26'))]);
    const f = cashFlow(s, { end: '2026-11-26', days: 7 });
    expect(f.totals.byKind.bill).toBe(700);
    expect(f.totals.inTotal).toBe(0);
    expect(f.totals.net).toBe(-700);
    expect(f.days.at(-1)!.byKind.bill).toBe(-300);
    expect(f.entries[0].amount).toBe(300);
  });

  it('TC-076 | ข้อมูลจำลองมีเงินเข้าออกครบ 4 แท็กใน 21 วัน และยอดต่อกันถูกต้อง', () => {
    const s = demoShop();
    validate(s);
    const f = cashFlow(s, { end: '2026-11-25', days: 21 });
    for (const k of FUND_KINDS) expect(f.totals.byKind[k]).toBeGreaterThan(0);
    expect(f.days.filter((d) => d.inTotal > 0).length).toBeGreaterThanOrEqual(15);
    // ยอดตั้งต้นลงวัน 2026-10-20 นอกช่วง 21 วัน
    expect(cashFlow(s, { end: '2026-10-20', days: 1 }).totals.inTotal).toBeGreaterThan(0);
    for (const fund of s.funds) {
      const h = s.fundHistory.filter((x) => x.fundId === fund.id);
      h.slice(1).forEach((x, i) => expect(x.from).toBe(h[i].to));
      expect(h.at(-1)!.to).toBe(fund.balance);
    }
  });

  it('TC-075 | ชื่อรายการบิลใช้ร้านและเลขบิล ถ้าหารายการซื้อไม่เจอใช้เหตุผล', () => {
    const D = '2026-11-26';
    const prod: Product = { id: 'A', sku: 'A', handle: 'A', name: 'PA', category: '', cost: 0, tracked: true, posRow: {}, goal: 0,
      posUnit: 'u', buyUnit: 'b', ratio: 1, defaultVendorId: null, active: true };
    let s = createRound({ ...emptyShop(), vendors: [{ id: 'v1', name: 'ตลาดสด' }], products: [prod] }, { date: D }, 'u');
    const at = th(D);
    s = { ...s, fundHistory: [] };
    const pay = (billNo?: string) => saveBill(s, { date: D, vendorId: 'v1', fundId: 'working', billNo, lines: [{ productId: 'A', qty: 1, amount: 1915 }] }, 'u');
    const title = (t: ShopState) => cashFlow({ ...t, fundHistory: t.fundHistory.map((h) => ({ ...h, at })) }, { end: D, days: 1 }).entries[0].title;
    expect(title(pay('GT-155'))).toBe('ตลาดสด · บิล GT-155');
    expect(title(pay())).toBe('ตลาดสด');
    const gone = pay('GT-155');
    expect(title({ ...gone, rounds: { [D]: { ...gone.rounds[D], purchases: [] } } })).toBe(gone.fundHistory[0].reason);
  });
});

import { describe, expect, it } from 'vitest';
import { haversineKm, orderStops, planRoute, planTrip, roundStops, type RoundStop } from '../../src/domain/route.js';
import { emptyShop } from '../../src/domain/empty.js';
import type { Geo, Product, Round, ShopState } from '../../src/domain/types.js';

const BKK: Geo = { lat: 13.7563, lng: 100.5018 };
const CNX: Geo = { lat: 18.7883, lng: 98.9853 };

/** Exact best total over every visiting order (test oracle). */
function bruteForce(start: Geo, stops: { id: string; geo: Geo }[], returnToStart: boolean): number {
  let best = Infinity;
  const perm = (rest: typeof stops, at: Geo, acc: number) => {
    if (acc >= best) return;
    if (!rest.length) {
      best = Math.min(best, acc + (returnToStart ? haversineKm(at, start) : 0));
      return;
    }
    rest.forEach((s, i) => perm([...rest.slice(0, i), ...rest.slice(i + 1)], s.geo, acc + haversineKm(at, s.geo)));
  };
  perm(stops, start, 0);
  return best;
}
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('haversineKm', () => {
  it('Bangkok → Chiang Mai ≈ 581.5 km; same point → 0', () => {
    expect(Math.abs(haversineKm(BKK, CNX) - 581.5)).toBeLessThan(1);
    expect(haversineKm(BKK, BKK)).toBe(0);
  });
});

describe('planRoute', () => {
  it('0 stops', () => {
    expect(planRoute(BKK, [], { returnToStart: true })).toEqual({ order: [], legsKm: [], totalKm: 0 });
  });
  it('1 stop, return: there and back', () => {
    const r = planRoute(BKK, [{ id: 'a', geo: CNX }], { returnToStart: true });
    expect(r.order).toEqual(['a']);
    expect(r.legsKm).toHaveLength(2);
    expect(r.totalKm).toBeCloseTo(2 * haversineKm(BKK, CNX), 6);
  });
  it('1 stop, no return: one leg', () => {
    const r = planRoute(BKK, [{ id: 'a', geo: CNX }], { returnToStart: false });
    expect(r.legsKm).toHaveLength(1);
    expect(r.totalKm).toBeCloseTo(haversineKm(BKK, CNX), 6);
  });
  it('collinear stops are visited in line', () => {
    const stops = [
      { id: 's3', geo: { lat: 0, lng: 3 } },
      { id: 's1', geo: { lat: 0, lng: 1 } },
      { id: 's2', geo: { lat: 0, lng: 2 } },
    ];
    expect(planRoute({ lat: 0, lng: 0 }, stops, { returnToStart: false }).order).toEqual(['s1', 's2', 's3']);
  });
  it('2-opt removes a crossing: result is optimal', () => {
    const start = { lat: 0, lng: 0 };
    const stops = [
      { id: 'A', geo: { lat: 0, lng: 1 } },
      { id: 'B', geo: { lat: 1, lng: 1.05 } },
      { id: 'C', geo: { lat: 1, lng: 0 } },
      { id: 'D', geo: { lat: 0.5, lng: 2 } },
    ];
    for (const returnToStart of [true, false]) {
      const r = planRoute(start, stops, { returnToStart });
      expect(r.totalKm).toBeLessThanOrEqual(bruteForce(start, stops, returnToStart) + 1e-9);
    }
  });
  it('legs add up to the total and match the order', () => {
    const stops = [
      { id: 'a', geo: { lat: 13.8, lng: 100.6 } },
      { id: 'b', geo: { lat: 13.7, lng: 100.5 } },
    ];
    const r = planRoute(BKK, stops, { returnToStart: true });
    expect(r.legsKm).toHaveLength(3);
    expect(r.legsKm.reduce((a, b) => a + b, 0)).toBeCloseTo(r.totalKm, 9);
    const g = (id: string) => stops.find((s) => s.id === id)!.geo;
    expect(r.legsKm[0]).toBeCloseTo(haversineKm(BKK, g(r.order[0])), 9);
  });
  it('deterministic ties: smaller id first', () => {
    const p = { lat: 13.8, lng: 100.6 };
    expect(planRoute(BKK, [{ id: 'b', geo: p }, { id: 'a', geo: p }], { returnToStart: false }).order).toEqual(['a', 'b']);
    expect(planRoute(BKK, [{ id: 'b', geo: p }, { id: 'a', geo: p }], { returnToStart: true }).order).toEqual(['a', 'b']);
  });
  it('matches brute force on random 6-stop sets', () => {
    const r = rng(42);
    for (let c = 0; c < 20; c++) {
      const start = { lat: 13.6 + r() * 0.4, lng: 100.3 + r() * 0.5 };
      const stops = Array.from({ length: 6 }, (_, i) => ({
        id: `s${i}`,
        geo: { lat: 13.6 + r() * 0.4, lng: 100.3 + r() * 0.5 },
      }));
      for (const returnToStart of [true, false]) {
        const got = planRoute(start, stops, { returnToStart });
        expect(got.order.slice().sort()).toEqual(stops.map((s) => s.id).sort());
        expect(got.totalKm).toBeLessThanOrEqual(bruteForce(start, stops, returnToStart) * 1.0001);
      }
    }
  });
  it('handles many stops (heuristic path) visiting each once', () => {
    const r = rng(7);
    const stops = Array.from({ length: 25 }, (_, i) => ({ id: `s${i}`, geo: { lat: 13 + r(), lng: 100 + r() } }));
    const got = planRoute(BKK, stops, { returnToStart: true });
    expect(new Set(got.order).size).toBe(25);
    expect(got.legsKm).toHaveLength(26);
  });
});

describe('roundStops', () => {
  const prod = (id: string, vendor: string | null, goal: number): Product => ({
    id, sku: id, handle: id, name: `P${id}`, category: 'c', cost: 0, tracked: true, posRow: {}, goal,
    posUnit: 'ชิ้น', buyUnit: 'ชิ้น', ratio: 1, defaultVendorId: vendor, active: true,
  });
  const round = (rows: { productId: string; left: number }[] | null): Round => ({
    date: '2026-12-07', createdAt: '', createdBy: '', plan: {}, planSaved: null, checks: {}, purchases: [],
    overrides: {}, opening: null, openingStale: false, exports: [],
    posImport: rows && { fileName: 'f.csv', location: '', importedAt: '', by: '', rows },
  });
  const state = (): ShopState => ({
    ...emptyShop(),
    vendors: [{ id: 'v1', name: 'Makro', geo: { lat: 13.8, lng: 100.5 } }, { id: 'v2', name: 'ตลาด' }],
    products: [prod('A', 'v1', 10), prod('B', 'v2', 5), prod('C', null, 2), prod('D', 'v1', 0)],
  });

  it('groups planned items by default vendor', () => {
    const r = round(['A', 'B', 'C', 'D'].map((productId) => ({ productId, left: 0 })));
    const stops = roundStops(state(), r);
    expect(stops).toHaveLength(3);
    expect(stops[0]).toEqual({
      vendorId: 'v1', name: 'Makro', geo: { lat: 13.8, lng: 100.5 },
      items: [{ productId: 'A', name: 'PA', qty: 10, unit: 'ชิ้น' }],
    });
    expect(stops[1]).toMatchObject({ vendorId: 'v2', name: 'ตลาด', geo: null });
    expect(stops[2]).toMatchObject({ vendorId: null, name: 'ยังไม่ระบุร้าน', geo: null, items: [{ productId: 'C', qty: 2 }] });
  });
  it('uses the saved plan quantity', () => {
    const r = { ...round([{ productId: 'A', left: 0 }]), plan: { A: 3 } };
    expect(roundStops(state(), r)[0].items[0].qty).toBe(3);
    expect(roundStops(state(), { ...r, plan: { A: 0 } })).toEqual([]);
  });
  it('uses the planned vendor, then the last bill', () => {
    const r: Round = {
      ...round(['B', 'C'].map((productId) => ({ productId, left: 0 }))),
      planVendor: { B: 'v1' },
      purchases: [{ id: 'pu', productId: 'C', vendorId: 'v2', qty: 1, amount: 1, evidenceId: null, evidenceName: null,
        requestId: null, at: '2026-12-07T01:00:00.000Z', by: 'u' }],
    };
    // the bill history is read from the document, where the round lives
    const stops = roundStops({ ...state(), rounds: { [r.date]: r } }, r);
    expect(stops.map((x) => [x.vendorId, x.items.map((i) => i.productId)])).toEqual([['v1', ['B']], ['v2', ['C']]]);
  });
  it('no POS import → no stops', () => {
    expect(roundStops(state(), round(null))).toEqual([]);
  });
});

describe('TC-066 | orderStops', () => {
  const stop = (vendorId: string | null, geo: Geo | null): RoundStop => ({ vendorId, name: vendorId ?? 'none', geo, items: [] });
  it('located stops in trip order, then unlocated vendors, then the unassigned group', () => {
    const stops = [
      stop(null, null),
      stop('far', { lat: 0, lng: 2 }),
      stop('nogeo', null),
      stop('near', { lat: 0, lng: 1 }),
    ];
    const got = orderStops({ lat: 0, lng: 0 }, stops, false);
    expect(got.map((s) => s.vendorId)).toEqual(['near', 'far', 'nogeo', null]);
  });
  it('keeps every stop exactly once; empty in, empty out', () => {
    expect(orderStops(null, [], true)).toEqual([]);
    const stops = [stop('a', null), stop('b', null)];
    expect(orderStops(null, stops, true).map((s) => s.vendorId)).toEqual(['a', 'b']);
  });
});

describe('planTrip', () => {
  const line = [
    { id: 'a', geo: { lat: 0, lng: 0 } },
    { id: 'c', geo: { lat: 0, lng: 2 } },
    { id: 'm', geo: { lat: 0, lng: 1 } },
  ];
  it('no stops → null', () => {
    expect(planTrip(BKK, [], { returnToStart: true })).toBeNull();
    expect(planTrip(null, [], { returnToStart: true })).toBeNull();
  });
  it('with home: same as planRoute from home', () => {
    const t = planTrip({ lat: 0, lng: -1 }, line, { returnToStart: true })!;
    const r = planRoute({ lat: 0, lng: -1 }, line, { returnToStart: true });
    expect(t).toEqual({ start: { lat: 0, lng: -1 }, fromHome: true, returning: true, ...r });
  });
  it('no home: starts at the stop nearest the centroid, one way, first leg 0', () => {
    const t = planTrip(null, line, { returnToStart: true })!;
    expect(t.fromHome).toBe(false);
    expect(t.returning).toBe(false);
    expect(t.start).toEqual({ lat: 0, lng: 1 });
    expect(t.order).toEqual(['m', 'a', 'c']);
    expect(t.legsKm[0]).toBe(0);
    expect(t.legsKm).toHaveLength(3);
    expect(t.totalKm).toBeCloseTo(haversineKm(line[2].geo, line[0].geo) + haversineKm(line[0].geo, line[1].geo), 9);
  });
});

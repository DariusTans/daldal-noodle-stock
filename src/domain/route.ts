import type { Geo } from './geo.js';
import { lastBills, planQty, plannedVendor } from './rounds.js';
import type { Round, ShopState } from './types.js';

const R_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle (straight-line) distance in km. */
export function haversineKm(a: Geo, b: Geo): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface RouteStop { id: string; geo: Geo }
export interface PlannedRoute { order: string[]; legsKm: number[]; totalKm: number }

const EPS = 1e-9;
/** Up to this many stops the order is found exactly; above it, nearest-neighbour + 2-opt. */
const EXACT_MAX = 8;
const MAX_PASSES = 50;

/**
 * Order the stops for the shortest straight-line trip from `start`. `legsKm[i]` is the leg
 * arriving at `order[i]`; with `returnToStart`, one extra final leg back to `start`.
 * Deterministic: ties go to the smaller id.
 */
export function planRoute(start: Geo, stops: RouteStop[], opts: { returnToStart: boolean }): PlannedRoute {
  const sorted = [...stops].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seq = sorted.length <= EXACT_MAX ? exact(start, sorted, opts.returnToStart) : heuristic(start, sorted, opts.returnToStart);
  const legsKm: number[] = [];
  let at = start;
  for (const s of seq) {
    legsKm.push(haversineKm(at, s.geo));
    at = s.geo;
  }
  if (opts.returnToStart && seq.length) legsKm.push(haversineKm(at, start));
  return { order: seq.map((s) => s.id), legsKm, totalKm: legsKm.reduce((a, b) => a + b, 0) };
}

function pathKm(start: Geo, seq: RouteStop[], back: boolean): number {
  let km = 0;
  let at = start;
  for (const s of seq) {
    km += haversineKm(at, s.geo);
    at = s.geo;
  }
  return back && seq.length ? km + haversineKm(at, start) : km;
}

/** Branch-and-bound over permutations, visited in id order so the first best wins ties. */
function exact(start: Geo, stops: RouteStop[], back: boolean): RouteStop[] {
  let best = Infinity;
  let bestSeq: RouteStop[] = [];
  const used = new Array<boolean>(stops.length).fill(false);
  const cur: RouteStop[] = [];
  const go = (at: Geo, acc: number) => {
    if (acc >= best - EPS) return;
    if (cur.length === stops.length) {
      const total = back && cur.length ? acc + haversineKm(at, start) : acc;
      if (total < best - EPS) {
        best = total;
        bestSeq = [...cur];
      }
      return;
    }
    for (let i = 0; i < stops.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      cur.push(stops[i]);
      go(stops[i].geo, acc + haversineKm(at, stops[i].geo));
      cur.pop();
      used[i] = false;
    }
  };
  go(start, 0);
  return bestSeq;
}

function heuristic(start: Geo, stops: RouteStop[], back: boolean): RouteStop[] {
  // nearest neighbour (stops are id-sorted, strict < keeps the smaller id on ties)
  const left = [...stops];
  const seq: RouteStop[] = [];
  let at = start;
  while (left.length) {
    let bi = 0;
    let bd = Infinity;
    left.forEach((s, i) => {
      const d = haversineKm(at, s.geo);
      if (d < bd - EPS) {
        bd = d;
        bi = i;
      }
    });
    const [next] = left.splice(bi, 1);
    seq.push(next);
    at = next.geo;
  }
  // 2-opt: reverse seq[i..j] while it shortens the trip
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let improved = false;
    let cur = pathKm(start, seq, back);
    for (let i = 0; i < seq.length - 1; i++) {
      for (let j = i + 1; j < seq.length; j++) {
        const cand = [...seq.slice(0, i), ...seq.slice(i, j + 1).reverse(), ...seq.slice(j + 1)];
        const km = pathKm(start, cand, back);
        if (km < cur - EPS) {
          seq.splice(0, seq.length, ...cand);
          cur = km;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return seq;
}

export interface RoundStop {
  vendorId: string | null;
  name: string;
  geo: Geo | null;
  items: { productId: string; name: string; qty: number; unit: string }[];
}
export const NO_VENDOR_NAME = 'ยังไม่ระบุร้าน';

/**
 * Where this round's shopping happens: planned items (plan qty > 0) grouped by the product's
 * default vendor, in first-appearance order of the POS rows. Products without a default vendor
 * form one `vendorId: null` group.
 */
export function roundStops(s: ShopState, round: Round): RoundStop[] {
  const products = new Map(s.products.map((p) => [p.id, p]));
  const vendors = new Map(s.vendors.map((v) => [v.id, v]));
  const groups = new Map<string, RoundStop>();
  const bills = lastBills(s);
  for (const row of round.posImport?.rows ?? []) {
    const p = products.get(row.productId);
    if (!p) continue;
    const qty = planQty(round, p, row.left);
    if (qty <= 0) continue;
    const vid = plannedVendor(s, round, p.id, bills)?.vendorId;
    const v = vid ? vendors.get(vid) : undefined;
    const key = v?.id ?? '';
    let g = groups.get(key);
    if (!g) {
      g = { vendorId: v?.id ?? null, name: v?.name ?? NO_VENDOR_NAME, geo: v?.geo ?? null, items: [] };
      groups.set(key, g);
    }
    g.items.push({ productId: p.id, name: p.name, qty, unit: p.posUnit });
  }
  return [...groups.values()];
}

/**
 * The round's stops in shopping order: vendors with a location in `planTrip` order, then
 * vendors without one (as given), then the unassigned group last.
 */
export function orderStops(home: Geo | null, stops: RoundStop[], returnToStart: boolean): RoundStop[] {
  const located = stops.filter((s) => s.vendorId && s.geo);
  const trip = planTrip(home, located.map((s) => ({ id: s.vendorId!, geo: s.geo! })), { returnToStart });
  const byId = new Map(located.map((s) => [s.vendorId!, s]));
  return [
    ...(trip?.order ?? []).map((id) => byId.get(id)!),
    ...stops.filter((s) => s.vendorId && !s.geo),
    ...stops.filter((s) => !s.vendorId),
  ];
}

export interface Trip extends PlannedRoute {
  /** Where the trip starts: our shop, or (no home set) the first stop. */
  start: Geo;
  fromHome: boolean;
  returning: boolean;
}

/**
 * The shopping trip for located stops. With `home`: `planRoute` from home. Without it: start at
 * the stop nearest the centroid of all stops (ties → smaller id), route the rest one way from
 * there; that first stop's leg is 0. No stops → null.
 */
export function planTrip(home: Geo | null, stops: RouteStop[], opts: { returnToStart: boolean }): Trip | null {
  if (!stops.length) return null;
  if (home) return { start: home, fromHome: true, returning: opts.returnToStart, ...planRoute(home, stops, opts) };
  const c = {
    lat: stops.reduce((n, s) => n + s.geo.lat, 0) / stops.length,
    lng: stops.reduce((n, s) => n + s.geo.lng, 0) / stops.length,
  };
  let first = stops[0];
  let best = Infinity;
  for (const s of stops) {
    const d = haversineKm(c, s.geo);
    if (d < best - EPS || (Math.abs(d - best) <= EPS && s.id < first.id)) {
      best = d;
      first = s;
    }
  }
  const rest = planRoute(first.geo, stops.filter((s) => s !== first), { returnToStart: false });
  return {
    start: first.geo,
    fromHome: false,
    returning: false,
    order: [first.id, ...rest.order],
    legsKm: [0, ...rest.legsKm],
    totalKm: rest.totalKm,
  };
}

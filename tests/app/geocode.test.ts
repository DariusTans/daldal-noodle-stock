import { describe, expect, it } from 'vitest';
import { createGeocoder } from '../../src/app/lib/geocode';

const HOME = { lat: 13.816, lng: 100.56 };
const result = (name: string, lat: number, lon: number) => ({
  name, display_name: `${name}, ลาดพร้าว, กรุงเทพมหานคร, ประเทศไทย`, lat: String(lat), lon: String(lon),
});
function fakeFetch(respond: (url: string) => { status: number; body?: unknown } | Error) {
  const calls: string[] = [];
  const fetch = (async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    const r = respond(url);
    if (r instanceof Error) throw r;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body } as Response;
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}
function clock() {
  let t = 10_000;
  return { now: () => t, tick: (ms: number) => (t += ms) };
}

describe('geocoder', () => {
  it('sends a Thai, Thailand-only jsonv2 search with a viewbox around near', async () => {
    const f = fakeFetch(() => ({ status: 200, body: [result('Big C', 13.82, 100.57)] }));
    await createGeocoder({ fetch: f.fetch, now: clock().now }).search('Big C', HOME);
    const u = f.calls[0];
    expect(u.startsWith('https://nominatim.openstreetmap.org/search?')).toBe(true);
    for (const part of ['format=jsonv2', 'q=Big%20C', 'countrycodes=th', 'limit=8', 'accept-language=th']) expect(u).toContain(part);
    const vb = new URL(u).searchParams.get('viewbox')!.split(',').map(Number);
    expect(vb[0]).toBeCloseTo(100.56 - 0.27, 6);
    expect(vb[1]).toBeCloseTo(13.816 + 0.27, 6);
    expect(vb[2]).toBeCloseTo(100.56 + 0.27, 6);
    expect(vb[3]).toBeCloseTo(13.816 - 0.27, 6);
    expect(u).not.toContain('bounded');
  });
  it('no near: no viewbox and km is null', async () => {
    const f = fakeFetch(() => ({ status: 200, body: [result('Big C', 13.82, 100.57)] }));
    const r = await createGeocoder({ fetch: f.fetch, now: clock().now }).search('Big C', null);
    expect(f.calls[0]).not.toContain('viewbox');
    expect(r).toEqual({
      ok: true,
      places: [{ name: 'Big C', detail: 'ลาดพร้าว, กรุงเทพมหานคร, ประเทศไทย', geo: { lat: 13.82, lng: 100.57 }, km: null }],
    });
  });
  it('sorts by distance from near and fills km', async () => {
    const f = fakeFetch(() => ({
      status: 200,
      body: [result('far', 14.5, 100.56), result('near', 13.82, 100.56), { display_name: 'ไม่มีชื่อ, ที่ไหน', lat: '13.9', lon: '100.56' }],
    }));
    const r = await createGeocoder({ fetch: f.fetch, now: clock().now }).search('x', HOME);
    if (!r.ok) throw new Error(r.message);
    expect(r.places.map((p) => p.name)).toEqual(['near', 'ไม่มีชื่อ', 'far']);
    expect(r.places[2].detail).toBe('ลาดพร้าว, กรุงเทพมหานคร, ประเทศไทย');
    expect(r.places[0].km).toBeGreaterThan(0.3);
    expect(r.places[0].km).toBeLessThan(0.6);
  });
  it('caches: the same query is fetched once', async () => {
    const c = clock();
    const f = fakeFetch(() => ({ status: 200, body: [result('Big C', 13.82, 100.57)] }));
    const g = createGeocoder({ fetch: f.fetch, now: c.now });
    const a = await g.search('Big C', HOME);
    c.tick(100);
    const b = await g.search(' Big C ', HOME);
    expect(f.calls).toHaveLength(1);
    expect(b).toEqual(a);
  });
  it('throttles: a second query within 1 s is refused without fetching', async () => {
    const c = clock();
    const f = fakeFetch(() => ({ status: 200, body: [result('Big C', 13.82, 100.57)] }));
    const g = createGeocoder({ fetch: f.fetch, now: c.now });
    await g.search('a', HOME);
    c.tick(999);
    expect(await g.search('b', HOME)).toEqual({ ok: false, message: 'รอสักครู่แล้วค้นใหม่' });
    expect(f.calls).toHaveLength(1);
    c.tick(1);
    expect((await g.search('b', HOME)).ok).toBe(true);
    expect(f.calls).toHaveLength(2);
  });
  it('nothing found', async () => {
    const f = fakeFetch(() => ({ status: 200, body: [] }));
    expect(await createGeocoder({ fetch: f.fetch, now: clock().now }).search('zzz', null)).toEqual({
      ok: false,
      message: 'ไม่พบ ลองชื่ออื่น หรือลากหมุดเอง',
    });
  });
  it('network errors, 429, 500 and bad bodies become a message, never a throw', async () => {
    const fail = { ok: false, message: 'ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง' };
    for (const r of [new Error('offline'), { status: 429 }, { status: 500 }, { status: 200, body: { error: 'x' } }]) {
      const f = fakeFetch(() => r);
      expect(await createGeocoder({ fetch: f.fetch, now: clock().now }).search('x', null)).toEqual(fail);
    }
  });
  it('a failed search is not cached', async () => {
    const c = clock();
    let status = 500;
    const f = fakeFetch(() => ({ status, body: [result('Big C', 13.82, 100.57)] }));
    const g = createGeocoder({ fetch: f.fetch, now: c.now });
    expect((await g.search('x', null)).ok).toBe(false);
    status = 200;
    c.tick(1000);
    expect((await g.search('x', null)).ok).toBe(true);
    expect(f.calls).toHaveLength(2);
  });
  it('blank query: no fetch', async () => {
    const f = fakeFetch(() => ({ status: 200, body: [] }));
    expect((await createGeocoder({ fetch: f.fetch, now: clock().now }).search('   ', null)).ok).toBe(false);
    expect(f.calls).toHaveLength(0);
  });
});

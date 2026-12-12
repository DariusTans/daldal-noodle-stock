import { describe, expect, it } from 'vitest';
import { formatGeo, geoErrorMessage, googleDirectionsUrl, parseLatLng } from '../../src/app/lib/geo';

const ok = (lat: number, lng: number) => ({ ok: true, geo: { lat, lng } });

describe('parseLatLng', () => {
  it('plain pairs', () => {
    expect(parseLatLng('13.81, 100.56')).toEqual(ok(13.81, 100.56));
    expect(parseLatLng('13.81 100.56')).toEqual(ok(13.81, 100.56));
    expect(parseLatLng(' 13.81 ,100.56 ')).toEqual(ok(13.81, 100.56));
    expect(parseLatLng('13.812345678, 100.5612345')).toEqual(ok(13.812346, 100.561235));
    expect(parseLatLng('-33.86, 151.2')).toEqual(ok(-33.86, 151.2));
  });
  it('Google Maps @lat,lng', () => {
    expect(parseLatLng('https://www.google.com/maps/place/X/@13.8123,100.5612,17z/data=!4m6')).toEqual(ok(13.8123, 100.5612));
  });
  it('Google Maps q= and ll=', () => {
    expect(parseLatLng('https://www.google.com/maps?q=13.81,100.56')).toEqual(ok(13.81, 100.56));
    expect(parseLatLng('https://maps.google.com/?ll=13.81,100.56&z=15')).toEqual(ok(13.81, 100.56));
  });
  it('Google Maps !3d!4d wins over @', () => {
    expect(parseLatLng('https://www.google.com/maps/place/X/@13.0,100.0,17z/data=!3m1!4b1!4m6!3m5!3d13.8123!4d100.5612')).toEqual(
      ok(13.8123, 100.5612),
    );
  });
  it('OpenStreetMap #map=z/lat/lng', () => {
    expect(parseLatLng('https://www.openstreetmap.org/#map=17/13.8123/100.5612')).toEqual(ok(13.8123, 100.5612));
  });
  it('short links are explained, not followed', () => {
    for (const t of ['https://maps.app.goo.gl/abc', 'https://goo.gl/maps/xyz']) {
      const r = parseLatLng(t);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toContain('ลิงก์ย่อ');
    }
  });
  it('rejects swapped or out-of-range pairs and junk', () => {
    expect(parseLatLng('100.56, 13.81')).toEqual({ ok: false, message: 'พิกัดไม่ถูกต้อง' });
    expect(parseLatLng('13.81, 200')).toEqual({ ok: false, message: 'พิกัดไม่ถูกต้อง' });
    for (const t of ['hello', '', '13.81', 'https://example.com/x']) expect(parseLatLng(t).ok).toBe(false);
  });
});

describe('googleDirectionsUrl', () => {
  const o = { lat: 13.8, lng: 100.5 };
  const pts = Array.from({ length: 12 }, (_, i) => ({ lat: 13 + i / 100, lng: 100 + i / 100 }));
  const s = (g: { lat: number; lng: number }) => `${g.lat},${g.lng}`;
  const params = (url: string) => new URL(url).searchParams;

  it('round trip: destination is the origin, all points are waypoints', () => {
    const { url, dropped } = googleDirectionsUrl(o, pts.slice(0, 3), { returnToStart: true });
    expect(url.startsWith('https://www.google.com/maps/dir/?api=1&origin=')).toBe(true);
    expect(url).toContain('%7C');
    const q = params(url);
    expect(q.get('origin')).toBe(s(o));
    expect(q.get('destination')).toBe(s(o));
    expect(q.get('waypoints')).toBe(pts.slice(0, 3).map(s).join('|'));
    expect(q.get('travelmode')).toBe('driving');
    expect(dropped).toBe(0);
  });
  it('one way: destination is the last point', () => {
    const q = params(googleDirectionsUrl(o, pts.slice(0, 3), { returnToStart: false }).url);
    expect(q.get('destination')).toBe(s(pts[2]));
    expect(q.get('waypoints')).toBe(pts.slice(0, 2).map(s).join('|'));
  });
  it('one way with a single point has no waypoints', () => {
    const q = params(googleDirectionsUrl(o, pts.slice(0, 1), { returnToStart: false }).url);
    expect(q.get('destination')).toBe(s(pts[0]));
    expect(q.has('waypoints')).toBe(false);
  });
  it('caps waypoints at 9 and reports the overflow', () => {
    const r = googleDirectionsUrl(o, pts, { returnToStart: true });
    expect(params(r.url).get('waypoints')!.split('|')).toHaveLength(9);
    expect(r.dropped).toBe(3);
    const w = googleDirectionsUrl(o, pts, { returnToStart: false });
    expect(params(w.url).get('waypoints')!.split('|')).toEqual(pts.slice(0, 9).map(s));
    expect(params(w.url).get('destination')).toBe(s(pts[9]));
    expect(w.dropped).toBe(2);
  });
});

describe('formatGeo / geoErrorMessage', () => {
  it('formats 6 decimals', () => {
    expect(formatGeo({ lat: 13.8123, lng: 100.5612 })).toBe('13.812300, 100.561200');
  });
  it('explains insecure origins and every error code', () => {
    expect(geoErrorMessage('insecure')).toContain('https');
    for (const c of ['denied', 'unavailable', 'timeout'] as const) expect(geoErrorMessage(c).length).toBeGreaterThan(5);
  });
});

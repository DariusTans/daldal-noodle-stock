/**
 * Place search through OpenStreetMap Nominatim, called straight from the browser.
 * Usage policy: searches only on an explicit action, at most 1 request per second, results
 * cached in memory so the same query is never re-sent; only the typed query (and a box around
 * our shop) leaves the device.
 */
import { haversineKm, isGeo, type Geo } from '@/domain';

export interface Place { name: string; detail: string; geo: Geo; km: number | null }
export type SearchResult = { ok: true; places: Place[] } | { ok: false; message: string };

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const MIN_GAP_MS = 1000;
/** ±0.27° ≈ 30 km around our shop: a preference, not a filter (no `bounded`). */
const VIEWBOX_DEG = 0.27;

export const MSG_NOT_FOUND = 'ไม่พบ ลองชื่ออื่น หรือลากหมุดเอง';
export const MSG_FAILED = 'ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง';
export const MSG_WAIT = 'รอสักครู่แล้วค้นใหม่';
export const MSG_EMPTY = 'พิมพ์ชื่อร้านหรือสถานที่ก่อนค้นหา';

interface RawResult { name?: unknown; display_name?: unknown; lat?: unknown; lon?: unknown }

function toPlace(r: RawResult, near: Geo | null): Place | null {
  const geo = { lat: Number(r.lat), lng: Number(r.lon) };
  if (!isGeo(geo)) return null;
  const parts = String(r.display_name ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const own = typeof r.name === 'string' ? r.name.trim() : '';
  const name = own || parts[0] || '';
  if (!name) return null;
  const detail = (parts[0] === name ? parts.slice(1) : parts).join(', ');
  return { name, detail, geo, km: near ? haversineKm(near, geo) : null };
}

export function createGeocoder(deps: { fetch?: typeof fetch; now?: () => number } = {}) {
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const now = deps.now ?? (() => Date.now());
  const cache = new Map<string, SearchResult>();
  let last = -Infinity;

  async function search(query: string, near: Geo | null): Promise<SearchResult> {
    const q = query.trim();
    if (!q) return { ok: false, message: MSG_EMPTY };
    const key = near ? `${q}|${near.lat.toFixed(3)},${near.lng.toFixed(3)}` : q;
    const hit = cache.get(key);
    if (hit) return hit;
    if (now() - last < MIN_GAP_MS) return { ok: false, message: MSG_WAIT };
    last = now();

    const params = [
      'format=jsonv2',
      `q=${encodeURIComponent(q)}`,
      'countrycodes=th',
      'limit=8',
      'accept-language=th',
    ];
    if (near) {
      const box = [near.lng - VIEWBOX_DEG, near.lat + VIEWBOX_DEG, near.lng + VIEWBOX_DEG, near.lat - VIEWBOX_DEG];
      params.push(`viewbox=${box.map((n) => n.toFixed(6)).join(',')}`);
    }
    let body: unknown;
    try {
      const res = await doFetch(`${ENDPOINT}?${params.join('&')}`, { headers: { Accept: 'application/json' } });
      if (!res.ok) return { ok: false, message: MSG_FAILED };
      body = await res.json();
    } catch {
      return { ok: false, message: MSG_FAILED };
    }
    if (!Array.isArray(body)) return { ok: false, message: MSG_FAILED };
    const places = body.flatMap((r: RawResult) => toPlace(r, near) ?? []);
    if (near) places.sort((a, b) => a.km! - b.km!);
    const result: SearchResult = places.length ? { ok: true, places } : { ok: false, message: MSG_NOT_FOUND };
    cache.set(key, result);
    return result;
  }

  return { search };
}

/** Shared instance for the UI, so the throttle and cache span every picker on the page. */
export const geocoder = createGeocoder();

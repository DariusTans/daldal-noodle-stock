import { isGeo, roundGeo, type Geo } from '@/domain';

export type ParsedGeo = { ok: true; geo: Geo } | { ok: false; message: string };

/** In priority order: the place pin (!3d!4d) beats the viewport centre (@). */
const PATTERNS: RegExp[] = [
  /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
  /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
  /[?&](?:q|ll)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
  /#map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/,
  /^(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)$/,
];
const SHORT_LINK = /(?:maps\.app\.goo\.gl|goo\.gl\/maps)/i;

/** Read a coordinate pair or a long Google Maps / OpenStreetMap link. */
export function parseLatLng(text: string): ParsedGeo {
  const t = text.trim();
  if (SHORT_LINK.test(t))
    return { ok: false, message: 'ลิงก์ย่อ (maps.app.goo.gl) อ่านพิกัดไม่ได้ เปิดลิงก์ในเบราว์เซอร์แล้วคัดลอกลิงก์ยาว หรือคัดลอกตัวเลขพิกัดมาวาง' };
  for (const re of PATTERNS) {
    const m = re.exec(t);
    if (!m) continue;
    const g = { lat: Number(m[1]), lng: Number(m[2]) };
    return isGeo(g) ? { ok: true, geo: roundGeo(g) } : { ok: false, message: 'พิกัดไม่ถูกต้อง' };
  }
  return { ok: false, message: 'อ่านพิกัดไม่ได้ วางตัวเลขแบบ 13.81, 100.56 หรือลิงก์ Google Maps แบบยาว' };
}

/** Google Maps accepts at most this many waypoints in a directions URL. */
export const MAX_WAYPOINTS = 9;
const pt = (g: Geo) => `${g.lat},${g.lng}`;

/**
 * A Google Maps directions link from `origin` through `points` in order. Points that do not fit
 * (more than 9 waypoints) are left off the end and counted in `dropped`.
 */
export function googleDirectionsUrl(origin: Geo, points: Geo[], opts: { returnToStart: boolean }): { url: string; dropped: number } {
  let destination: Geo;
  let waypoints: Geo[];
  let dropped: number;
  if (opts.returnToStart) {
    destination = origin;
    waypoints = points.slice(0, MAX_WAYPOINTS);
    dropped = points.length - waypoints.length;
  } else {
    const kept = points.slice(0, MAX_WAYPOINTS + 1);
    destination = kept.at(-1) ?? origin;
    waypoints = kept.slice(0, -1);
    dropped = points.length - kept.length;
  }
  const q = [`api=1`, `origin=${encodeURIComponent(pt(origin))}`, `destination=${encodeURIComponent(pt(destination))}`];
  if (waypoints.length) q.push(`waypoints=${encodeURIComponent(waypoints.map(pt).join('|'))}`);
  q.push('travelmode=driving');
  return { url: `https://www.google.com/maps/dir/?${q.join('&')}`, dropped };
}

export const formatGeo = (g: Geo): string => `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)}`;

export type GeoErrorCode = 'insecure' | 'denied' | 'unavailable' | 'timeout';
const GEO_ERRORS: Record<GeoErrorCode, string> = {
  insecure: 'ใช้ตำแหน่งได้เฉพาะเมื่อเปิดผ่าน https — ค้นชื่อร้าน แตะแผนที่ หรือวางพิกัดแทน',
  denied: 'ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง เปิดสิทธิ์ตำแหน่งของเว็บนี้ในการตั้งค่าเบราว์เซอร์ แล้วลองใหม่',
  unavailable: 'หาตำแหน่งไม่ได้ ลองเปิด GPS แล้วลองใหม่',
  timeout: 'หาตำแหน่งนานเกินไป ลองใหม่อีกครั้ง',
};
export const geoErrorMessage = (code: GeoErrorCode): string => GEO_ERRORS[code];

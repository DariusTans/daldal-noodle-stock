export interface Geo { lat: number; lng: number }

/** A WGS84 point with finite lat ∈ [-90, 90] and lng ∈ [-180, 180]. */
export function isGeo(x: unknown): x is Geo {
  if (!x || typeof x !== 'object') return false;
  const { lat, lng } = x as Record<string, unknown>;
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;
/** Round to 6 decimals (~10 cm). */
export const roundGeo = (g: Geo): Geo => ({ lat: r6(g.lat), lng: r6(g.lng) });

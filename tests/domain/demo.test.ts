import { describe, expect, it } from 'vitest';
import { demoShop } from '../../src/domain/demo.js';
import { isGeo } from '../../src/domain/geo.js';
import { haversineKm } from '../../src/domain/route.js';
import { validate } from '../../src/domain/validate.js';

describe('demo shop', () => {
  it('has home and vendor coordinates', () => {
    const s = demoShop();
    expect(isGeo(s.home)).toBe(true);
    expect(s.vendors.length).toBeGreaterThan(0);
    for (const v of s.vendors) {
      expect(isGeo(v.geo), v.name).toBe(true);
      const km = haversineKm(s.home!, v.geo!);
      expect(km, v.name).toBeGreaterThanOrEqual(2);
      expect(km, v.name).toBeLessThanOrEqual(12);
    }
    expect(() => validate(s)).not.toThrow();
  });
});

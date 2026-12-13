import { describe, it, expect } from 'vitest';
import { demoShop } from '../../src/domain/demo.js';
import { validate } from '../../src/domain/validate.js';
import { weeklyPurchases, frequentStockouts, planVsBought, requestsByStatus } from '../../src/domain/dashboard.js';

describe('dashboard on demo shop', () => {
  const s = demoShop();
  it('demo is valid and shaped', () => {
    validate(s);
    expect(s.demo).toBe(true);
    expect(Object.keys(s.rounds)).toHaveLength(10);
    // demo funds move with three weeks of money in/out: each balance is where its history ends
    for (const f of s.funds) expect(s.fundHistory.filter((h) => h.fundId === f.id).at(-1)!.to).toBe(f.balance);
    expect(s.requests.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(demoShop())).toBe(JSON.stringify(s));
  });
  it('weeklyPurchases', () => {
    for (const by of ['vendor', 'product'] as const) {
      const w = weeklyPurchases(s, '2026-11-26', by);
      expect(w.map((x) => x.weekStart)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23']);
      for (const x of w) {
        expect(x.parts.reduce((n, p) => n + p.total, 0)).toBe(x.total);
        const t = x.parts.map((p) => p.total);
        expect(t).toEqual([...t].sort((a, b) => b - a));
      }
      expect(w.some((x) => x.total > 0)).toBe(true);
    }
  });
  it('frequentStockouts', () => {
    const f = frequentStockouts(s);
    expect(f.length).toBeLessThanOrEqual(5);
    expect(f.length).toBeGreaterThan(0);
    const d = f.map((x) => x.days);
    expect(d).toEqual([...d].sort((a, b) => b - a));
    expect(f[0].dates).toHaveLength(f[0].days);
  });
  it('planVsBought and requestsByStatus', () => {
    const pid = Object.values(s.rounds)[0].purchases[0].productId;
    const pv = planVsBought(s, pid);
    expect(pv.length).toBeGreaterThan(0);
    expect(pv.every((x) => x.date !== '2026-11-25')).toBe(true);
    const c = requestsByStatus(s);
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(s.requests.length);
    expect(c.paid).toBeGreaterThan(0);
    expect(c.review).toBeGreaterThan(0);
  });
});

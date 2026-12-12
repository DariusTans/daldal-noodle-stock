import { describe, expect, it } from 'vitest';
import { DomainError, emptyShop, formatBaht, migrate, roundQty, toSatang, validate } from '../../src/domain';
import type { Purchase, PayRequest } from '../../src/domain';

const purchase = (productId: string, amount = 100): Purchase => ({
  id: 'p1', productId, vendorId: 'v1', qty: 1, amount, evidenceId: null, evidenceName: null,
  requestId: null, at: '2026-01-01T00:00:00.000Z', by: 'a',
});
const req = (id: string, code: string): PayRequest => ({
  id, code, title: 't', payee: 'x', amount: 100, due: '2026-01-01', status: 'review',
  purchaseRef: null, returnReason: null, paid: null, events: [],
});
const withRound = (p: Purchase) => {
  const s = emptyShop();
  s.vendors.push({ id: 'v1', name: 'V' });
  s.rounds['2026-01-01'] = {
    date: '2026-01-01', createdAt: '', createdBy: '', posImport: null, plan: {}, planSaved: null,
    checks: {}, purchases: [p], overrides: {}, opening: null, openingStale: false, exports: [],
  };
  return s;
};

describe('v2 document', () => {
  it('emptyShop is valid with 3 funds', () => {
    const s = emptyShop();
    expect(() => validate(s)).not.toThrow();
    expect(s.funds.map((f) => f.id)).toEqual(['working', 'capital', 'profit']);
    expect(s.funds.every((f) => f.balance === 0)).toBe(true);
  });
  it('migrates v6', () => {
    const m = migrate({ schemaVersion: 6, revision: 41, ingredients: [] });
    expect(m.schemaVersion).toBe(7);
    expect(m.revision).toBe(41);
    expect(m.products).toEqual([]);
  });
  it('migrate is idempotent and null -> empty', () => {
    const s = emptyShop();
    expect(migrate(s)).toEqual(s);
    expect(migrate(null)).toEqual(emptyShop());
  });
  it('validate rejects bad docs', () => {
    expect(() => validate(withRound(purchase('nope')))).toThrow(DomainError);
    const s = withRound(purchase('nope'));
    s.products.push({ id: 'nope' } as never);
    expect(() => validate(s)).not.toThrow();
    const f = withRound(purchase('nope', 1.5));
    f.products.push({ id: 'nope' } as never);
    expect(() => validate(f)).toThrow(DomainError);
    const d = emptyShop();
    d.requests.push(req('a', 'PR-1'), req('b', 'PR-1'));
    expect(() => validate(d)).toThrow(DomainError);
    const u = emptyShop();
    (u.funds[0] as { id: string }).id = 'bogus';
    expect(() => validate(u)).toThrow(DomainError);
  });
  it('home defaults to null and old v7 docs migrate without it', () => {
    expect(emptyShop().home).toBeNull();
    expect(migrate({ ...emptyShop(), home: undefined }).home).toBeNull();
    const { home: _h, ...noHome } = emptyShop();
    expect(migrate(noHome).home).toBeNull();
    expect(migrate({ ...emptyShop(), home: { lat: 13.8, lng: 100.5 } }).home).toEqual({ lat: 13.8, lng: 100.5 });
    expect(migrate({ ...emptyShop(), home: 'junk' }).home).toBeNull();
  });
  it('validate rejects bad coordinates', () => {
    const h = emptyShop();
    (h as { home: unknown }).home = { lat: 91, lng: 0 };
    expect(() => validate(h)).toThrow('พิกัดไม่ถูกต้อง');
    const v = emptyShop();
    v.vendors.push({ id: 'v1', name: 'V', geo: { lat: 13, lng: 181 } });
    expect(() => validate(v)).toThrow('พิกัดไม่ถูกต้อง');
    const ok = emptyShop();
    ok.vendors.push({ id: 'v1', name: 'V' }, { id: 'v2', name: 'W', geo: null }, { id: 'v3', name: 'X', geo: { lat: 13.8, lng: 100.5 } });
    expect(() => validate(ok)).not.toThrow();
  });
  it('money helpers', () => {
    expect(toSatang('1,234.50')).toBe(123450);
    expect(toSatang(0.1 + 0.2)).toBe(30);
    expect(formatBaht(123450)).toBe('1,234.50');
    expect(formatBaht(-5)).toBe('-0.05');
    expect(roundQty(1.23456)).toBe(1.235);
  });
});

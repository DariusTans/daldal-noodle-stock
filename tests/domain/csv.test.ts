import { describe, it, expect } from 'vitest';
import { parseCsv, toCsv } from '../../src/domain/csv.js';

describe('csv', () => {
  it('round-trips quoting', () => {
    const x = [['a', 'b,c', 'd"e', 'ไข่\nไก่']];
    expect(parseCsv(toCsv(x))).toEqual(x);
  });
  it('strips BOM and accepts LF', () => {
    expect(parseCsv('\uFEFFa,b\nc,d')).toEqual(parseCsv('a,b\r\nc,d'));
  });
  it('quotes only when needed, no trailing newline', () => {
    expect(toCsv([['a', 'b,c'], ['d', '']])).toBe('a,"b,c"\r\nd,');
  });
});

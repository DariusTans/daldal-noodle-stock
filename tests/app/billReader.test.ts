import { describe, it, expect } from 'vitest';
import { matchByName, mockReadBill } from '../../src/app/pages/stock/billReader.js';

const items = [
  { id: 'p1', name: 'Buldak Carbonara' },
  { id: 'p2', name: 'Buldak cream carbonara' },
  { id: 'p3', name: 'Bibigo k-chicken smoky' },
];

describe('matchByName', () => {
  it('matches ignoring case, spacing and punctuation', () => {
    expect(matchByName('BULDAK CARBONARA', items)?.id).toBe('p1');
    expect(matchByName('Bibigo k chicken smoky.', items)?.id).toBe('p3');
  });
  it('matches a unique partial name, but not an ambiguous one', () => {
    expect(matchByName('cream carbonara', items)?.id).toBe('p2');
    expect(matchByName('carbonara', items)).toBeNull();
  });
  it('returns null for unknown or empty text', () => {
    expect(matchByName('Downy.', items)).toBeNull();
    expect(matchByName('  ', items)).toBeNull();
  });
});

describe('mockReadBill', () => {
  it('returns shop products plus lines that match nothing, with a total equal to the lines', async () => {
    const bill = await mockReadBill(new File([], 'bill.png'), { productNames: items.map((i) => i.name) });
    const matched = bill.lines.filter((l) => matchByName(l.name, items));
    expect(matched).toHaveLength(3);
    expect(bill.lines.length - matched.length).toBe(2);
    expect(bill.total).toBe(bill.lines.reduce((n, l) => n + l.amount, 0));
    expect(bill.receiptNo).toMatch(/^\d{9}$/);
  });
});

import { describe, it, expect } from 'vitest';
import { roundSteps, defaultStep, ROUND_STEP_LABEL } from '../../../src/domain/rounds.js';
import type { Round } from '../../../src/domain/types.js';

const meta = { at: '2026-12-07T00:00:00Z', by: 'u' };
const base = (): Round => ({
  date: '2026-12-07', createdAt: meta.at, createdBy: 'u',
  posImport: null, plan: {}, planSaved: null, checks: {}, purchases: [], overrides: {},
  opening: null, openingStale: false, exports: [],
} as unknown as Round);

const withPos = (r: Round): Round => ({ ...r, posImport: { fileName: 'f.csv', location: 'L', importedAt: meta.at, by: 'u', rows: [] } });
const withPlan = (r: Round): Round => ({ ...withPos(r), planSaved: meta });
const withBuy = (r: Round): Round => ({ ...withPlan(r), purchases: [{ id: 'p1' } as Round['purchases'][number]] });
const withOpening = (r: Round): Round => ({ ...withBuy(r), opening: { ...meta, rows: [] } });
const withExport = (r: Round): Round => ({ ...withOpening(r), exports: [meta] });

const states = (r: Round) => roundSteps(r).map((s) => s.state);

describe('roundSteps (D-4: ล็อกเฉพาะก่อนรับยอด POS)', () => {
  it.each([
    ['awaitingPos', base(), ['current', 'locked', 'locked'], 'plan'],
    ['reviewPlan', withPos(base()), ['current', 'todo', 'todo'], 'plan'],
    ['recordPurchases', withPlan(base()), ['done', 'current', 'todo'], 'purchases'],
    ['reviewOpening', withBuy(base()), ['done', 'done', 'current'], 'opening'],
    ['readyToExport', withOpening(base()), ['done', 'done', 'done'], 'opening'],
    ['exported', withExport(base()), ['done', 'done', 'done'], 'opening'],
  ] as const)('%s', (_name, round, expected, step) => {
    expect(states(round)).toEqual(expected);
    expect(defaultStep(round)).toBe(step);
  });

  it('ยอดเปิดร้าน stale → ขั้น 3 กลับเป็น current', () => {
    const r = { ...withOpening(base()), openingStale: true };
    expect(states(r)).toEqual(['done', 'done', 'current']);
  });

  it('มี 3 ขั้น ป้ายตาม prototype และเลข 1-3', () => {
    const steps = roundSteps(base());
    expect(steps.map((s) => [s.key, s.n, s.label])).toEqual([
      ['plan', 1, 'เตรียมซื้อ'],
      ['purchases', 2, 'บันทึกของซื้อ'],
      ['opening', 3, 'เตรียมยอดเปิดร้าน'],
    ]);
    expect(ROUND_STEP_LABEL.opening).toBe('เตรียมยอดเปิดร้าน');
  });
});

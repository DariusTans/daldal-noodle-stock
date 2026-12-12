/**
 * Bill reading helpers for "สแกนบิล". The bill itself is read on the server (POST /api/bill-scan,
 * see `api.scanBill`); this module matches printed names to products and folds discount lines.
 */

import type { ScannedBill, ScannedLine } from '@/domain';

export type { ScannedBill, ScannedLine };

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Best product for a printed name: exact (ignoring case/spacing/punctuation), then containment. */
export function matchByName<T extends { id: string; name: string }>(printed: string, items: T[]): T | null {
  const n = norm(printed);
  if (!n) return null;
  const exact = items.find((p) => norm(p.name) === n);
  if (exact) return exact;
  const partial = items.filter((p) => {
    const pn = norm(p.name);
    return pn.length >= 3 && n.length >= 3 && (pn.includes(n) || n.includes(pn));
  });
  return partial.length === 1 ? partial[0]! : null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Subtract each discount line (amount < 0) from the line it names in `discountFor`.
 * Returns the folded amount of every non-negative line, keyed by line key.
 */
export function foldDiscounts(
  lines: { key: string; label: string; amount: number; discountFor: string | null }[],
): { ok: true; amounts: Record<string, number> } | { ok: false; error: string } {
  const amounts: Record<string, number> = {};
  for (const l of lines) if (l.amount >= 0) amounts[l.key] = l.amount;
  for (const l of lines) {
    if (l.amount >= 0) continue;
    if (l.discountFor === null || !Object.hasOwn(amounts, l.discountFor))
      return { ok: false, error: 'เลือกว่าส่วนลดหักจากรายการไหน' };
    amounts[l.discountFor] = amounts[l.discountFor]! + l.amount;
  }
  for (const l of lines) {
    if (!Object.hasOwn(amounts, l.key)) continue;
    amounts[l.key] = r2(amounts[l.key]!);
    if (amounts[l.key]! < 0) return { ok: false, error: `ส่วนลดมากกว่ายอดของ “${l.label}”` };
  }
  return { ok: true, amounts };
}

/** A scanned line plus the photo it was read from (0-based, in shooting order). */
export interface MergedLine extends ScannedLine {
  photo: number;
}
export interface MergedBill {
  vendorName: string;
  receiptNo: string;
  total: number;
  lines: MergedLine[];
}

const linesSum = (b: ScannedBill) => b.lines.reduce((s, l) => s + l.amount, 0);

/**
 * Several photos of one long receipt → one bill. Lines keep photo order; shop and receipt number come
 * from the first photo that has them. The total comes from the last photo that printed one: a photo
 * whose total equals its own line sum is taken as having none (`receiptToScannedBill` falls back to the
 * sum), and when no photo printed a total the bill total is the sum of every line.
 */
export function mergeScannedBills(bills: ScannedBill[]): MergedBill {
  if (bills.length === 0) throw new Error('no bills');
  const lines = bills.flatMap((b, photo) => b.lines.map((l) => ({ ...l, photo })));
  const printed = bills.length === 1 ? bills[0] : bills.findLast((b) => Math.abs(b.total - linesSum(b)) >= 0.005);
  return {
    vendorName: bills.find((b) => b.vendorName)?.vendorName ?? '',
    receiptNo: bills.find((b) => b.receiptNo)?.receiptNo ?? '',
    total: printed ? printed.total : r2(lines.reduce((s, l) => s + l.amount, 0)),
    lines,
  };
}

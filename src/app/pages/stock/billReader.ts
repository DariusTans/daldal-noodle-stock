/**
 * Bill reading for "สแกนบิล".
 *
 * MOCKUP: `mockReadBill` does not look at the image. It returns a plausible bill built from the
 * shop's own products plus a couple of lines that match nothing, so the review step (fix a name,
 * delete a line, add one by hand) can be tried end to end. A real reader only has to implement
 * `BillReader`; the review screen does not change.
 */

export interface ScannedLine {
  /** Text as printed on the bill. */
  name: string;
  qty: number;
  /** Line total in baht. */
  amount: number;
}
export interface ScannedBill {
  vendorName: string;
  receiptNo: string;
  /** Bill total in baht, as printed. */
  total: number;
  lines: ScannedLine[];
}
export type BillReader = (file: File, ctx: { productNames: string[] }) => Promise<ScannedBill>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const mockReadBill: BillReader = async (_file, { productNames }) => {
  await wait(1200);
  const picks = productNames.slice(0, 4);
  const qtys = [10, 6, 12, 4];
  const lines: ScannedLine[] = picks.map((name, i) => ({
    // print one name in upper case, the way till rolls often do: still matches
    name: i === 1 ? name.toUpperCase() : name,
    qty: qtys[i]!,
    amount: qtys[i]! * 45,
  }));
  // lines that are on the bill but are not stock items
  lines.push({ name: 'Downy.', qty: 1, amount: 49 }, { name: 'ถุงพลาสติก', qty: 1, amount: 2 });
  const total = lines.reduce((n, l) => n + l.amount, 0);
  return { vendorName: 'Big C', receiptNo: String(100000000 + Math.floor(Math.random() * 899999999)), total, lines };
};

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

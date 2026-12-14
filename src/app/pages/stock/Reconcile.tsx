import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { reconcileRows, type Product, type PurchaseSource, type ReconcileRow, type ReconcileStatus } from '@/domain';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { fmtQty } from '../../lib/format';
import { useShop } from '../../state';
import { NativeSelect } from './common';

export const STATUS_BADGE: Record<ReconcileStatus, 'success' | 'attention' | 'info' | 'pending' | 'secondary'> = {
  matched: 'success',
  notBought: 'attention',
  short: 'attention',
  over: 'info',
  extra: 'pending',
};

type SortKey = 'name' | 'plan' | 'bought' | 'opening';
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'name', label: 'ชื่อสินค้า' },
  { key: 'plan', label: 'แผนซื้อ' },
  { key: 'bought', label: 'ซื้อเข้าจากบิล' },
  { key: 'opening', label: 'ยอดเปิดร้าน' },
];
const posUnit = (p?: Product) => p?.posUnit || 'หน่วย POS';
const signed = (n: number, unit: string) => (n > 0 ? `+${fmtQty(n, unit)}` : fmtQty(n, unit));
const SOURCE_LABEL: Record<PurchaseSource, string> = { manual: 'กรอกเอง', scan: 'สแกนจากบิล' };
const sourceText = (r: ReconcileRow) => (r.sources.length ? r.sources.map((x) => SOURCE_LABEL[x]).join(' · ') : '—');

/** This table only tells bought from not bought; how much against the plan shows in the numbers. */
const isBought = (r: ReconcileRow) => r.bought > 0;
function BoughtBadge({ row }: { row: ReconcileRow }) {
  return isBought(row) ? <Badge variant="success">ซื้อแล้ว</Badge> : <Badge variant="attention">ยังไม่ซื้อ</Badge>;
}

/**
 * "กระทบยอดรายสินค้า": every product the plan wants or a bill bought, with plan against what
 * the bills bought, how each was entered, and the opening stock that gives.
 */
export function Reconcile({ date, footer }: { date: string; footer?: ReactNode }) {
  const { state } = useShop();
  const [sort, setSort] = useState<SortKey>('name');
  const [asc, setAsc] = useState(true);
  const product = (id: string) => state.products.find((p) => p.id === id);
  const rows = useMemo(() => reconcileRows(state, date), [state, date]);
  const done = rows.filter(isBought).length;

  const sorted = useMemo(() => {
    const name = (r: ReconcileRow) => state.products.find((p) => p.id === r.productId)?.name ?? '';
    const by: Record<SortKey, (a: ReconcileRow, b: ReconcileRow) => number> = {
      name: (a, b) => name(a).localeCompare(name(b), 'th'),
      plan: (a, b) => a.plan - b.plan,
      bought: (a, b) => a.bought - b.bought,
      opening: (a, b) => a.opening - b.opening,
    };
    return [...rows].sort((a, b) => (asc ? 1 : -1) * (by[sort](a, b) || by.name(a, b)));
  }, [rows, sort, asc, state.products]);

  const direction = sort === 'name' ? (asc ? 'ก → ฮ' : 'ฮ → ก') : asc ? 'น้อยไปมาก' : 'มากไปน้อย';

  return (
    <Card className={footer ? "pb-5" : "pb-0"}>
      <CardHeader>
        <CardTitle className="card-title-lg">กระทบยอดรายสินค้า</CardTitle>
        <CardDescription>เช็คว่าของจากทุกบิลซื้อครบตามแผนไหม และยอดเปิดร้านรวมแล้วถูกไหม</CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-y px-5 py-3">
          <p className="text-sm font-semibold">ซื้อแล้ว {done} / {rows.length} รายการ</p>
          {rows.length > 0 && (
            <div className="flex items-center gap-2">
              <Label htmlFor="rc-sort" className="text-sm font-normal text-muted-foreground">เรียงตาม</Label>
              <NativeSelect id="rc-sort" className="w-36" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </NativeSelect>
              <Button variant="outline" size="sm" className="h-9" onClick={() => setAsc((x) => !x)} aria-label={`ลำดับ: ${direction} (กดเพื่อสลับ)`}>
                {asc ? <ArrowUp /> : <ArrowDown />} {direction}
              </Button>
            </div>
          )}
        </div>

        {rows.length === 0 ? (
          <p className="mx-5 my-5 rounded-2xl border border-dashed py-8 text-center text-muted-foreground">
            ยังไม่มีสินค้าในแผนซื้อหรือในบิล
          </p>
        ) : (
          <>
            <ul className="divide-y sm:hidden">
              {sorted.map((r) => {
                const p = product(r.productId);
                const u = posUnit(p);
                return (
                  <li key={r.productId} className="space-y-1.5 px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block font-medium">{p?.name ?? r.productId}</span>
                        <span className="block text-xs text-muted-foreground">{p?.sku}</span>
                      </span>
                      <BoughtBadge row={r} />
                    </div>
                    <p className="text-xs text-muted-foreground">รูปแบบ: {sourceText(r)}</p>
                    <dl className="grid grid-cols-3 gap-2 text-sm">
                      <div><dt className="text-xs text-muted-foreground">แผนซื้อ</dt><dd className="tabular-nums">{fmtQty(r.plan, u)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">ซื้อเข้าจากบิล</dt><dd className="tabular-nums">{signed(r.bought, u)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">ยอดเปิดร้าน</dt><dd className="tabular-nums">{fmtQty(r.opening, u)}</dd></div>
                    </dl>
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">สินค้า</TableHead>
                    <TableHead>รูปแบบ</TableHead>
                    <TableHead className="text-right">แผนซื้อ</TableHead>
                    <TableHead className="text-right">ซื้อเข้าจากบิล</TableHead>
                    <TableHead className="text-right">ยอดเปิดร้าน</TableHead>
                    <TableHead className="pr-5 text-right">สถานะ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sorted.map((r) => {
                    const p = product(r.productId);
                    const u = posUnit(p);
                    return (
                      <TableRow key={r.productId}>
                        <TableCell className="pl-5 whitespace-normal">
                          <div className="font-medium">{p?.name ?? r.productId}</div>
                          <div className="text-xs text-muted-foreground">{p?.sku}</div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{sourceText(r)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtQty(r.plan, u)}</TableCell>
                        <TableCell className="text-right tabular-nums">{signed(r.bought, u)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtQty(r.opening, u)}</TableCell>
                        <TableCell className="pr-5 text-right">
                          <BoughtBadge row={r} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </CardContent>
      {footer && <CardFooter band className="justify-between">{footer}</CardFooter>}
    </Card>
  );
}

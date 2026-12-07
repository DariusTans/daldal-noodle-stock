import { useMemo, useState } from 'react';
import {
  DomainError, lastBills, parsePosExport, planQty, plannedVendor, previousDay, recommended, stockLevel,
  type PosParsed, type Round, type StockLevel, type VendorSource,
} from '@/domain';
import { cn } from '@/app/lib/utils';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Checkbox } from '@/app/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { fmtDate, fmtQty } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText, NativeSelect } from './common';
import { RouteSheet } from './RouteSheet';

/** Colour and word for each stock level; the word keeps it readable without colour. */
const LEVEL: Record<StockLevel, { label: string; chip: string; row: string }> = {
  out: { label: 'หมด', chip: 'bg-destructive text-white border-destructive', row: 'border-l-4 border-l-destructive bg-attention-wash/60' },
  low: { label: 'น้อย', chip: 'bg-attention-wash text-attention-text border-attention-border', row: 'border-l-4 border-l-attention-border' },
  ok: { label: 'พอใช้', chip: 'bg-muted text-muted-foreground border-border', row: 'border-l-4 border-l-transparent' },
  high: { label: 'เยอะ', chip: 'bg-plenty-wash text-plenty-text border-plenty-border', row: 'border-l-4 border-l-plenty-border' },
};
const LEVEL_ORDER: StockLevel[] = ['out', 'low', 'ok', 'high'];
const SOURCE_TAG: Record<VendorSource, string> = { plan: 'แผนรอบนี้', bill: 'บิลล่าสุด', default: 'ประจำ' };
const TAG = 'mt-0.5 inline-block rounded-full border px-1.5 text-[11px] leading-4';

export function StepPlan({ round, onNext }: { round: Round; onNext: () => void }) {
  const { state } = useShop();
  const act = useAction();
  const imp = useAction();
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [parsed, setParsed] = useState<PosParsed | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  /** '' = automatic (last bill / regular vendor). */
  const [vendor, setVendor] = useState('');
  const [vendorsOpen, setVendorsOpen] = useState(false);
  const date = round.date;

  const rows = useMemo(
    () => {
      const all = (round.posImport?.rows ?? []).flatMap((r) => {
        const p = state.products.find((x) => x.id === r.productId);
        return p ? [{ p, left: r.left }] : [];
      });
      const want = (x: { p: (typeof all)[number]['p']; left: number }) => planQty(round, x.p, x.left) > 0;
      // rows to buy first; both groups keep POS-file order
      return [...all.filter(want), ...all.filter((x) => !want(x))];
    },
    [round, state.products],
  );

  // last-bill vendor per product: one pass over the history per state change, not per row/render
  const bills = useMemo(() => lastBills(state), [state]);

  const levelCount = useMemo(() => {
    const n: Record<StockLevel, number> = { out: 0, low: 0, ok: 0, high: 0 };
    for (const { p, left } of rows) n[stockLevel(p.goal, left)]++;
    return n;
  }, [rows]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const csv = await f.text();
    setParseError(null);
    setParsed(null);
    try {
      setParsed(parsePosExport(csv));
    } catch (e) {
      setParseError(e instanceof DomainError ? e.message : 'อ่านไฟล์ไม่ได้');
    }
    imp.setError(null);
    setFile({ name: f.name, csv });
  };
  const confirmImport = async () => {
    if (!file) return;
    if (await imp.run('importPos', { date, fileName: file.name, csv: file.csv }, 'รับยอดจาก POS แล้ว')) {
      setFile(null);
    }
  };

  const editRow = rows.find((r) => r.p.id === editing);
  const vendorName = (id: string) => state.vendors.find((v) => v.id === id)?.name ?? '—';
  /** The automatic choice for a product, i.e. what applies when this round's plan names no vendor. */
  const autoVendor = (productId: string) => plannedVendor(state, { ...round, planVendor: {} }, productId, bills);
  const openEdit = (productId: string, q: number) => {
    act.setError(null);
    setQty(String(q));
    setVendor(round.planVendor?.[productId] ?? '');
    setEditing(productId);
  };
  const savePlanQty = async () => {
    if (!editing) return;
    if (!(await act.run('setPlanQty', { date, productId: editing, qty: Number(qty) }))) return;
    if (vendor !== (round.planVendor?.[editing] ?? '')) {
      if (!(await act.run('setPlanVendor', { date, productIds: [editing], vendorId: vendor || null }))) return;
    }
    setEditing(null);
  };


  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>รับยอดคงเหลือหลังปิดร้าน</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {round.posImport ? (
            <p className="text-sm text-muted-foreground">
              รับยอดแล้ว: {round.posImport.fileName} ({round.posImport.rows.length} รายการ) · ยอดหลังปิดร้านวันที่{' '}
              {fmtDate(previousDay(date))}
            </p>
          ) : null}
          <Label htmlFor="pos-file">ไฟล์ POS (.csv)</Label>
          <Input
            id="pos-file"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </CardContent>
      </Card>

      {round.posImport && (
        <>
          <div className="flex flex-wrap gap-2" aria-label="สรุปของคงเหลือ">
            {LEVEL_ORDER.map((l) => (
              <span
                key={l}
                className={cn('inline-flex items-baseline gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium', LEVEL[l].chip)}
              >
                {LEVEL[l].label}
                <span className="text-lg font-semibold tabular-nums">{levelCount[l]}</span>
              </span>
            ))}
          </div>
          <div className="overflow-x-auto rounded-lg border">
            <Table className="min-w-[680px]">
              <TableHeader>
                <TableRow>
                  <TableHead>สินค้า</TableHead>
                  <TableHead className="text-right">เหลือ</TableHead>
                  <TableHead className="text-right">เป้าหมาย</TableHead>
                  <TableHead className="text-right">แนะนำ</TableHead>
                  <TableHead>แผนซื้อ</TableHead>
                  <TableHead>ร้าน</TableHead>
                  <TableHead>ซื้อแล้ว</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ p, left }) => {
                  const q = planQty(round, p, left);
                  const lv = LEVEL[stockLevel(p.goal, left)];
                  const pv = plannedVendor(state, round, p.id, bills);
                  return (
                    <TableRow key={p.id} className={lv.row}>
                      <TableCell className="whitespace-normal">{p.name}</TableCell>
                      <TableCell className="text-right">
                        <span
                          className={cn('inline-flex min-w-[4.5rem] items-center justify-end gap-1.5 rounded-md border px-2 py-0.5 tabular-nums', lv.chip)}
                        >
                          <span className="text-xs font-normal">{lv.label}</span>
                          <span className="font-semibold">{fmtQty(left)}</span>
                        </span>
                      </TableCell>
                      <TableCell className="text-right">{fmtQty(p.goal)}</TableCell>
                      <TableCell className="text-right">{fmtQty(recommended(p, left))}</TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(p.id, q)}
                        >
                          ซื้อ {fmtQty(q)}
                        </Button>
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {pv ? (
                          <>
                            <span className={pv.source === 'plan' ? 'font-semibold' : 'text-muted-foreground'}>{vendorName(pv.vendorId)}</span>
                            <br />
                            <span className={cn(TAG, pv.source === 'plan' ? 'border-primary-border bg-primary-tint' : 'text-muted-foreground')}>
                              {SOURCE_TAG[pv.source]}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-muted-foreground">—</span>
                            <br />
                            <span className={cn(TAG, 'text-muted-foreground')}>ยังไม่ระบุ</span>
                          </>
                        )}
                      </TableCell>
                      <TableCell>
                        <Checkbox
                          aria-label={`ซื้อแล้ว ${p.name}`}
                          checked={!!round.checks[p.id]}
                          onCheckedChange={(c) =>
                            void act.run('toggleCheck', { date, productId: p.id, checked: c === true })
                          }
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <ErrorText text={editing ? null : act.error} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void act.run('savePlan', { date }, 'บันทึกแผนแล้ว')} disabled={act.pending}>
              บันทึกแผน
            </Button>
            <Button variant="outline" onClick={() => setVendorsOpen(true)}>ลำดับร้านแนะนำ</Button>
            <Button variant="secondary" onClick={onNext}>ไปบันทึกของซื้อ</Button>
          </div>
        </>
      )}

      <Dialog open={!!file} onOpenChange={(o) => !o && setFile(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ตรวจไฟล์ POS</DialogTitle>
            <DialogDescription>{file?.name}</DialogDescription>
          </DialogHeader>
          {parsed ? (
            <ul className="space-y-1 text-sm">
              <li>สาขา: {parsed.location}</li>
              <li>จำนวนรายการ: {parsed.rows.length}</li>
              <li>ยอดหลังปิดร้านวันที่: {fmtDate(previousDay(date))}</li>
            </ul>
          ) : null}
          <ErrorText text={parseError ?? imp.error} />
          <DialogFooter>
            <Button onClick={confirmImport} disabled={!parsed || imp.pending}>ยืนยันรับยอด</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>แผนซื้อ {editRow?.p.name}</DialogTitle>
            <DialogDescription>หน่วย {editRow?.p.posUnit}</DialogDescription>
          </DialogHeader>
          <Label htmlFor="plan-qty">จำนวนที่จะซื้อ</Label>
          <Input id="plan-qty" type="number" min="0" step="any" inputMode="decimal" className="h-12 text-base md:text-base" value={qty} onChange={(e) => setQty(e.target.value)} />
          <Label htmlFor="plan-vendor">ร้านที่ตั้งใจไปซื้อ</Label>
          <NativeSelect id="plan-vendor" className="h-12 text-base" value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="">
              {(() => {
                const a = editing ? autoVendor(editing) : null;
                return a ? `อัตโนมัติ — ${vendorName(a.vendorId)} (${SOURCE_TAG[a.source]})` : 'อัตโนมัติ — ยังไม่ระบุ';
              })()}
            </option>
            {state.vendors.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </NativeSelect>
          <ErrorText text={act.error} />
          <DialogFooter>
            <Button onClick={savePlanQty} disabled={act.pending}>ใช้แผนนี้</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RouteSheet round={round} open={vendorsOpen} onOpenChange={setVendorsOpen} />
    </div>
  );
}

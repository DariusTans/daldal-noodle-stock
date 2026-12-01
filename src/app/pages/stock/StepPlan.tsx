import { useMemo, useState } from 'react';
import { DomainError, parsePosExport, planQty, previousDay, recommended, type PosParsed, type Round } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Checkbox } from '@/app/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from '@/app/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { fmtDate, fmtQty } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText } from './common';

export function StepPlan({ round, onNext }: { round: Round; onNext: () => void }) {
  const { state } = useShop();
  const act = useAction();
  const imp = useAction();
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [parsed, setParsed] = useState<PosParsed | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [qty, setQty] = useState('');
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
  const savePlanQty = async () => {
    if (!editing) return;
    if (await act.run('setPlanQty', { date, productId: editing, qty: Number(qty) })) setEditing(null);
  };

  const byVendor = useMemo(() => {
    const m = new Map<string, { name: string; items: { name: string; qty: number; unit: string }[] }>();
    for (const { p, left } of rows) {
      const q = planQty(round, p, left);
      if (q <= 0) continue;
      const v = state.vendors.find((x) => x.id === p.defaultVendorId);
      const key = v?.id ?? '-';
      if (!m.has(key)) m.set(key, { name: v?.name ?? 'ยังไม่ระบุร้าน', items: [] });
      m.get(key)!.items.push({ name: p.name, qty: q, unit: p.posUnit });
    }
    return [...m.values()];
  }, [rows, round, state]);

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
          <div className="overflow-x-auto rounded-lg border">
            <Table className="min-w-[560px]">
              <TableHeader>
                <TableRow>
                  <TableHead>สินค้า</TableHead>
                  <TableHead className="text-right">เหลือ</TableHead>
                  <TableHead className="text-right">เป้าหมาย</TableHead>
                  <TableHead className="text-right">แนะนำ</TableHead>
                  <TableHead>แผนซื้อ</TableHead>
                  <TableHead>ซื้อแล้ว</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ p, left }) => {
                  const q = planQty(round, p, left);
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="whitespace-normal">{p.name}</TableCell>
                      <TableCell className="text-right">{fmtQty(left)}</TableCell>
                      <TableCell className="text-right">{fmtQty(p.goal)}</TableCell>
                      <TableCell className="text-right">{fmtQty(recommended(p, left))}</TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => { act.setError(null); setQty(String(q)); setEditing(p.id); }}
                        >
                          ซื้อ {fmtQty(q)}
                        </Button>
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
          <Input id="plan-qty" type="number" min="0" step="any" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
          <ErrorText text={act.error} />
          <DialogFooter>
            <Button onClick={savePlanQty} disabled={act.pending}>ใช้แผนนี้</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Sheet open={vendorsOpen} onOpenChange={setVendorsOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>ลำดับร้านแนะนำ</SheetTitle>
            <SheetDescription>ร้านที่มีของในแผนซื้อ</SheetDescription>
          </SheetHeader>
          <div className="space-y-4 overflow-y-auto px-4 pb-4">
            {byVendor.length === 0 && <p className="text-sm text-muted-foreground">ยังไม่มีรายการในแผนซื้อ</p>}
            {byVendor.map((v) => (
              <div key={v.name}>
                <h3 className="font-medium">{v.name}</h3>
                <ul className="text-sm text-muted-foreground">
                  {v.items.map((i) => (
                    <li key={i.name}>{i.name} · {fmtQty(i.qty, i.unit)}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

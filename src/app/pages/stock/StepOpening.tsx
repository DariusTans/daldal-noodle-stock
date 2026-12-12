import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Download } from 'lucide-react';
import { openingRows, roundStatus, type Product, type Round } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/app/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { StickyActionBar } from '../../components/StickyActionBar';
import { fmtQty } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText } from './common';
import { useCsvExport } from './ExportCsv';

const posUnit = (p?: Product) => p?.posUnit || 'หน่วย POS';
const ratioText = (p?: Product) => (p ? `1 ${p.buyUnit || 'หน่วยซื้อ'} = ${p.ratio} ${posUnit(p)}` : '');

export function StepOpening({ round, onDone, onBack, readOnly }: {
  round: Round; onDone: () => void; onBack: () => void; readOnly?: boolean;
}) {
  const { state } = useShop();
  const act = useAction();
  const csv = useCsvExport();
  const [editing, setEditing] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const date = round.date;
  const st = roundStatus(round);
  const rows = useMemo(() => openingRows(state, date), [state, date]);
  const prod = (id: string) => state.products.find((p) => p.id === id);
  const target = rows.find((r) => r.productId === editing);
  const inPos = (id: string) => round.posImport?.rows.some((x) => x.productId === id);

  const open = (id: string) => {
    const r = rows.find((x) => x.productId === id)!;
    act.setError(null);
    setQty(String(r.qty));
    setReason(r.override?.reason ?? '');
    setEditing(id);
  };
  const saveOverride = async () => {
    if (!editing) return;
    if (await act.run('setOverride', { date, productId: editing, qty: Number(qty), reason }, 'บันทึกยอดที่ตรวจแล้ว')) setEditing(null);
  };
  const clearOverride = async () => {
    if (editing && (await act.run('setOverride', { date, productId: editing, qty: null, reason: '' }, 'กลับไปใช้ยอดคำนวณแล้ว')))
      setEditing(null);
  };
  const save = async () => {
    if (await act.run('saveOpening', { date }, 'บันทึกยอดเปิดร้านแล้ว')) onDone();
  };

  const done = st === 'readyToExport' || st === 'exported';
  const adjust = (id: string) =>
    !readOnly && <Button size="sm" variant="outline" onClick={() => open(id)}>ปรับยอด</Button>;
  const opening = (r: (typeof rows)[number]) => (
    <>
      <span className="font-semibold tabular-nums">{fmtQty(r.qty)}</span>
      {r.override && <span className="block text-xs text-muted-foreground">ปรับแล้ว</span>}
    </>
  );

  return (
    <div className="space-y-4">
      <Card className="gap-3 pb-0">
        <CardHeader>
          <CardTitle className="card-title-lg">ตรวจยอดเปิดร้าน</CardTitle>
          <CardDescription>ยอดคงเหลือรวมกับจำนวนซื้อที่แปลงหน่วยแล้ว</CardDescription>
        </CardHeader>

        <div className="hidden overflow-x-auto sm:block">
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">สินค้า / อัตราแปลง</TableHead>
                <TableHead className="text-right">เหลือ</TableHead>
                <TableHead className="text-right">ซื้อเข้าแปลงแล้ว</TableHead>
                <TableHead className="text-right">ยอดเปิดร้าน</TableHead>
                {!readOnly && <TableHead className="pr-5 text-right">ตรวจยอด</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const p = prod(r.productId);
                return (
                  <TableRow key={r.productId}>
                    <TableCell className="pl-5 whitespace-normal">
                      <div className="font-medium">
                        {p?.name}
                        {!inPos(r.productId) && (
                          <span className="ml-2 rounded-full border px-1.5 py-0.5 text-xs font-normal text-muted-foreground">ไม่อยู่ในไฟล์ POS ล่าสุด</span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">{ratioText(p)}</div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{fmtQty(r.left, posUnit(p))}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtQty(r.bought, posUnit(p))}</TableCell>
                    <TableCell className="text-right">{opening(r)}</TableCell>
                    {!readOnly && <TableCell className="pr-5 text-right">{adjust(r.productId)}</TableCell>}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        <ul className="divide-y border-t sm:hidden">
          {rows.map((r) => {
            const p = prod(r.productId);
            return (
              <li key={r.productId} className="space-y-2 px-4 py-3">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{p?.name}</div>
                    <div className="text-xs text-muted-foreground">{ratioText(p)}</div>
                  </div>
                  {adjust(r.productId)}
                </div>
                <dl className="grid grid-cols-3 gap-2 rounded-xl bg-muted/60 p-2 text-center text-sm">
                  <div><dt className="text-xs text-muted-foreground">เหลือ</dt><dd className="tabular-nums">{fmtQty(r.left)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">ซื้อเข้าแปลงแล้ว</dt><dd className="tabular-nums">{fmtQty(r.bought)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">ยอดเปิดร้าน</dt><dd>{opening(r)}</dd></div>
                </dl>
              </li>
            );
          })}
        </ul>
      </Card>

      <ErrorText text={editing ? null : act.error} />
      <StickyActionBar
        className="sm:static"
        start={
          <>
            <Button variant="ghost" size="sm" className="max-sm:hidden" onClick={onBack}><ArrowLeft /> บันทึกของซื้อ</Button>
            <span className="text-sm text-muted-foreground">
              {st === 'exported' ? 'ส่งออกแล้ว · ดาวน์โหลดไฟล์อีกครั้งได้' : done ? 'บันทึกแล้ว · พร้อมส่งออก' : 'ตรวจยอดแล้วบันทึกเพื่อเตรียมไฟล์ส่งออก'}
            </span>
          </>
        }
        end={
          done ? (
            <Button variant={st === 'exported' ? 'outline' : 'default'} onClick={() => csv.start(date)}>
              <Download /> {st === 'exported' ? 'ส่งออกอีกครั้ง' : 'ส่งออก CSV'}
            </Button>
          ) : (
            !readOnly && (
              <Button onClick={save} disabled={act.pending || round.purchases.length === 0}>
                <Check /> บันทึกยอดเปิดร้าน
              </Button>
            )
          )
        }
      />

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ปรับยอดพร้อมขาย</DialogTitle>
            <DialogDescription>
              ยอดที่คำนวณจาก {prod(editing ?? '')?.name} คือ {fmtQty(target?.computed, posUnit(prod(editing ?? '')))}
            </DialogDescription>
          </DialogHeader>
          <form id="ov-form" noValidate className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void saveOverride(); }}>
            <div className="space-y-1.5">
              <Label htmlFor="ov-qty">ยอดที่ตรวจแล้ว ({posUnit(prod(editing ?? ''))})</Label>
              <Input id="ov-qty" type="number" min="0" step="any" inputMode="decimal" autoFocus value={qty}
                onFocus={(e) => e.target.select()} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ov-reason">เหตุผลที่ปรับ</Label>
              <Input id="ov-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="sm:col-span-2"><ErrorText text={act.error} /></div>
          </form>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditing(null)}>ยกเลิก</Button>
            {target?.override && <Button variant="outline" onClick={clearOverride}>ใช้ยอดคำนวณ</Button>}
            <Button type="submit" form="ov-form" disabled={act.pending}>บันทึกยอด</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {csv.dialog}
    </div>
  );
}

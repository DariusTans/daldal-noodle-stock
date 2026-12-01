import { useMemo, useState } from 'react';
import { openingRows, type Round } from '@/domain';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { Textarea } from '@/app/components/ui/textarea';
import { fmtQty } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText } from './common';

export function StepOpening({ round, onDone }: { round: Round; onDone: () => void }) {
  const { state } = useShop();
  const act = useAction();
  const [editing, setEditing] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const date = round.date;
  const rows = useMemo(() => openingRows(state, date), [state, date]);
  const prod = (id: string) => state.products.find((p) => p.id === id);
  const target = rows.find((r) => r.productId === editing);

  const open = (id: string) => {
    const r = rows.find((x) => x.productId === id)!;
    act.setError(null);
    setQty(String(r.qty));
    setReason(r.override?.reason ?? '');
    setEditing(id);
  };
  const saveOverride = async () => {
    if (!editing) return;
    if (await act.run('setOverride', { date, productId: editing, qty: Number(qty), reason })) setEditing(null);
  };
  const clearOverride = async () => {
    if (editing && (await act.run('setOverride', { date, productId: editing, qty: null, reason: '' })))
      setEditing(null);
  };
  const save = async () => {
    if (await act.run('saveOpening', { date }, 'บันทึกยอดเปิดร้านแล้ว')) onDone();
  };

  return (
    <div className="space-y-4">
      <h2 className="font-medium">ยอดเปิดร้าน</h2>
      <div className="overflow-x-auto rounded-lg border">
        <Table className="min-w-[480px]">
          <TableHeader>
            <TableRow>
              <TableHead>สินค้า</TableHead>
              <TableHead className="text-right">คำนวณ</TableHead>
              <TableHead className="text-right">ยอดเปิดร้าน</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.productId}>
                <TableCell className="whitespace-normal">
                  {prod(r.productId)?.name}
                  {!round.posImport?.rows.some((x) => x.productId === r.productId) && (
                    <span className="ml-2 rounded border px-1.5 py-0.5 text-xs text-muted-foreground">ไม่อยู่ในไฟล์ POS ล่าสุด</span>
                  )}
                </TableCell>
                <TableCell className="text-right">{fmtQty(r.computed, prod(r.productId)?.posUnit)}</TableCell>
                <TableCell className="text-right">
                  {fmtQty(r.qty)}
                  {r.override && <span className="ml-1 text-xs text-muted-foreground">(ปรับแล้ว)</span>}
                </TableCell>
                <TableCell className="text-right">
                  <Button size="sm" variant="outline" onClick={() => open(r.productId)}>ปรับยอด</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ErrorText text={editing ? null : act.error} />
      <Button onClick={save} disabled={act.pending || round.purchases.length === 0}>
        บันทึกยอดเปิดร้าน
      </Button>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ปรับยอด {prod(editing ?? '')?.name}</DialogTitle>
            <DialogDescription>ยอดคำนวณ {fmtQty(target?.computed)}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ov-qty">ยอดที่ตรวจแล้ว</Label>
              <Input id="ov-qty" type="number" min="0" step="any" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ov-reason">เหตุผล</Label>
              <Textarea id="ov-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <ErrorText text={act.error} />
          </div>
          <DialogFooter className="gap-2">
            {target?.override && <Button variant="outline" onClick={clearOverride}>ใช้ยอดคำนวณ</Button>}
            <Button onClick={saveOverride} disabled={act.pending}>บันทึกยอด</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

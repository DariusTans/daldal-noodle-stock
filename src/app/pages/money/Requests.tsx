import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { PlusIcon } from 'lucide-react';
import { REQUEST_STATUS_LABEL, formatBaht, type RequestStatus } from '@/domain';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { fmtDate, todayBangkok } from '../../lib/format';
import { useShop } from '../../state';
import { RequestFormDialog, type PurchaseRefInit } from './dialogs';
import { MoneyTabs } from './MoneyTabs';

const STATUSES: RequestStatus[] = ['review', 'returned', 'due', 'paid'];

export function Requests() {
  const { shopId, state } = useShop();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') as RequestStatus | null;
  const overdue = sp.get('overdue') === '1' && status === 'due';
  const fromPurchase = sp.get('fromPurchase');
  const [creating, setCreating] = useState(false);

  const init = useMemo<PurchaseRefInit | null>(() => {
    if (!fromPurchase) return null;
    const [round, purchaseId] = fromPurchase.split(':');
    const pu = state.rounds[round ?? '']?.purchases.find((p) => p.id === purchaseId);
    if (!pu || !round || !purchaseId) return null;
    return {
      title: `ค่าวัตถุดิบ · ${state.products.find((p) => p.id === pu.productId)?.name ?? pu.productId}`,
      payee: state.vendors.find((v) => v.id === pu.vendorId)?.name ?? '',
      amount: pu.amount,
      ref: { round, purchaseId },
    };
  }, [fromPurchase, state]);
  useEffect(() => {
    if (init) setCreating(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromPurchase]);
  const closeCreate = () => {
    setCreating(false);
    if (fromPurchase) {
      const n = new URLSearchParams(sp);
      n.delete('fromPurchase');
      setSp(n, { replace: true });
    }
  };
  const setStatus = (s: RequestStatus | null) => {
    const n = new URLSearchParams(sp);
    if (s) n.set('status', s);
    else n.delete('status');
    n.delete('overdue');
    setSp(n, { replace: true });
  };

  const rows = [...state.requests]
    .filter((q) => !status || q.status === status)
    .filter((q) => !overdue || q.due <= todayBangkok())
    .sort((a, b) => a.due.localeCompare(b.due) || b.code.localeCompare(a.code));

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">เงินร้าน</h1>
        <Button onClick={() => setCreating(true)}><PlusIcon /> สร้างคำขอจ่าย</Button>
      </div>
      <MoneyTabs current="requests" />
      {overdue && <p className="text-sm text-muted-foreground">แสดงเฉพาะรายการที่ถึงกำหนดจ่ายแล้ว</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label="กรองสถานะ">
        <Button size="sm" variant={!status ? 'default' : 'outline'} aria-pressed={!status} onClick={() => setStatus(null)}>ทั้งหมด</Button>
        {STATUSES.map((s) => (
          <Button key={s} size="sm" variant={status === s ? 'default' : 'outline'} aria-pressed={status === s} onClick={() => setStatus(s)}>
            {REQUEST_STATUS_LABEL[s]}
          </Button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">ยังไม่มีคำขอจ่าย</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table className="min-w-[520px]">
            <TableHeader>
              <TableRow>
                <TableHead>รหัส</TableHead>
                <TableHead>รายการ</TableHead>
                <TableHead className="text-right">ยอด (บาท)</TableHead>
                <TableHead>กำหนดจ่าย</TableHead>
                <TableHead>สถานะ</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((q) => (
                <TableRow key={q.id}>
                  <TableCell>{q.code}</TableCell>
                  <TableCell className="whitespace-normal">
                    {q.title}
                    <div className="text-xs text-muted-foreground">{q.payee}</div>
                  </TableCell>
                  <TableCell className="text-right">{formatBaht(q.amount)}</TableCell>
                  <TableCell>{fmtDate(q.due)}</TableCell>
                  <TableCell><Badge variant="outline">{REQUEST_STATUS_LABEL[q.status]}</Badge></TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => nav(`/s/${shopId}/money/requests/${q.id}`)}>เปิดรายการ</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <RequestFormDialog open={creating} onClose={closeCreate} init={init} />
    </section>
  );
}

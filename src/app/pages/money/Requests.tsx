import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ChevronRight, PlusIcon } from 'lucide-react';
import {
  REQUEST_FILTERS, REQUEST_STATUS_LABEL, filterRequests, formatBaht, isOverdue, needsAttention, parseRequestFilter,
  type PayRequest,
} from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { StatusChip } from '../../components/StatusChip';
import { REQUEST_TONE } from '../../lib/status';
import { fmtDate, todayBangkok } from '../../lib/format';
import { cn } from '../../lib/utils';
import { useShop } from '../../state';
import { NativeSelect } from '../stock/common';
import { RequestFormDialog } from './dialogs';
import { MoneyHeader } from './MoneyTabs';
import { RequestDrawer } from './RequestDetail';

const Due = ({ q, today }: { q: PayRequest; today: string }) => (
  <>
    {fmtDate(q.due)}
    {isOverdue(q, today) && <span className="block text-xs font-medium text-attention-text">ถึงกำหนด</span>}
  </>
);
const Chip = ({ q }: { q: PayRequest }) => <StatusChip tone={REQUEST_TONE[q.status]}>{REQUEST_STATUS_LABEL[q.status]}</StatusChip>;
const Amount = ({ v }: { v: number }) => (
  <span className="font-semibold tabular-nums">{formatBaht(v)} <span className="text-sm font-normal">บาท</span></span>
);

export function Requests() {
  const { shopId, state } = useShop();
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const filter = parseRequestFilter(sp.get('status'), sp.get('overdue'));
  const [creating, setCreating] = useState(false);
  const today = todayBangkok();
  const qs = sp.toString() ? `?${sp}` : '';
  const open = (rid: string) => nav(`/s/${shopId}/money/requests/${rid}${qs}`);
  const closeDetail = () => nav(`/s/${shopId}/money${qs}`, { replace: true });

  const setFilter = (v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set('status', v);
    else n.delete('status');
    n.delete('overdue');
    setSp(n, { replace: true });
  };

  const rows = filterRequests(state.requests, filter, today);
  const empty = state.requests.length === 0 ? 'ยังไม่มีคำขอจ่าย' : 'ไม่มีคำขอจ่ายในสถานะนี้';

  return (
    <section className="space-y-6">
      <MoneyHeader current="requests" actions={<Button onClick={() => setCreating(true)}><PlusIcon /> สร้างคำขอจ่าย</Button>} />
      <Card className="gap-0 pb-0">
        <CardHeader className="flex flex-row items-center justify-between gap-3 pb-4">
          <CardTitle className="card-title-lg">รายการขอจ่าย</CardTitle>
          <label className="sr-only" htmlFor="rq-filter">กรองสถานะ</label>
          <NativeSelect id="rq-filter" className="h-11 w-auto min-w-36 rounded-xl" value={filter ?? ''} onChange={(e) => setFilter(e.target.value)}>
            {REQUEST_FILTERS.map((f) => <option key={f.label} value={f.value ?? ''}>{f.label}</option>)}
          </NativeSelect>
        </CardHeader>

        {rows.length === 0 ? (
          <p className="border-t py-10 text-center text-muted-foreground">{empty}</p>
        ) : (
          <>
            <div className="hidden sm:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">รายการ</TableHead>
                    <TableHead className="text-right">จำนวนเงิน</TableHead>
                    <TableHead className="pl-8">กำหนดจ่าย</TableHead>
                    <TableHead>สถานะ</TableHead>
                    <TableHead className="pr-5 text-right">เปิด</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((q) => (
                    <TableRow key={q.id} className={cn(needsAttention(q, today) && 'bg-primary-tint/50')}>
                      <TableCell className="pl-5 whitespace-normal">
                        <div className="font-medium">{q.title}</div>
                        <div className="text-xs text-muted-foreground">{q.code} · {q.payee}</div>
                      </TableCell>
                      <TableCell className="text-right"><Amount v={q.amount} /></TableCell>
                      <TableCell className="pl-8"><Due q={q} today={today} /></TableCell>
                      <TableCell><Chip q={q} /></TableCell>
                      <TableCell className="pr-5 text-right">
                        <Button size="sm" variant="ghost" onClick={() => open(q.id)}>เปิดรายการ <ChevronRight /></Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <ul className="divide-y border-t sm:hidden">
              {rows.map((q) => (
                <li key={q.id} className={cn(needsAttention(q, today) && 'bg-primary-tint/50')}>
                  <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={() => open(q.id)}>
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block font-medium">{q.title}</span>
                      <span className="block text-xs text-muted-foreground">{q.code} · {q.payee}</span>
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        <Amount v={q.amount} />
                        <span className="text-muted-foreground">ครบกำหนด {fmtDate(q.due)}</span>
                        {isOverdue(q, today) && <span className="text-xs font-medium text-attention-text">ถึงกำหนด</span>}
                      </span>
                      <Chip q={q} />
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="sr-only">เปิดรายการ</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      <RequestFormDialog open={creating} onClose={() => setCreating(false)} />
      <RequestDrawer id={id ?? null} onClose={closeDetail} />
    </section>
  );
}

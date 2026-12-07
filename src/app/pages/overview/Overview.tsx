import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { CalendarClock, CalendarDays, ChevronRight, ClipboardList, Download, Package, Plus, type LucideIcon } from 'lucide-react';
import { ROUND_STATUS_LABEL, formatBaht, requestsDue, roundStatus } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card } from '@/app/components/ui/card';
import { IconTile } from '../../components/IconTile';
import { PageHeader } from '../../components/PageHeader';
import { StatusChip } from '../../components/StatusChip';
import { ROUND_TONE } from '../../lib/status';
import { cn } from '../../lib/utils';
import { fmtDate, todayBangkok } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText } from '../stock/common';
import { useCsvExport } from '../stock/ExportCsv';
import { PlanChart, StatusChart, StockoutChart, WeeklyChart } from './charts';

export function Overview() {
  const { shopId, state } = useShop();
  const nav = useNavigate();
  const create = useAction();
  const csv = useCsvExport();
  const today = todayBangkok();
  const round = state.rounds[today];
  const st = round ? roundStatus(round) : null;
  const latest = Object.keys(state.rounds).reduce((m, d) => (d > m ? d : m), '');
  // Charts end at the newest round so the window always shows recorded data.
  const chartEnd = latest || today;
  const review = state.requests.filter((q) => q.status === 'review').length;
  const dueList = requestsDue(state, today);
  const dueSum = dueList.reduce((n, q) => n + q.amount, 0);
  const base = `/s/${shopId}`;

  const createToday = async () => {
    if (await create.run('createRound', { date: today }, 'สร้างรอบแล้ว')) nav(`${base}/stock/${today}`);
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="ภาพรวมร้าน"
        actions={
          <span className="inline-flex items-center gap-2 text-muted-foreground">
            <CalendarDays className="size-5" aria-hidden />
            {fmtDate(today)}
          </span>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <Card className="gap-3 p-4 sm:p-5">
          <h2 className="card-title-lg">งานวันนี้</h2>
          <TaskRow
            icon={Package}
            title="รอบเติมสต็อก"
            highlight
            sub={st ? <StatusChip tone={ROUND_TONE[st]}>{ROUND_STATUS_LABEL[st]}</StatusChip> : 'ยังไม่ได้สร้างรอบวันนี้'}
            action={
              <>
                {(st === 'readyToExport' || st === 'exported') && (
                  <Button size="sm" variant="outline" onClick={() => csv.start(today)}><Download /> ส่งออก CSV</Button>
                )}
                {round ? (
                  <Button size="sm" asChild><Link to={`${base}/stock/${today}`}>เปิดรอบวันนี้ <ChevronRight /></Link></Button>
                ) : (
                  <Button size="sm" onClick={createToday} disabled={create.pending}>สร้างรอบวันนี้ <Plus /></Button>
                )}
              </>
            }
          />
          <ErrorText text={create.error} />
          <TaskRow
            icon={ClipboardList}
            title="คำขอรออนุมัติ"
            sub={`${review} รายการ`}
            action={<Button size="sm" variant="ghost" asChild><Link to={`${base}/money?status=review`}>ตรวจคำขอ <ChevronRight /></Link></Button>}
          />
          <TaskRow
            icon={CalendarClock}
            title="ถึงกำหนดจ่าย"
            sub={`${formatBaht(dueSum)} บาท · ${dueList.length} รายการ`}
            action={<Button size="sm" variant="ghost" asChild><Link to={`${base}/money?status=due&overdue=1`}>ดูรายการจ่าย <ChevronRight /></Link></Button>}
          />
        </Card>

        <Card className="gap-2 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="card-title-lg">กองเงินร้าน</h2>
            <Button size="sm" variant="ghost" asChild><Link to={`${base}/money/funds`}>ดูกองเงิน <ChevronRight /></Link></Button>
          </div>
          <dl className="divide-y">
            {state.funds.map((f) => (
              <div key={f.id} className="flex items-baseline justify-between gap-3 py-3">
                <dt className="text-muted-foreground">{f.name}</dt>
                <dd>
                  <span className="text-2xl font-bold tabular-nums">{formatBaht(f.balance)}</span>
                  <span className="ml-1 text-sm text-muted-foreground">บาท</span>
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <section className="space-y-4 rounded-[28px] bg-surface p-4 sm:p-6">
        <div>
          <h2 className="band-title">สต็อกและค่าใช้จ่าย</h2>
          <p className="text-muted-foreground">คำนวณจากข้อมูลที่บันทึกในร้าน</p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <WeeklyChart state={state} end={chartEnd} />
          <StockoutChart state={state} end={chartEnd} />
          <PlanChart state={state} />
          <StatusChart state={state} base={base} />
        </div>
      </section>
      {csv.dialog}
    </div>
  );
}

function TaskRow({ icon, title, sub, action, highlight }: {
  icon: LucideIcon; title: string; sub: ReactNode; action: ReactNode; highlight?: boolean;
}) {
  return (
    <div className={cn(
      'flex flex-wrap items-center gap-3 p-3',
      highlight ? 'rounded-2xl border border-primary-border bg-primary-tint' : '[&+&]:border-t',
    )}>
      <IconTile icon={icon} className={highlight ? 'border-0 bg-card shadow-sm' : 'border-0 bg-transparent text-primary-text'} />
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold">{title}</h3>
        <div className="text-sm text-muted-foreground">{sub}</div>
      </div>
      <div className="flex flex-wrap gap-2">{action}</div>
    </div>
  );
}

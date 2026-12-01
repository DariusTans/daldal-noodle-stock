import { Link, useNavigate } from 'react-router';
import { ROUND_STATUS_LABEL, formatBaht, requestsDue, roundStatus } from '@/domain';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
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
  const chartEnd = latest > today ? latest : today;
  const review = state.requests.filter((q) => q.status === 'review').length;
  const due = requestsDue(state, today).length;
  const base = `/s/${shopId}`;

  const createToday = async () => {
    if (await create.run('createRound', { date: today }, 'สร้างรอบแล้ว')) nav(`${base}/stock/${today}`);
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">ภาพรวม</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader><CardTitle><h2>รอบเติมสต็อก</h2></CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {fmtDate(today)} {st ? <Badge variant="outline">{ROUND_STATUS_LABEL[st]}</Badge> : 'ยังไม่มีรอบวันนี้'}
            </p>
            <div className="flex flex-wrap gap-2">
              {round ? (
                <Button size="sm" variant="outline" onClick={() => nav(`${base}/stock/${today}`)}>เปิดรอบวันนี้</Button>
              ) : (
                <Button size="sm" onClick={createToday} disabled={create.pending}>สร้างรอบวันนี้</Button>
              )}
              {(st === 'readyToExport' || st === 'exported') && (
                <Button size="sm" onClick={() => csv.start(today)}>ส่งออก CSV</Button>
              )}
            </div>
            <ErrorText text={create.error} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle><h2>คำขอรออนุมัติ</h2></CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-3xl font-semibold">{review}</p>
            <Button size="sm" variant="outline" asChild><Link to={`${base}/money?status=review`}>ตรวจคำขอ</Link></Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle><h2>ถึงกำหนดจ่าย</h2></CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-3xl font-semibold">{due}</p>
            <Button size="sm" variant="outline" asChild><Link to={`${base}/money?status=due&overdue=1`}>ดูรายการจ่าย</Link></Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle><h2>กองเงินร้าน</h2></CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <dl className="space-y-1 text-sm">
              {state.funds.map((f) => (
                <div key={f.id} className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">{f.name}</dt>
                  <dd className="font-medium">{formatBaht(f.balance)}</dd>
                </div>
              ))}
            </dl>
            <Button size="sm" variant="outline" asChild><Link to={`${base}/money/funds`}>ดูกองเงิน</Link></Button>
          </CardContent>
        </Card>
      </div>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">สต็อกและค่าใช้จ่าย</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <WeeklyChart state={state} end={chartEnd} />
          <StockoutChart state={state} />
          <PlanChart state={state} />
          <StatusChart state={state} />
        </div>
      </section>
      {csv.dialog}
    </div>
  );
}

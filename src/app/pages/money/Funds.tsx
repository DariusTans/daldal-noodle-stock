import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { formatBaht, toSatang, type Fund } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { Panel } from '../../components/Panel';
import { fmtDate, fmtDateTime, moneyInput } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText } from '../stock/common';
import { MoneyHeader } from './MoneyTabs';

const Baht = ({ v }: { v: number }) => <>{formatBaht(v)} <span className="text-sm font-normal">บาท</span></>;

export function Funds() {
  const { shopId, state } = useShop();
  const act = useAction();
  const [fund, setFund] = useState<Fund | null>(null);
  const [balance, setBalance] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const name = (id: string) => state.funds.find((f) => f.id === id)?.name ?? id;
  const history = [...state.fundHistory].reverse();
  const open = (f: Fund) => {
    act.setError(null);
    setErr(null);
    setReason('');
    setBalance(moneyInput(f.balance));
    setFund(f);
  };
  const save = async () => {
    if (!fund) return;
    setErr(null);
    if (balance === '' || !Number.isFinite(Number(balance))) return setErr('กรอกยอดคงเหลือใหม่');
    if (!reason.trim()) return setErr('ต้องระบุเหตุผลที่ปรับยอด');
    if (await act.run('adjustFund', { fundId: fund.id, balance: toSatang(Number(balance)), from: fund.balance, reason }, 'บันทึกยอดกองเงินแล้ว'))
      setFund(null);
  };
  return (
    <section className="space-y-6">
      <MoneyHeader current="funds" />

      <Card className="gap-0 pb-0">
        <CardHeader className="pb-4">
          <CardTitle className="card-title-lg">ยอดแต่ละกอง</CardTitle>
          <CardDescription>ปรับยอดคงเหลือด้วยมือเมื่อนับเงินจริงไม่ตรง</CardDescription>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow className="max-sm:hidden">
              <TableHead className="pl-5">กองเงิน</TableHead>
              <TableHead className="text-right">คงเหลือ</TableHead>
              <TableHead className="pr-5 text-right">จัดการ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {state.funds.map((f) => (
              <TableRow key={f.id} data-testid={`fund-${f.id}`} className="max-sm:flex max-sm:flex-wrap max-sm:items-center">
                <TableCell className="pl-5 whitespace-normal max-sm:flex-1">
                  <div className="font-medium">{f.name}</div>
                  <div className="text-xs text-muted-foreground">{f.use}</div>
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums max-sm:pr-5"><Baht v={f.balance} /></TableCell>
                <TableCell className="pr-5 text-right max-sm:w-full max-sm:pt-0 max-sm:pl-5 max-sm:text-left">
                  <Button size="sm" variant="ghost" className="max-sm:-ml-3" onClick={() => open(f)}>ดูและปรับยอด <ChevronRight /></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Card className="gap-0 pb-0">
        <CardHeader className="pb-4">
          <CardTitle className="card-title-lg">ประวัติการปรับยอด</CardTitle>
        </CardHeader>
        {history.length === 0 ? (
          <p className="border-t py-8 text-center text-sm text-muted-foreground">ยังไม่มีประวัติ</p>
        ) : (
          <Table>
            <TableHeader className="sr-only">
              <TableRow>
                <TableHead>รายการ</TableHead>
                <TableHead>ยอดเดิม → ยอดใหม่</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.map((h, i) => (
                <TableRow key={i} className="max-sm:flex max-sm:flex-col">
                  <TableCell className="pl-5 whitespace-normal max-sm:pb-0">
                    <div className="font-medium">{name(h.fundId)}</div>
                    <div className="text-sm text-muted-foreground">{h.reason}</div>
                    <div className="text-xs text-muted-foreground">
                      {h.by} · {fmtDateTime(h.at)}
                      {h.requestId && (
                        <>
                          {' · '}
                          <Link className="text-primary-text hover:underline" to={`/s/${shopId}/money/requests/${h.requestId}`}>ดูคำขอ</Link>
                        </>
                      )}
                      {h.bill && (
                        <>
                          {' · '}
                          <Link className="text-primary-text hover:underline" to={`/s/${shopId}/stock/${h.bill.round}`}>
                            ดูบิล (รอบ {fmtDate(h.bill.round)})
                          </Link>
                        </>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="pr-5 text-right tabular-nums max-sm:pl-5 max-sm:text-left">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-muted-foreground"><Baht v={h.from} /></span>
                      <ArrowRight className="size-4 text-muted-foreground" aria-label="เป็น" />
                      <span className="font-semibold"><Baht v={h.to} /></span>
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <Panel
        open={!!fund}
        onClose={() => setFund(null)}
        title={fund?.name}
        description={fund && <>ยอดคงเหลือ {formatBaht(fund.balance)} บาท · {fund.use}</>}
        footer={
          <>
            <Button variant="outline" onClick={() => setFund(null)}>ยกเลิก</Button>
            <Button type="submit" form="fd-form" disabled={act.pending}>บันทึกยอด</Button>
          </>
        }
      >
        <form id="fd-form" noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="space-y-1.5">
            <Label htmlFor="fd-balance">ยอดคงเหลือใหม่ (บาท)</Label>
            <Input id="fd-balance" type="number" step="0.01" inputMode="decimal" autoFocus value={balance}
              onFocus={(e) => e.target.select()} onChange={(e) => setBalance(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fd-reason">เหตุผลที่ปรับ</Label>
            <Input id="fd-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="sm:col-span-2"><ErrorText text={err ?? act.error} /></div>
        </form>
      </Panel>
    </section>
  );
}

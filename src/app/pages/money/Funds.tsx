import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { ENTRY_KINDS, FUND_KIND_LABEL, formatBaht, fundKind, isInflow, toSatang, type EntryKind, type Fund } from '@/domain';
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
import { KIND_COLOR } from './fundKind';

const Baht = ({ v }: { v: number }) => <>{formatBaht(v)} <span className="text-sm font-normal">บาท</span></>;

export function Funds() {
  const { shopId, state } = useShop();
  const act = useAction();
  const [fund, setFund] = useState<Fund | null>(null);
  /** entry = tagged money in/out (default); count = set the balance counted in the drawer. */
  const [mode, setMode] = useState<'entry' | 'count'>('entry');
  const [kind, setKind] = useState<EntryKind>('storefront');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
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
    setMode('entry');
    setKind('storefront');
    setAmount('');
    setNote('');
    setFund(f);
  };
  const amountSatang = amount !== '' && Number.isFinite(Number(amount)) ? toSatang(Number(amount)) : null;
  const after = fund && amountSatang !== null ? fund.balance + (isInflow(kind) ? amountSatang : -amountSatang) : null;
  const saveEntry = async () => {
    if (!fund) return;
    setErr(null);
    if (amountSatang === null || amountSatang <= 0) return setErr('กรอกจำนวนเงินมากกว่า 0');
    if (await act.run('recordFundEntry', { fundId: fund.id, kind, amount: amountSatang, from: fund.balance, note }, 'บันทึกรายการแล้ว'))
      setFund(null);
  };
  const switchMode = (m: 'entry' | 'count') => {
    setErr(null);
    act.setError(null);
    setMode(m);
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
                  <Button size="sm" variant="ghost" className="max-sm:-ml-3" onClick={() => open(f)}>เพิ่มรายการ <ChevronRight /></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Card className="gap-0 pb-0">
        <CardHeader className="pb-4">
          <CardTitle className="card-title-lg">ประวัติเงินเข้าออก</CardTitle>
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
                    <div className="flex flex-wrap items-center gap-x-2 font-medium">
                      {name(h.fundId)}
                      <span className="inline-flex items-center gap-1.5 text-sm font-normal text-muted-foreground">
                        <span className="size-2.5 rounded-[3px]" style={{ background: KIND_COLOR[fundKind(h, state)] }} aria-hidden />
                        {FUND_KIND_LABEL[fundKind(h, state)]}
                      </span>
                    </div>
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
        title={fund && (mode === 'entry' ? `เพิ่มรายการ · ${fund.name}` : `ปรับยอด · ${fund.name}`)}
        description={fund && <>ยอดคงเหลือ {formatBaht(fund.balance)} บาท · {fund.use}</>}
        footer={
          <>
            <Button variant="outline" onClick={() => setFund(null)}>ยกเลิก</Button>
            {mode === 'entry'
              ? <Button type="submit" form="fe-form" disabled={act.pending}>บันทึกรายการ</Button>
              : <Button type="submit" form="fd-form" disabled={act.pending}>บันทึกยอด</Button>}
          </>
        }
      >
        {mode === 'entry' ? (
          <form id="fe-form" noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void saveEntry(); }}>
            <div className="space-y-1.5 sm:col-span-2">
              <span className="text-sm font-medium" id="fe-kind">ประเภท</span>
              <div role="radiogroup" aria-labelledby="fe-kind" className="flex flex-wrap gap-2">
                {ENTRY_KINDS.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border px-3 text-sm aria-checked:border-primary-border aria-checked:bg-primary-tint aria-checked:font-semibold">
                    <span className="size-2.5 rounded-[3px]" style={{ background: KIND_COLOR[k] }} aria-hidden />
                    {FUND_KIND_LABEL[k]}
                    <span className="text-muted-foreground">{isInflow(k) ? 'เงินเข้า' : 'เงินออก'}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fe-amount">จำนวนเงิน (บาท)</Label>
              <Input id="fe-amount" type="number" step="0.01" min="0" inputMode="decimal" autoFocus value={amount}
                onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fe-note">หมายเหตุ</Label>
              <Input id="fe-note" value={note} placeholder={FUND_KIND_LABEL[kind]} onChange={(e) => setNote(e.target.value)} />
            </div>
            {after !== null && amountSatang! > 0 && (
              <p className="text-sm text-muted-foreground sm:col-span-2">ยอดหลังบันทึก {formatBaht(after)} บาท</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
              <ErrorText text={err ?? act.error} />
              <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => switchMode('count')}>
                ปรับยอดจากการนับเงินจริง <ChevronRight />
              </Button>
            </div>
          </form>
        ) : (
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
            <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
              <ErrorText text={err ?? act.error} />
              <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => switchMode('entry')}>
                เพิ่มรายการแทน <ChevronRight />
              </Button>
            </div>
          </form>
        )}
      </Panel>
    </section>
  );
}

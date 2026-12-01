import { useState } from 'react';
import { Link } from 'react-router';
import { formatBaht, toSatang, type Fund } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { Textarea } from '@/app/components/ui/textarea';
import { fmtDateTime, moneyInput } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText } from '../stock/common';
import { MoneyTabs } from './MoneyTabs';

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
    if (await act.run('adjustFund', { fundId: fund.id, balance: toSatang(Number(balance)), from: fund.balance, reason }, 'บันทึกยอดแล้ว'))
      setFund(null);
  };
  return (
    <section className="space-y-4">
      <h1 className="text-xl font-semibold">เงินร้าน</h1>
      <MoneyTabs current="funds" />
      <div className="grid gap-3 sm:grid-cols-3">
        {state.funds.map((f) => (
          <Card key={f.id} data-testid={`fund-${f.id}`}>
            <CardHeader><CardTitle>{f.name}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <div className="text-2xl font-semibold">{formatBaht(f.balance)} บาท</div>
              <p className="text-sm text-muted-foreground">{f.use}</p>
              <Button size="sm" variant="outline" onClick={() => open(f)}>ดูและปรับยอด</Button>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader><CardTitle>ประวัติการปรับยอด</CardTitle></CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">ยังไม่มีประวัติ</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table className="min-w-[640px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>กอง</TableHead>
                    <TableHead className="text-right">เดิม</TableHead>
                    <TableHead className="text-right">ใหม่</TableHead>
                    <TableHead>เหตุผล</TableHead>
                    <TableHead>ผู้ทำ</TableHead>
                    <TableHead>เวลา</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((h, i) => (
                    <TableRow key={i}>
                      <TableCell>{name(h.fundId)}</TableCell>
                      <TableCell className="text-right">{formatBaht(h.from)}</TableCell>
                      <TableCell className="text-right">{formatBaht(h.to)}</TableCell>
                      <TableCell className="whitespace-normal">{h.reason}</TableCell>
                      <TableCell>{h.by}</TableCell>
                      <TableCell>{fmtDateTime(h.at)}</TableCell>
                      <TableCell>
                        {h.requestId && (
                          <Link className="underline" to={`/s/${shopId}/money/requests/${h.requestId}`}>ดูคำขอ</Link>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <Dialog open={!!fund} onOpenChange={(o) => !o && setFund(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{fund?.name}</DialogTitle>
            <DialogDescription>ยอดปัจจุบัน {fund ? formatBaht(fund.balance) : ''} บาท</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="fd-balance">ยอดคงเหลือใหม่ (บาท)</Label>
              <Input id="fd-balance" type="number" step="0.01" inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="fd-reason">เหตุผลที่ปรับ</Label>
              <Textarea id="fd-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <ErrorText text={err ?? act.error} />
          </div>
          <DialogFooter>
            <Button onClick={save} disabled={act.pending}>บันทึกยอด</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

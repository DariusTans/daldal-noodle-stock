import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PlusIcon } from 'lucide-react';
import { ROUND_STATUS_LABEL, buildOpeningCsv, roundStatus, DomainError, type RoundStatus } from '@/domain';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { downloadText } from '../../lib/download';
import { fmtDate, todayBangkok } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText } from './common';

export function RoundList() {
  const { shopId, state } = useShop();
  const nav = useNavigate();
  const create = useAction();
  const exp = useAction();
  const [creating, setCreating] = useState(false);
  const [date, setDate] = useState(todayBangkok());
  const [exportDate, setExportDate] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const rounds = Object.values(state.rounds).sort((a, b) => b.date.localeCompare(a.date));
  const open = (d: string) => nav(`/s/${shopId}/stock/${d}`);

  const doCreate = async () => {
    if (await create.run('createRound', { date }, 'สร้างรอบแล้ว')) {
      setCreating(false);
      open(date);
    }
  };
  const doExport = async () => {
    if (!exportDate) return;
    setExportError(null);
    try {
      downloadText(`daldal-opening-stock-${exportDate}.csv`, buildOpeningCsv(state, exportDate));
    } catch (e) {
      setExportError(e instanceof DomainError ? e.message : 'ดาวน์โหลดไม่สำเร็จ');
      return;
    }
    if (await exp.run('recordExport', { date: exportDate }, 'ดาวน์โหลดไฟล์แล้ว')) setExportDate(null);
  };

  const action = (d: string, st: RoundStatus) =>
    st === 'readyToExport' || st === 'exported' ? (
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" onClick={() => { setExportError(null); setExportDate(d); }}>
          {st === 'exported' ? 'ส่งออกอีกครั้ง' : 'ส่งออก CSV'}
        </Button>
        <Button size="sm" variant="outline" onClick={() => open(d)}>
          {st === 'exported' ? 'ดูรายละเอียด' : 'เปิดรอบ'}
        </Button>
      </div>
    ) : (
      <Button size="sm" variant="outline" onClick={() => open(d)}>
        เปิดรอบ
      </Button>
    );

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">เติมสต็อก</h1>
        <Button onClick={() => { create.setError(null); setCreating(true); }}>
          <PlusIcon /> สร้างรอบเติมสต็อก
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>วันที่เปิดร้าน</TableHead>
              <TableHead>สถานะ</TableHead>
              <TableHead className="text-right">ขั้นต่อไป</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rounds.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="text-center text-muted-foreground">
                  ยังไม่มีรอบเติมสต็อก
                </TableCell>
              </TableRow>
            )}
            {rounds.map((r) => {
              const st = roundStatus(r);
              return (
                <TableRow key={r.date}>
                  <TableCell>{fmtDate(r.date)}</TableCell>
                  <TableCell>
                    <Badge variant={st === 'exported' ? 'secondary' : 'outline'}>{ROUND_STATUS_LABEL[st]}</Badge>
                  </TableCell>
                  <TableCell className="text-right">{action(r.date, st)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>สร้างรอบเติมสต็อก</DialogTitle>
            <DialogDescription>หากมีรอบของวันที่นั้นอยู่แล้ว ให้เปิดรอบเดิมจากรายการ</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="round-date">วันที่เปิดร้าน</Label>
            <Input id="round-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <ErrorText text={create.error} />
          </div>
          <DialogFooter>
            <Button onClick={doCreate} disabled={create.pending || !date}>สร้างรอบ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!exportDate} onOpenChange={(o) => !o && setExportDate(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ส่งออก CSV</DialogTitle>
            <DialogDescription>
              ไฟล์จะใช้ยอดเปิดร้านที่บันทึกไว้ของรอบ {exportDate ? fmtDate(exportDate) : ''}
            </DialogDescription>
          </DialogHeader>
          <ErrorText text={exportError ?? exp.error} />
          <DialogFooter>
            <Button onClick={doExport} disabled={exp.pending}>ดาวน์โหลด CSV</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

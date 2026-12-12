import { Link } from 'react-router';
import { ChevronRight, Download, PlusIcon } from 'lucide-react';
import { ROUND_STATUS_LABEL, roundStatus, type RoundStatus } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { PageHeader } from '../../components/PageHeader';
import { StatusChip } from '../../components/StatusChip';
import { ROUND_TONE } from '../../lib/status';
import { fmtDate } from '../../lib/format';
import { useShop } from '../../state';
import { useCreateRound } from './CreateRound';
import { useCsvExport } from './ExportCsv';

export function RoundList() {
  const { shopId, state, me } = useShop();
  const create = useCreateRound();
  const csv = useCsvExport();
  const rounds = Object.values(state.rounds).sort((a, b) => b.date.localeCompare(a.date));
  const to = (d: string) => `/s/${shopId}/stock/${d}`;

  const action = (d: string, st: RoundStatus) => {
    const open = (label: string) => (
      <Button size="sm" variant="outline" asChild>
        <Link to={to(d)}>{label} <ChevronRight /></Link>
      </Button>
    );
    if (st === 'exported')
      return (
        <>
          {open('ดูรายละเอียด')}
          <Button size="sm" variant="outline" onClick={() => csv.start(d)}><Download /> ส่งออกอีกครั้ง</Button>
        </>
      );
    if (st === 'readyToExport')
      return (
        <>
          {open('เปิดรอบ')}
          <Button size="sm" onClick={() => csv.start(d)}><Download /> ส่งออก CSV</Button>
        </>
      );
    return open('เปิดรอบ');
  };

  return (
    <section className="space-y-6">
      <PageHeader
        title="เติมสต็อก"
        description="สร้างรอบตามวันที่เปิดร้าน หรือเปิดรอบที่ทำค้างไว้"
        actions={<Button onClick={create.start}><PlusIcon /> สร้างรอบเติมสต็อก</Button>}
      />
      <Card className="gap-0 pb-0">
        <CardHeader className="pb-4">
          <CardTitle className="card-title-lg">รอบเติมสต็อก</CardTitle>
          <CardDescription>{me.shopName}</CardDescription>
        </CardHeader>
        <Table>
          <TableHeader className="sr-only">
            <TableRow>
              <TableHead>วันที่เปิดร้าน</TableHead>
              <TableHead>สถานะ</TableHead>
              <TableHead>การทำงาน</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rounds.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="py-10 text-center text-muted-foreground">
                  ยังไม่มีรอบเติมสต็อก กด “สร้างรอบเติมสต็อก” เพื่อเริ่ม
                </TableCell>
              </TableRow>
            )}
            {rounds.map((r) => {
              const st = roundStatus(r);
              return (
                <TableRow key={r.date} className="max-sm:flex max-sm:flex-wrap max-sm:items-center">
                  <TableCell className="w-44 pl-5 font-medium max-sm:w-auto max-sm:flex-1">{fmtDate(r.date)}</TableCell>
                  <TableCell className="max-sm:pr-5">
                    <StatusChip tone={ROUND_TONE[st]}>{ROUND_STATUS_LABEL[st]}</StatusChip>
                  </TableCell>
                  <TableCell className="pr-5 max-sm:w-full max-sm:pt-0 max-sm:pl-5">
                    <div className="flex flex-wrap gap-2 sm:justify-end">{action(r.date, st)}</div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
      {create.dialog}
      {csv.dialog}
    </section>
  );
}

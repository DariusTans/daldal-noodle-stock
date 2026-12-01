import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { REQUEST_STATUS_LABEL, formatBaht, type RequestStatus } from '@/domain';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
import { fmtDate, fmtDateTime } from '../../lib/format';
import { useShop } from '../../state';
import { EvidenceLink } from '../stock/common';
import { ApproveDialog, PayDialog, RequestFormDialog, ReturnDialog } from './dialogs';

const NEXT: Record<RequestStatus, string> = {
  review: 'ผู้อนุมัติพิจารณาคำขอ',
  returned: 'ผู้ขอจ่ายแก้ไขแล้วส่งพิจารณาใหม่',
  due: 'ผู้จ่ายเงินบันทึกจ่ายและแนบหลักฐาน',
  paid: 'เสร็จสิ้น',
};

const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex justify-between gap-4 border-b py-2 text-sm last:border-0">
    <dt className="text-muted-foreground">{k}</dt>
    <dd className="text-right break-words">{v}</dd>
  </div>
);

export function RequestDetail() {
  const { id } = useParams();
  const { shopId, state } = useShop();
  const [dlg, setDlg] = useState<'edit' | 'approve' | 'return' | 'pay' | null>(null);
  const q = state.requests.find((r) => r.id === id);
  if (!q)
    return (
      <p className="py-8 text-center text-muted-foreground">
        ไม่พบคำขอจ่าย <Link className="underline" to={`/s/${shopId}/money`}>กลับไปรายการ</Link>
      </p>
    );
  const close = () => setDlg(null);
  const bill = q.purchaseRef
    ? state.rounds[q.purchaseRef.round]?.purchases.find((x) => x.id === q.purchaseRef!.purchaseId)
    : undefined;
  const fundName = (fid: string) => state.funds.find((f) => f.id === fid)?.name ?? fid;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/s/${shopId}/money`} className="text-sm text-muted-foreground underline">เงินร้าน</Link>
        <h1 className="text-xl font-semibold">{q.code}</h1>
        <Badge variant="outline">{REQUEST_STATUS_LABEL[q.status]}</Badge>
      </div>
      <Card>
        <CardHeader><CardTitle>{q.title}</CardTitle></CardHeader>
        <CardContent>
          <dl>
            <Row k="ผู้รับเงิน / ร้านค้า" v={q.payee} />
            <Row k="จำนวนเงิน" v={`${formatBaht(q.amount)} บาท`} />
            <Row k="กำหนดจ่าย" v={fmtDate(q.due)} />
            {bill?.evidenceName && (
              <Row k="หลักฐานบิลซื้อ" v={<EvidenceLink evidenceId={bill.evidenceId} name={bill.evidenceName} />} />
            )}
            {q.returnReason && <Row k="เหตุผลที่ส่งกลับ" v={q.returnReason} />}
            {q.paid && (
              <>
                <Row k="วันที่จ่าย" v={fmtDate(q.paid.date)} />
                <Row k="จ่ายจากกอง" v={fundName(q.paid.fundId)} />
                <Row k="หลักฐานจ่าย" v={<EvidenceLink evidenceId={q.paid.evidenceId} name={q.paid.evidenceName} />} />
              </>
            )}
          </dl>
          {q.purchaseRef && (
            <p className="py-2 text-sm">
              <Link className="underline" to={`/s/${shopId}/stock/${q.purchaseRef.round}`}>ดูบิลซื้อ</Link>
            </p>
          )}
          <p className="mt-3 text-sm">
            <span className="font-medium">ผู้ทำต่อ</span>: {NEXT[q.status]}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {q.status === 'review' && (
              <>
                <Button onClick={() => setDlg('approve')}>อนุมัติคำขอ</Button>
                <Button variant="outline" onClick={() => setDlg('return')}>ส่งกลับแก้ไข</Button>
              </>
            )}
            {q.status === 'returned' && <Button onClick={() => setDlg('edit')}>แก้ไขคำขอ</Button>}
            {q.status === 'due' && <Button onClick={() => setDlg('pay')}>บันทึกจ่าย</Button>}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>ประวัติรายการ</CardTitle></CardHeader>
        <CardContent>
          <ol className="space-y-2 text-sm">
            {[...q.events].reverse().map((e, i) => (
              <li key={i} className="border-b pb-2 last:border-0">
                <div className="font-medium">{e.action}</div>
                {e.note && <div>{e.note}</div>}
                <div className="text-xs text-muted-foreground">{e.by} · {fmtDateTime(e.at)}</div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
      <RequestFormDialog open={dlg === 'edit'} onClose={close} request={q} />
      <ApproveDialog open={dlg === 'approve'} onClose={close} request={q} />
      <ReturnDialog open={dlg === 'return'} onClose={close} request={q} />
      <PayDialog open={dlg === 'pay'} onClose={close} request={q} />
    </section>
  );
}

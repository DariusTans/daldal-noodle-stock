import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { NEXT_ACTOR, REQUEST_STATUS_LABEL, formatBaht, isOverdue } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Panel } from '../../components/Panel';
import { StatusChip } from '../../components/StatusChip';
import { REQUEST_TONE } from '../../lib/status';
import { fmtDate, fmtDateTime, todayBangkok } from '../../lib/format';
import { useShop } from '../../state';
import { EvidenceLink } from '../stock/common';
import { ApproveDialog, PayDialog, RequestFormDialog, ReturnDialog } from './dialogs';

const Item = ({ k, children, wide, strong }: { k: string; children: ReactNode; wide?: boolean; strong?: boolean }) => (
  <div className={wide ? 'col-span-2' : undefined}>
    <dt className="text-sm text-muted-foreground">{k}</dt>
    <dd className={`mt-0.5 break-words ${strong ? 'font-semibold' : ''}`}>{children}</dd>
  </div>
);

/**
 * Prototype request detail: right drawer (D-7). Used over the money list (bound to
 * /money/requests/:id) and over a round ("เปิดคำขอจ่าย" from a bill).
 */
export function RequestDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { shopId, state } = useShop();
  const [dlg, setDlg] = useState<'edit' | 'approve' | 'return' | 'pay' | null>(null);
  const q = id ? state.requests.find((r) => r.id === id) : undefined;
  const close = () => setDlg(null);

  if (id && !q)
    return (
      <Panel
        open
        onClose={onClose}
        title="ไม่พบคำขอจ่าย"
        description="คำขอนี้อาจถูกลบหรือลิงก์ไม่ถูกต้อง"
        footer={<Button variant="outline" onClick={onClose}>กลับไปรายการ</Button>}
      />
    );

  const bill = q?.purchaseRef
    ? state.rounds[q.purchaseRef.round]?.purchases.find((x) => x.id === q.purchaseRef!.purchaseId)
    : undefined;
  const fundName = (fid: string) => state.funds.find((f) => f.id === fid)?.name ?? fid;

  const actions =
    q?.status === 'review' ? (
      <>
        <Button variant="outline" onClick={() => setDlg('return')}>ส่งกลับแก้ไข</Button>
        <Button onClick={() => setDlg('approve')}>อนุมัติคำขอ</Button>
      </>
    ) : q?.status === 'returned' ? (
      <Button onClick={() => setDlg('edit')}>แก้ไขคำขอ</Button>
    ) : q?.status === 'due' ? (
      <Button onClick={() => setDlg('pay')}>บันทึกจ่าย</Button>
    ) : null;

  return (
    <>
      <Panel
        open={!!q}
        onClose={onClose}
        title={q ? `${q.code} · ${q.title}` : ''}
        description={q && <StatusChip tone={REQUEST_TONE[q.status]}>{REQUEST_STATUS_LABEL[q.status]}</StatusChip>}
        footer={
          <>
            <Button variant="outline" onClick={onClose}>ปิด</Button>
            {actions}
          </>
        }
      >
        {q && (
          <div className="space-y-5">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
              <Item k="ผู้รับเงิน">{q.payee}</Item>
              <Item k="จำนวนเงิน">{formatBaht(q.amount)} บาท</Item>
              <Item k="กำหนดจ่าย">
                {fmtDate(q.due)}
                {isOverdue(q, todayBangkok()) && <span className="ml-2 text-xs font-medium text-attention-text">ถึงกำหนด</span>}
              </Item>
              <Item k="ผู้ทำต่อ" strong>{NEXT_ACTOR[q.status]}</Item>
              {q.paid && (
                <>
                  <Item k="วันที่จ่าย">{fmtDate(q.paid.date)}</Item>
                  <Item k="หลักฐานการจ่าย"><EvidenceLink evidenceId={q.paid.evidenceId} name={q.paid.evidenceName} /></Item>
                  <Item k="จ่ายจากกอง">{fundName(q.paid.fundId)}</Item>
                </>
              )}
              {q.returnReason && <Item k="เหตุผลที่ส่งกลับ" wide>{q.returnReason}</Item>}
              {q.purchaseRef && (
                <Item k="บิลซื้ออ้างอิง" wide>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {bill?.evidenceName ? <EvidenceLink evidenceId={bill.evidenceId} name={bill.evidenceName} /> : <span>ไม่มีไฟล์บิล</span>}
                    <Link className="inline-flex items-center text-sm text-primary-text hover:underline" to={`/s/${shopId}/stock/${q.purchaseRef.round}`} onClick={onClose}>
                      ดูรอบ {fmtDate(q.purchaseRef.round)} <ChevronRight className="size-4" />
                    </Link>
                  </span>
                </Item>
              )}
            </dl>
            <section className="border-t pt-4">
              <h3 className="mb-2 font-semibold">ประวัติรายการ</h3>
              <ol className="space-y-3">
                {[...q.events].reverse().map((e, i) => (
                  <li key={i} className="relative border-l-2 border-border pl-4 text-sm">
                    <span className="absolute top-1.5 -left-[5px] size-2 rounded-full bg-primary" aria-hidden />
                    <div className="font-medium">{e.action}</div>
                    {e.note && <div className="text-muted-foreground">{e.note}</div>}
                    <div className="text-xs text-muted-foreground">{e.by} · {fmtDateTime(e.at)}</div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </Panel>
      {q && (
        <>
          <RequestFormDialog open={dlg === 'edit'} onClose={close} request={q} />
          <ApproveDialog open={dlg === 'approve'} onClose={close} request={q} />
          <ReturnDialog open={dlg === 'return'} onClose={close} request={q} />
          <PayDialog open={dlg === 'pay'} onClose={close} request={q} />
        </>
      )}
    </>
  );
}

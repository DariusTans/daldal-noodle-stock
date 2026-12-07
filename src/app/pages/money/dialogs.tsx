import { useEffect, useState } from 'react';
import { FileText, Paperclip } from 'lucide-react';
import { formatBaht, toSatang, type FundId, type PayRequest, type RequestDraft } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Panel } from '../../components/Panel';
import { moneyInput, todayBangkok } from '../../lib/format';
import { useAction, useBackend, useShop } from '../../state';
import { ErrorText, NativeSelect } from '../stock/common';

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const samplePng = () => {
  const bin = atob(PNG_B64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new File([bytes], 'sample-evidence.png', { type: 'image/png' });
};

const Field = ({ id, label, children, className }: { id: string; label: string; children: React.ReactNode; className?: string }) => (
  <div className={`space-y-1.5 ${className ?? ''}`}>
    <Label htmlFor={id}>{label}</Label>
    {children}
  </div>
);

/** Create (no request), create from a bill (draft) or edit and resubmit a returned request. */
export function RequestFormDialog({
  open, onClose, request, draft, kind = 'drawer',
}: {
  open: boolean;
  onClose: () => void;
  request?: PayRequest;
  draft?: RequestDraft | null;
  kind?: 'drawer' | 'dialog';
}) {
  const act = useAction();
  const [f, setF] = useState({ title: '', payee: '', amount: '', due: todayBangkok() });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    act.setError(null);
    setErr(null);
    if (request)
      setF({ title: request.title, payee: request.payee, amount: moneyInput(request.amount), due: request.due });
    else if (draft)
      setF({ title: draft.title, payee: draft.payee, amount: moneyInput(draft.amount), due: todayBangkok() });
    else setF({ title: '', payee: '', amount: '', due: todayBangkok() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  const submit = async () => {
    setErr(null);
    const baht = Number(f.amount);
    if (!f.title.trim()) return setErr('ต้องระบุชื่อรายการ');
    if (!f.payee.trim()) return setErr('ต้องระบุผู้รับเงิน');
    if (!(baht > 0)) return setErr('ยอดเงินต้องมากกว่า 0');
    if (!f.due) return setErr('ต้องระบุกำหนดจ่าย');
    const body = { title: f.title, payee: f.payee, amount: toSatang(baht), due: f.due };
    let ok: boolean;
    if (request) {
      ok = await act.run('updateRequest', { id: request.id, ...body });
      if (ok) ok = await act.run('submitRequest', { id: request.id }, 'ส่งคำขอให้พิจารณาอีกครั้งแล้ว');
    } else
      ok = await act.run(
        'createRequest',
        { ...body, ...(draft ? { purchaseRef: draft.ref } : {}) },
        'ส่งคำขอให้พิจารณาแล้ว',
      );
    if (ok) onClose();
  };
  const description = request
    ? `${request.code} · แก้ไขแล้วส่งให้ผู้อนุมัติพิจารณาอีกครั้ง`
    : draft
      ? `อ้างอิงบิล ${draft.evidenceName ?? 'ไม่มีไฟล์แนบ'}`
      : 'ระบุผู้รับเงิน จำนวนเงิน และวันที่ต้องจ่าย';
  return (
    <Panel
      open={open}
      onClose={onClose}
      kind={kind}
      title={request ? 'แก้ไขคำขอจ่าย' : 'สร้างคำขอจ่าย'}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" form="rq-form" disabled={act.pending}>ส่งพิจารณา</Button>
        </>
      }
    >
      <form id="rq-form" noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field id="rq-title" label="รายการที่จะจ่าย" className="sm:col-span-2">
          <Input id="rq-title" autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field id="rq-payee" label="ผู้รับเงิน / ร้านค้า" className="sm:col-span-2">
          <Input id="rq-payee" value={f.payee} onChange={(e) => set({ payee: e.target.value })} />
        </Field>
        <Field id="rq-amount" label="จำนวนเงิน (บาท)">
          <Input id="rq-amount" type="number" min="0" step="0.01" inputMode="decimal" value={f.amount}
            onFocus={(e) => e.target.select()} onChange={(e) => set({ amount: e.target.value })} />
        </Field>
        <Field id="rq-due" label="กำหนดจ่าย">
          <Input id="rq-due" type="date" value={f.due} onChange={(e) => set({ due: e.target.value })} />
        </Field>
        <div className="sm:col-span-2"><ErrorText text={err ?? act.error} /></div>
      </form>
    </Panel>
  );
}

export function ApproveDialog({ open, onClose, request }: { open: boolean; onClose: () => void; request: PayRequest }) {
  const act = useAction();
  useEffect(() => {
    if (open) act.setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return (
    <Panel
      kind="dialog"
      role="alertdialog"
      open={open}
      onClose={onClose}
      title="อนุมัติคำขอจ่าย"
      description={`คำขอ ${request.code} จะย้ายไปอยู่ในรายการรอจ่าย`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button
            disabled={act.pending}
            onClick={async () => (await act.run('approveRequest', { id: request.id }, 'อนุมัติคำขอแล้ว')) && onClose()}
          >
            ยืนยันอนุมัติ
          </Button>
        </>
      }
    >
      <ErrorText text={act.error} />
    </Panel>
  );
}

export function ReturnDialog({ open, onClose, request }: { open: boolean; onClose: () => void; request: PayRequest }) {
  const act = useAction();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (open) { setReason(''); setErr(null); act.setError(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const submit = async () => {
    setErr(null);
    if (!reason.trim()) return setErr('ต้องระบุเหตุผลที่ส่งกลับ');
    if (await act.run('returnRequest', { id: request.id, reason }, 'ส่งคำขอกลับแก้ไขแล้ว')) onClose();
  };
  return (
    <Panel
      open={open}
      onClose={onClose}
      title="ส่งคำขอกลับแก้ไข"
      description={request.title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" form="rt-form" disabled={act.pending}>ส่งกลับ</Button>
        </>
      }
    >
      <form id="rt-form" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field id="rt-reason" label="เหตุผล">
          <Input id="rt-reason" autoFocus value={reason} placeholder="บอกผู้ขอจ่ายว่าต้องแก้อะไร" onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorText text={err ?? act.error} />
      </form>
    </Panel>
  );
}

export function PayDialog({ open, onClose, request }: { open: boolean; onClose: () => void; request: PayRequest }) {
  const { shopId, state } = useShop();
  const { api } = useBackend();
  const act = useAction();
  const [date, setDate] = useState(todayBangkok());
  const [fundId, setFundId] = useState<FundId>('working');
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) { setDate(todayBangkok()); setFundId('working'); setFile(null); setErr(null); act.setError(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const fund = state.funds.find((x) => x.id === fundId);
  const negative = !!fund && fund.balance - request.amount < 0;

  const pick = (f: File | null | undefined) => {
    setErr(null);
    act.setError(null);
    if (!f) return setFile(null);
    if (!TYPES.includes(f.type)) return setErr('แนบได้เฉพาะรูป JPG, PNG, WebP หรือ PDF');
    if (f.size > MAX_BYTES) return setErr('ไฟล์ใหญ่เกิน 5 MB');
    setFile(f);
  };
  const submit = async () => {
    setErr(null);
    if (!date) return setErr('ต้องระบุวันที่จ่าย');
    if (!file) return setErr('ต้องแนบหลักฐานการจ่าย');
    setBusy(true);
    try {
      const evidenceId = await api.uploadEvidence(shopId, file);
      if (await act.run('payRequest', { id: request.id, date, fundId, evidenceId }, 'บันทึกจ่ายพร้อมหลักฐานแล้ว')) onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'อัปโหลดไฟล์ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      open={open}
      onClose={onClose}
      title="บันทึกจ่าย"
      description={`${request.title} · จ่ายเต็มจำนวน ${formatBaht(request.amount)} บาท`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" form="pay-form" disabled={busy || act.pending}>ยืนยันบันทึกจ่าย</Button>
        </>
      }
    >
      <form id="pay-form" noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field id="pay-date" label="วันที่จ่าย">
          <Input id="pay-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field id="pay-fund" label="จ่ายจากกอง">
          <NativeSelect id="pay-fund" className="h-11 rounded-xl" value={fundId} onChange={(e) => setFundId(e.target.value as FundId)}>
            {state.funds.map((x) => (
              <option key={x.id} value={x.id}>{x.name} (คงเหลือ {formatBaht(x.balance)} บาท)</option>
            ))}
          </NativeSelect>
        </Field>
        {negative && (
          <p role="status" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm sm:col-span-2">
            ยอดกองเงินจะติดลบหลังจ่าย
          </p>
        )}
        <Field id="pay-file" label="แนบหลักฐานจ่าย" className="sm:col-span-2">
          <Input id="pay-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => pick(e.target.files?.[0])} />
        </Field>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          {state.demo && (
            <Button type="button" variant="outline" onClick={() => pick(samplePng())}>
              <FileText /> ใช้หลักฐานตัวอย่าง
            </Button>
          )}
          {file && (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <Paperclip className="size-4" aria-hidden /> แนบแล้ว · {file.name}
            </span>
          )}
        </div>
        <div className="sm:col-span-2"><ErrorText text={err ?? act.error} /></div>
      </form>
    </Panel>
  );
}

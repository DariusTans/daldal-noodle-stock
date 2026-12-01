import { useEffect, useState } from 'react';
import { formatBaht, toSatang, type FundId, type PayRequest } from '@/domain';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Textarea } from '@/app/components/ui/textarea';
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

export interface PurchaseRefInit {
  title: string;
  payee: string;
  amount: number;
  ref: { round: string; purchaseId: string };
}

/** Create (no request) or edit and resubmit a returned request. */
export function RequestFormDialog({
  open, onClose, request, init,
}: {
  open: boolean;
  onClose: () => void;
  request?: PayRequest;
  init?: PurchaseRefInit | null;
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
    else if (init)
      setF({ title: init.title, payee: init.payee, amount: moneyInput(init.amount), due: todayBangkok() });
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
      if (ok) ok = await act.run('submitRequest', { id: request.id }, 'ส่งพิจารณาแล้ว');
    } else
      ok = await act.run(
        'createRequest',
        { ...body, ...(init ? { purchaseRef: { round: init.ref.round, purchaseId: init.ref.purchaseId } } : {}) },
        'ส่งคำขอจ่ายแล้ว',
      );
    if (ok) onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{request ? 'แก้ไขคำขอ' : 'สร้างคำขอจ่าย'}</DialogTitle>
          <DialogDescription>กรอกรายละเอียดแล้วส่งให้ผู้อนุมัติพิจารณา</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="rq-title">รายการที่จะจ่าย</Label>
            <Input id="rq-title" value={f.title} onChange={(e) => set({ title: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rq-payee">ผู้รับเงิน / ร้านค้า</Label>
            <Input id="rq-payee" value={f.payee} onChange={(e) => set({ payee: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rq-amount">จำนวนเงิน (บาท)</Label>
            <Input id="rq-amount" type="number" min="0" step="0.01" inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rq-due">กำหนดจ่าย</Label>
            <Input id="rq-due" type="date" value={f.due} onChange={(e) => set({ due: e.target.value })} />
          </div>
          <ErrorText text={err ?? act.error} />
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={act.pending}>ส่งพิจารณา</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ApproveDialog({ open, onClose, request }: { open: boolean; onClose: () => void; request: PayRequest }) {
  const act = useAction();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>อนุมัติคำขอ</DialogTitle>
          <DialogDescription>
            {request.code} · {request.title} · {formatBaht(request.amount)} บาท
          </DialogDescription>
        </DialogHeader>
        <ErrorText text={act.error} />
        <DialogFooter>
          <Button
            disabled={act.pending}
            onClick={async () => (await act.run('approveRequest', { id: request.id }, 'อนุมัติแล้ว')) && onClose()}
          >
            ยืนยันอนุมัติ
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>ส่งกลับแก้ไข</DialogTitle>
          <DialogDescription>บอกผู้ขอจ่ายว่าต้องแก้ไขอะไร</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="rt-reason">เหตุผล</Label>
          <Textarea id="rt-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <ErrorText text={err ?? act.error} />
        <DialogFooter>
          <Button
            disabled={act.pending}
            onClick={async () => {
              if (!reason.trim()) return setErr('ต้องระบุเหตุผลที่ส่งกลับ');
              if (await act.run('returnRequest', { id: request.id, reason }, 'ส่งกลับแล้ว')) onClose();
            }}
          >
            ส่งกลับ
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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

  const pick = (f: File | undefined) => {
    setErr(null);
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
      if (await act.run('payRequest', { id: request.id, date, fundId, evidenceId }, 'บันทึกจ่ายแล้ว')) onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'อัปโหลดไฟล์ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>บันทึกจ่าย</DialogTitle>
          <DialogDescription>
            {request.code} · {formatBaht(request.amount)} บาท
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="pay-date">วันที่จ่าย</Label>
            <Input id="pay-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pay-fund">จ่ายจากกอง</Label>
            <NativeSelect id="pay-fund" value={fundId} onChange={(e) => setFundId(e.target.value as FundId)}>
              {state.funds.map((x) => (
                <option key={x.id} value={x.id}>{x.name} (คงเหลือ {formatBaht(x.balance)} บาท)</option>
              ))}
            </NativeSelect>
          </div>
          {negative && (
            <p role="status" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
              ยอดกองเงินจะติดลบ
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor="pay-file">แนบหลักฐานจ่าย</Label>
            <Input id="pay-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => pick(e.target.files?.[0])} />
            {file && <p className="text-xs text-muted-foreground">แนบแล้ว: {file.name}</p>}
            {state.demo && (
              <Button type="button" size="sm" variant="outline" onClick={() => setFile(samplePng())}>
                ใช้หลักฐานตัวอย่าง
              </Button>
            )}
          </div>
          <ErrorText text={err ?? act.error} />
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={busy || act.pending}>ยืนยันบันทึกจ่าย</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

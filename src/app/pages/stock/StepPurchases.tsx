import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, PlusIcon } from 'lucide-react';
import { formatBaht, plannedVendor, purchasesTotal, requestDraftFromPurchase, toSatang, type Purchase, type RequestDraft, type Round } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/app/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { fmtQty, moneyInput } from '../../lib/format';
import { useAction, useBackend, useShop } from '../../state';
import { ErrorText, EvidenceLink, NativeSelect } from './common';
import { ScanBill } from './ScanBill';
import { RequestFormDialog } from '../money/dialogs';
import { RequestDrawer } from '../money/RequestDetail';

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

interface Form {
  id?: string;
  productId: string;
  vendorId: string;
  qty: string;
  amount: string;
  evidenceId: string | null;
  evidenceName: string | null;
  requestId: string | null;
}

export function StepPurchases({ round, onNext, onBack, readOnly }: {
  round: Round; onNext: () => void; onBack: () => void; readOnly?: boolean;
}) {
  const { shopId, state } = useShop();
  const { api } = useBackend();
  const act = useAction();
  const [form, setForm] = useState<Form | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  /** A-35: payment request create / detail open over the round instead of leaving it. */
  const [draft, setDraft] = useState<RequestDraft | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const date = round.date;
  const product = (id: string) => state.products.find((p) => p.id === id);
  const name = (id: string) => product(id)?.name ?? id;
  const vendor = (id: string) => state.vendors.find((v) => v.id === id)?.name ?? id;
  const total = purchasesTotal(round);
  const hasBills = round.purchases.length > 0;

  /** Products this round plans to buy come first in the picker. */
  const products = useMemo(() => {
    const active = state.products.filter((p) => p.active);
    const inPlan = new Set((round.posImport?.rows ?? []).map((r) => r.productId));
    return [...active.filter((p) => inPlan.has(p.id)), ...active.filter((p) => !inPlan.has(p.id))];
  }, [state.products, round.posImport]);

  const openNew = () => {
    act.setError(null);
    setLocalError(null);
    setFile(null);
    const p = products[0];
    setForm({
      productId: p?.id ?? '',
      vendorId: (p && plannedVendor(state, round, p.id)?.vendorId) ?? state.vendors[0]?.id ?? '',
      qty: '',
      amount: '',
      evidenceId: null,
      evidenceName: null,
      requestId: null,
    });
  };
  const openEdit = (pu: Purchase) => {
    act.setError(null);
    setLocalError(null);
    setFile(null);
    setForm({
      id: pu.id,
      productId: pu.productId,
      vendorId: pu.vendorId,
      qty: String(pu.qty),
      amount: moneyInput(pu.amount),
      evidenceId: pu.evidenceId,
      evidenceName: pu.evidenceName,
      requestId: pu.requestId,
    });
  };
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const unit = product(form?.productId ?? '')?.buyUnit ?? '';

  const pickFile = (f: File | undefined) => {
    setLocalError(null);
    if (!f) return setFile(null);
    if (!TYPES.includes(f.type)) return setLocalError('แนบได้เฉพาะรูป JPG, PNG, WebP หรือ PDF');
    if (f.size > MAX_BYTES) return setLocalError('ไฟล์ใหญ่เกิน 5 MB');
    setFile(f);
  };

  const submit = async () => {
    if (!form) return;
    setLocalError(null);
    const qty = Number(form.qty);
    const baht = Number(form.amount);
    if (!(qty > 0)) return setLocalError('จำนวนซื้อต้องมากกว่า 0');
    if (form.amount === '' || !(baht >= 0)) return setLocalError('กรอกยอดเงินในบิล');
    setBusy(true);
    try {
      const evidenceId = file ? await api.uploadEvidence(shopId, file) : undefined;
      const ok = await act.run(
        'savePurchase',
        {
          date,
          id: form.id,
          productId: form.productId,
          vendorId: form.vendorId,
          qty,
          amount: toSatang(baht),
          ...(evidenceId ? { evidenceId } : {}),
        },
        'บันทึกของที่ซื้อแล้ว',
      );
      if (ok) setForm(null);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'อัปโหลดไฟล์ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (form?.id && (await act.run('deletePurchase', { date, purchaseId: form.id }, 'ลบรายการแล้ว'))) {
      setConfirmDel(false);
      setForm(null);
    } else setConfirmDel(false);
  };

  const qtyText = (pu: Purchase) => fmtQty(pu.qty, product(pu.productId)?.buyUnit);

  return (
    <div className="space-y-4">
      <Card className="pb-5">
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle className="card-title-lg">ของที่ซื้อจริง</CardTitle>
            <CardDescription>จำนวนในบิลและของที่ได้จริงสำหรับคำนวณยอดพร้อมขาย</CardDescription>
          </div>
          {!readOnly && (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <ScanBill round={round} />
              <Button className="max-sm:flex-1" onClick={openNew}><PlusIcon /> กรอกของที่ซื้อ</Button>
            </div>
          )}
        </CardHeader>

        <CardContent className="px-0">
          {!hasBills && (
            <p className="mx-5 rounded-2xl border border-dashed py-10 text-center text-muted-foreground">
              ยังไม่มีรายการซื้อในรอบนี้
            </p>
          )}

          {hasBills && (
            <ul className="divide-y border-y sm:hidden">
              {round.purchases.map((pu) => (
                <li key={pu.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-muted"
                    onClick={() => openEdit(pu)}
                    aria-label={`เปิดบิล ${name(pu.productId)}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{name(pu.productId)}</span>
                      <span className="block text-sm text-muted-foreground">
                        {vendor(pu.vendorId)} · {qtyText(pu)}{pu.evidenceName ? ` · ${pu.evidenceName}` : ''}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatBaht(pu.amount)}</span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
              <li className="flex justify-between px-4 py-3 font-semibold">
                <span>รวมยอดบิล</span>
                <span className="tabular-nums">{formatBaht(total)} บาท</span>
              </li>
            </ul>
          )}

          {hasBills && (
            <div className="hidden overflow-x-auto sm:block">
              <Table className="min-w-[560px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">รายการ / ร้าน</TableHead>
                    <TableHead className="text-right">จำนวนซื้อ</TableHead>
                    <TableHead className="text-right">ยอดเงิน</TableHead>
                    <TableHead className="pr-5 text-right">บิล</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {round.purchases.map((pu) => (
                    <TableRow key={pu.id}>
                      <TableCell className="pl-5 whitespace-normal">
                        <div className="font-medium">{name(pu.productId)}</div>
                        <div className="text-xs text-muted-foreground">
                          {vendor(pu.vendorId)}
                          {pu.evidenceName && <> · <EvidenceLink evidenceId={pu.evidenceId} name={pu.evidenceName} /></>}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{qtyText(pu)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatBaht(pu.amount)} บาท</TableCell>
                      <TableCell className="pr-5 text-right">
                        <Button size="sm" variant="ghost" onClick={() => openEdit(pu)}>เปิดบิล <ChevronRight /></Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell className="pl-5 font-semibold">รวมยอดบิล</TableCell>
                    <TableCell />
                    <TableCell className="text-right font-semibold tabular-nums">{formatBaht(total)} บาท</TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>

        <CardFooter band className="justify-between">
          <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft /> แผนซื้อ</Button>
          <div className="flex items-center gap-3">
            {!hasBills && <span className="text-xs text-muted-foreground">บันทึกของที่ซื้ออย่างน้อย 1 รายการก่อน</span>}
            <Button onClick={onNext} disabled={!hasBills}>ตรวจยอดเปิดร้าน <ArrowRight /></Button>
          </div>
        </CardFooter>
      </Card>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'ตรวจบิลและของซื้อ' : 'บันทึกของที่ซื้อ'}</DialogTitle>
            <DialogDescription>กรอกของที่ได้รับจริงในหน่วยซื้อของสินค้า</DialogDescription>
          </DialogHeader>
          {form && (
            <fieldset disabled={readOnly} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pu-product">สินค้า / หน่วยซื้อ</Label>
                <NativeSelect
                  id="pu-product"
                  className="h-11"
                  value={form.productId}
                  onChange={(e) => {
                    const p = product(e.target.value);
                    set({ productId: e.target.value, vendorId: (p && plannedVendor(state, round, p.id)?.vendorId) ?? form.vendorId });
                  }}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} · {p.buyUnit || 'หน่วย'}</option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pu-vendor">ร้านที่ซื้อ</Label>
                <NativeSelect id="pu-vendor" className="h-11" value={form.vendorId} onChange={(e) => set({ vendorId: e.target.value })}>
                  {state.vendors.map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pu-qty">จำนวนซื้อจริง{unit ? ` (${unit})` : ''}</Label>
                <Input id="pu-qty" type="number" min="0" step="any" inputMode="decimal" value={form.qty} onChange={(e) => set({ qty: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pu-amount">ยอดเงินในบิล (บาท)</Label>
                <Input id="pu-amount" type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
              </div>
              {!readOnly && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="pu-file">แนบหลักฐานบิล</Label>
                  <Input id="pu-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => pickFile(e.target.files?.[0])} />
                </div>
              )}
              {form.evidenceName && !file && (
                <p className="text-sm text-muted-foreground sm:col-span-2">หลักฐาน: <EvidenceLink evidenceId={form.evidenceId} name={form.evidenceName} /></p>
              )}
              <div className="sm:col-span-2"><ErrorText text={localError ?? act.error} /></div>
            </fieldset>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setForm(null)}>{readOnly ? 'ปิด' : 'ยกเลิก'}</Button>
            {form?.id && (
              <>
                {form.requestId ? (
                  <Button variant="outline" onClick={() => { setRequestId(form.requestId); setForm(null); }}>
                    เปิดคำขอจ่าย
                  </Button>
                ) : (
                  !readOnly && (
                    <Button variant="outline" onClick={() => { setDraft(requestDraftFromPurchase(state, date, form.id!)); setForm(null); }}>
                      สร้างคำขอจ่าย
                    </Button>
                  )
                )}
                {!readOnly && <Button variant="destructive" onClick={() => setConfirmDel(true)} disabled={act.pending}>ลบ</Button>}
              </>
            )}
            {!readOnly && <Button onClick={submit} disabled={busy || act.pending}>ยืนยันข้อมูลบิล</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDel} onOpenChange={setConfirmDel}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ลบบิลนี้?</DialogTitle>
            <DialogDescription>ลบแล้วกู้คืนไม่ได้ ยอดเปิดร้านต้องตรวจใหม่</DialogDescription>
          </DialogHeader>
          <ErrorText text={act.error} />
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmDel(false)}>ยกเลิก</Button>
            <Button variant="destructive" onClick={remove} disabled={act.pending}>ยืนยันลบ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <RequestFormDialog kind="dialog" open={!!draft} onClose={() => setDraft(null)} draft={draft} />
      <RequestDrawer id={requestId} onClose={() => setRequestId(null)} />
    </div>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router';
import { plannedVendor, toSatang, formatBaht, type Purchase, type Round } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { fmtQty, moneyInput } from '../../lib/format';
import { useAction, useBackend, useShop } from '../../state';
import { ErrorText, EvidenceLink, NativeSelect } from './common';
import { ScanBill } from './ScanBill';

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

export function StepPurchases({ round, onNext }: { round: Round; onNext: () => void }) {
  const { shopId, state } = useShop();
  const { api } = useBackend();
  const nav = useNavigate();
  const act = useAction();
  const [form, setForm] = useState<Form | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const date = round.date;
  const products = state.products.filter((p) => p.active);
  const name = (id: string) => state.products.find((p) => p.id === id)?.name ?? id;
  const vendor = (id: string) => state.vendors.find((v) => v.id === id)?.name ?? id;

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
  const unit = state.products.find((p) => p.id === form?.productId)?.buyUnit ?? '';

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
        'บันทึกบิลแล้ว',
      );
      if (ok) setForm(null);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'อัปโหลดไฟล์ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (form?.id && (await act.run('deletePurchase', { date, purchaseId: form.id }, 'ลบรายการแล้ว')))
      {
      setConfirmDel(false);
      setForm(null);
    } else setConfirmDel(false);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>ของที่ซื้อจริง</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start">
            <ScanBill round={round} />
            <Button variant="outline" className="h-12 w-full text-base sm:h-10 sm:w-auto sm:text-sm" onClick={openNew}>
              กรอกของที่ซื้อ
            </Button>
          </div>
          {round.purchases.length > 0 && (
            <ul className="space-y-2 sm:hidden">
              {round.purchases.map((pu) => (
                <li key={pu.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-lg border bg-card p-3 text-left active:bg-muted"
                    onClick={() => openEdit(pu)}
                    aria-label={`เปิดบิล ${name(pu.productId)}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{name(pu.productId)}</span>
                      <span className="block text-sm text-muted-foreground">
                        {vendor(pu.vendorId)} · {fmtQty(pu.qty)}{pu.evidenceId ? ' · มีรูปบิล' : ''}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatBaht(pu.amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {round.purchases.length > 0 && (
            <div className="hidden overflow-x-auto rounded-lg border sm:block">
              <Table className="min-w-[480px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>สินค้า</TableHead>
                    <TableHead>ร้าน</TableHead>
                    <TableHead className="text-right">จำนวน</TableHead>
                    <TableHead className="text-right">ยอด (บาท)</TableHead>
                    <TableHead>หลักฐาน</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {round.purchases.map((pu) => (
                    <TableRow key={pu.id}>
                      <TableCell className="whitespace-normal">{name(pu.productId)}</TableCell>
                      <TableCell className="whitespace-normal">{vendor(pu.vendorId)}</TableCell>
                      <TableCell className="text-right">{fmtQty(pu.qty)}</TableCell>
                      <TableCell className="text-right">{formatBaht(pu.amount)}</TableCell>
                      <TableCell className="whitespace-normal"><EvidenceLink evidenceId={pu.evidenceId} name={pu.evidenceName} /></TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => openEdit(pu)}>เปิดบิล</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <Button className="h-12 w-full text-base sm:h-10 sm:w-auto sm:text-sm" onClick={onNext} disabled={round.purchases.length === 0}>
        ตรวจยอดเปิดร้าน
      </Button>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'บิลที่ซื้อ' : 'กรอกของที่ซื้อ'}</DialogTitle>
            <DialogDescription>ใส่จำนวนในหน่วยที่ซื้อ ยอดเงินเป็นบาท</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="pu-product">สินค้า / หน่วยซื้อ</Label>
                <NativeSelect
                  id="pu-product"
                  value={form.productId}
                  onChange={(e) => {
                    const p = state.products.find((x) => x.id === e.target.value);
                    set({ productId: e.target.value, vendorId: (p && plannedVendor(state, round, p.id)?.vendorId) ?? form.vendorId });
                  }}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.buyUnit})</option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="pu-vendor">ร้านที่ซื้อ</Label>
                <NativeSelect id="pu-vendor" value={form.vendorId} onChange={(e) => set({ vendorId: e.target.value })}>
                  {state.vendors.map((v) => (
                    <option key={v.id} value={v.id}>{v.name}</option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="pu-qty">จำนวนซื้อจริง{unit ? ` (${unit})` : ''}</Label>
                <Input id="pu-qty" type="number" min="0" step="any" inputMode="decimal" value={form.qty} onChange={(e) => set({ qty: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pu-amount">ยอดเงินในบิล (บาท)</Label>
                <Input id="pu-amount" type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pu-file">แนบหลักฐาน</Label>
                <Input id="pu-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => pickFile(e.target.files?.[0])} />
                {form.evidenceName && !file && (
                  <p className="text-xs text-muted-foreground">แนบแล้ว: <EvidenceLink evidenceId={form.evidenceId} name={form.evidenceName} /></p>
                )}
              </div>
              <ErrorText text={localError ?? act.error} />
            </div>
          )}
          <DialogFooter className="gap-2">
            {form?.id && (
              <>
                {form.requestId ? (
                  <Button variant="outline" onClick={() => nav(`/s/${shopId}/money/requests/${form.requestId}`)}>
                    ดูคำขอจ่าย
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => nav(`/s/${shopId}/money?fromPurchase=${date}:${form.id}`)}>
                    สร้างคำขอจ่าย
                  </Button>
                )}
                <Button variant="destructive" onClick={() => setConfirmDel(true)} disabled={act.pending}>ลบ</Button>
              </>
            )}
            <Button onClick={submit} disabled={busy || act.pending}>ยืนยันข้อมูลบิล</Button>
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
    </div>
  );
}

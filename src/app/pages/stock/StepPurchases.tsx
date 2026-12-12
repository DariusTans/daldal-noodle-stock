import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, PencilIcon, PlusIcon, ReceiptText, Trash2, TriangleAlert, XIcon } from 'lucide-react';
import {
  formatBaht, meetsPlan, plannedVendor, purchasesTotal, RECONCILE_LABEL, reconcileRows, requestDraftFromBill, roundBills, toSatang,
  type Bill, type Product, type RequestDraft, type Round,
} from '@/domain';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/app/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { cn } from '@/app/lib/utils';
import { fmtQty, moneyInput } from '../../lib/format';
import { useAction, useBackend, useShop } from '../../state';
import { DEFAULT_FUND, ErrorText, EvidenceLink, FundSelect, NativeSelect, type FundChoice } from './common';
import { Reconcile, STATUS_BADGE } from './Reconcile';
import { ScanBill } from './ScanBill';
import { RequestFormDialog } from '../money/dialogs';
import { RequestDrawer } from '../money/RequestDetail';

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const posUnit = (p?: Product) => p?.posUnit || 'หน่วย POS';

interface FormLine { key: string; id?: string; productId: string; qty: string; amount: string }
interface Form {
  /** Lines of the bill being edited; absent = a new bill. */
  replaces?: string[];
  vendorId: string;
  billNo: string;
  lines: FormLine[];
  evidenceId: string | null;
  evidenceName: string | null;
  /** The bill is paid through a payment request: no fund picker. */
  viaRequest: boolean;
  /** Fund to pay from on save; '' = not paid yet. */
  fundId: FundChoice;
  /** As saved, to preview only the difference the edit moves. */
  saved: { fund: FundChoice; amount: number } | null;
}
let lineSeq = 0;
const newKey = () => `l${++lineSeq}`;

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
  const [confirmDel, setConfirmDel] = useState<Bill | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [impactId, setImpactId] = useState<string>('');
  /** A-35: payment request create / detail open over the round instead of leaving it. */
  const [draft, setDraft] = useState<RequestDraft | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const date = round.date;
  const product = (id: string) => state.products.find((p) => p.id === id);
  const name = (id: string) => product(id)?.name ?? id;
  const vendor = (id: string) => state.vendors.find((v) => v.id === id)?.name ?? id;
  const fundName = (id: string) => state.funds.find((f) => f.id === id)?.name ?? id;
  const bills = useMemo(() => roundBills(round), [round]);
  const recon = useMemo(() => new Map(reconcileRows(state, date).map((r) => [r.productId, r])), [state, date]);
  const hasBills = bills.length > 0;
  const bill = bills.find((b) => b.key === selected) ?? bills[0] ?? null;

  /** "ครบตามแผน x/y": lines of a bill whose product is bought at least as planned, among lines in the plan. */
  const progress = (b: Bill) => {
    const inPlan = b.lines.filter((l) => recon.get(l.productId)?.status !== 'extra');
    return { done: inPlan.filter((l) => meetsPlan(recon.get(l.productId)!.status)).length, total: inPlan.length };
  };

  /** Products this round plans to buy come first in the picker. */
  const products = useMemo(() => {
    const active = state.products.filter((p) => p.active);
    const inPlan = new Set((round.posImport?.rows ?? []).map((r) => r.productId));
    return [...active.filter((p) => inPlan.has(p.id)), ...active.filter((p) => !inPlan.has(p.id))];
  }, [state.products, round.posImport]);

  const blankLine = (): FormLine => ({ key: newKey(), productId: products[0]?.id ?? '', qty: '', amount: '' });
  const reset = () => { act.setError(null); setLocalError(null); setFile(null); };
  const openNew = () => {
    reset();
    const p = products[0];
    setForm({
      vendorId: (p && plannedVendor(state, round, p.id)?.vendorId) ?? state.vendors[0]?.id ?? '',
      billNo: '', lines: [blankLine()], evidenceId: null, evidenceName: null,
      viaRequest: false, fundId: DEFAULT_FUND, saved: null,
    });
  };
  const openEdit = (b: Bill) => {
    reset();
    // older lines may mix funds; the form pays the whole bill from one
    const fund: FundChoice = b.funds[0] ?? '';
    setForm({
      replaces: b.lines.map((l) => l.id),
      vendorId: b.vendorId,
      billNo: b.no ?? '',
      lines: b.lines.map((l) => ({ key: newKey(), id: l.id, productId: l.productId, qty: String(l.qty), amount: moneyInput(l.amount) })),
      evidenceId: b.evidenceId, evidenceName: b.evidenceName,
      viaRequest: b.requestIds.length > 0, fundId: fund,
      saved: { fund, amount: b.lines.filter((l) => l.paidFund === fund).reduce((n, l) => n + l.amount, 0) },
    });
  };
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const setLine = (key: string, patch: Partial<FormLine>) =>
    setForm((f) => (f ? { ...f, lines: f.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) } : f));
  const formTotal = form?.lines.reduce((n, l) => n + (Number.isFinite(Number(l.amount)) ? Number(l.amount) : 0), 0) ?? 0;
  /** Satang this save still takes out of the chosen fund (an edit on the same fund moves only the difference). */
  const fundDelta = form ? (form.saved && form.saved.fund === form.fundId ? toSatang(formTotal) - form.saved.amount : toSatang(formTotal)) : undefined;
  /** Why the bill cannot be saved yet. */
  const blocker = (() => {
    if (!form) return null;
    if (!form.vendorId) return 'เลือกร้านที่ซื้อก่อน';
    if (form.lines.length === 0) return 'บิลต้องมีอย่างน้อย 1 รายการ';
    const bad = form.lines.findIndex((l) => !l.productId || !(Number(l.qty) > 0) || l.amount === '' || !(Number(l.amount) >= 0));
    return bad >= 0 ? `กรอกสินค้า จำนวน และยอดเงินของรายการที่ ${bad + 1} ให้ครบ` : null;
  })();

  const pickFile = (f: File | undefined) => {
    setLocalError(null);
    if (!f) return setFile(null);
    if (!TYPES.includes(f.type)) return setLocalError('แนบได้เฉพาะรูป JPG, PNG, WebP หรือ PDF');
    if (f.size > MAX_BYTES) return setLocalError('ไฟล์ใหญ่เกิน 5 MB');
    setFile(f);
  };

  const submit = async () => {
    if (!form || blocker) return;
    setLocalError(null);
    setBusy(true);
    try {
      const evidenceId = file ? await api.uploadEvidence(shopId, file) : undefined;
      const ok = await act.run(
        'saveBill',
        {
          date,
          vendorId: form.vendorId,
          billNo: form.billNo.trim() || null,
          fundId: form.viaRequest ? null : form.fundId || null,
          ...(form.replaces ? { replaces: form.replaces } : {}),
          ...(evidenceId ? { evidenceId } : {}),
          lines: form.lines.map((l) => ({
            ...(l.id ? { id: l.id } : {}), productId: l.productId, qty: Number(l.qty), amount: toSatang(Number(l.amount)),
          })),
        },
        form.replaces ? 'บันทึกการแก้บิลแล้ว' : `บันทึกบิลแล้ว ${form.lines.length} รายการ`,
      );
      if (ok) setForm(null);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'อัปโหลดไฟล์ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!confirmDel) return;
    if (await act.run('deleteBill', { date, purchaseIds: confirmDel.lines.map((l) => l.id) }, 'ลบบิลแล้ว')) {
      setConfirmDel(null);
      setSelected(null);
    }
  };

  const billTitle = (b: Bill) => b.no ?? 'บิลไม่มีเลขที่';
  const payText = (b: Bill) =>
    b.funds.length ? `จ่ายจาก${b.funds.map(fundName).join(', ')}`
      : b.requestIds.length ? 'จ่ายผ่านคำขอจ่าย' : 'ยังไม่จ่าย';

  const impact = bill ? (bill.lines.find((l) => l.productId === impactId) ?? bill.lines[0]) : undefined;
  const impactRow = impact ? recon.get(impact.productId) : undefined;
  const impactLeft = impact ? Math.max(0, round.posImport?.rows.find((r) => r.productId === impact.productId)?.left ?? 0) : 0;

  return (
    <div className="space-y-4">
      <Card className="pb-0">
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle className="card-title-lg">บิลในรอบนี้</CardTitle>
            <CardDescription>เลือกบิลเพื่อดูว่าซื้ออะไรไปบ้าง และผลต่อยอดเปิดร้าน</CardDescription>
          </div>
          {!readOnly && (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <ScanBill round={round} />
              <Button className="max-sm:flex-1" onClick={openNew}><PlusIcon /> เพิ่มบิล</Button>
            </div>
          )}
        </CardHeader>

        <CardContent className="px-0">
          {!hasBills ? (
            <p className="mx-5 mb-5 rounded-2xl border border-dashed py-10 text-center text-muted-foreground">
              ยังไม่มีบิลในรอบนี้ สแกนบิลหรือเพิ่มบิลเพื่อเริ่ม
            </p>
          ) : (
            <div className="grid border-t md:grid-cols-[17rem_1fr]">
              {/* bill list */}
              <div className="border-b bg-muted/40 md:border-r md:border-b-0">
                <div className="flex items-baseline justify-between border-b px-4 py-3">
                  <h3 className="font-semibold">บิลทั้งหมด ({bills.length})</h3>
                  <span className="text-xs text-muted-foreground tabular-nums">รวม {formatBaht(purchasesTotal(round))} บาท</span>
                </div>
                <ul className="flex gap-2 overflow-x-auto p-2 md:block md:space-y-1 md:overflow-visible" aria-label="บิลทั้งหมด">
                  {bills.map((b) => {
                    const on = b.key === bill?.key;
                    const pr = progress(b);
                    return (
                      <li key={b.key} className="shrink-0 max-md:w-60">
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => { setSelected(b.key); setImpactId(''); }}
                          className={cn(
                            'w-full rounded-xl border-l-4 px-3 py-2.5 text-left transition-colors',
                            on ? 'border-l-primary bg-primary/15' : 'border-l-transparent hover:bg-muted',
                          )}
                        >
                          <span className="block truncate font-semibold tabular-nums">{billTitle(b)}</span>
                          <span className="block truncate text-sm">{vendor(b.vendorId)}</span>
                          <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
                            {formatBaht(b.total)} บาท · {b.lines.length} บรรทัด
                          </span>
                          {pr.total > 0 && (
                            <Badge variant={pr.done === pr.total ? 'success' : 'attention'} className="mt-1.5">
                              ครบตามแผน {pr.done}/{pr.total}
                            </Badge>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* selected bill */}
              {bill && (
                <section aria-label={`บิล ${billTitle(bill)}`} className="min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4">
                    <div className="min-w-0 space-y-1">
                      <h3 className="flex items-center gap-2 text-lg font-semibold tabular-nums">
                        <ReceiptText className="size-5 text-muted-foreground" aria-hidden /> {billTitle(bill)}
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        {vendor(bill.vendorId)} · {formatBaht(bill.total)} บาท · {payText(bill)}
                        {bill.evidenceName && <> · <EvidenceLink evidenceId={bill.evidenceId} name={bill.evidenceName} /></>}
                      </p>
                      {(() => {
                        const pr = progress(bill);
                        return pr.total > 0 && <p className="text-sm font-semibold">ครบตามแผน {pr.done} / {pr.total} บรรทัด</p>;
                      })()}
                    </div>
                    {!readOnly && (
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => openEdit(bill)}><PencilIcon /> แก้ไขบิล</Button>
                        <Button variant="outline" size="sm" className="text-destructive" onClick={() => { act.setError(null); setConfirmDel(bill); }}>
                          <Trash2 /> ลบบิล
                        </Button>
                      </div>
                    )}
                  </div>

                  <ol className="max-h-96 divide-y overflow-y-auto" aria-label="รายการในบิล">
                    {bill.lines.map((l, i) => {
                      const st = recon.get(l.productId)?.status ?? 'extra';
                      const ok = meetsPlan(st);
                      return (
                        <li key={l.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                          <span className="w-7 shrink-0 text-xs text-muted-foreground tabular-nums">#{i + 1}</span>
                          <span className="min-w-0 flex-1 truncate font-medium">{name(l.productId)}</span>
                          <span className="tabular-nums">{fmtQty(l.qty, product(l.productId)?.buyUnit)}</span>
                          <span className="w-24 text-right text-muted-foreground tabular-nums">{formatBaht(l.amount)}</span>
                          <span className="w-24 text-right">
                            {ok ? (
                              <Check className="ml-auto size-4 text-success-text" aria-label={RECONCILE_LABEL[st]} />
                            ) : (
                              <Badge variant={STATUS_BADGE[st]}>{RECONCILE_LABEL[st]}</Badge>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ol>

                  {impact && impactRow && (
                    <div className="space-y-3 border-t bg-muted/40 px-5 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label htmlFor="pu-impact" className="font-semibold">ผลต่อยอดเปิดร้าน</Label>
                        <NativeSelect id="pu-impact" className="w-56" value={impact.productId} onChange={(e) => setImpactId(e.target.value)}>
                          {[...new Set(bill.lines.map((l) => l.productId))].map((id) => <option key={id} value={id}>{name(id)}</option>)}
                        </NativeSelect>
                      </div>
                      <dl className="grid grid-cols-3 gap-3 text-sm">
                        <div><dt className="text-xs text-muted-foreground">ยอดคงเหลือ</dt><dd className="font-semibold tabular-nums">{fmtQty(impactLeft, posUnit(product(impact.productId)))}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">ซื้อเข้า (ทุกบิล)</dt><dd className="font-semibold tabular-nums">+{fmtQty(impactRow.bought, posUnit(product(impact.productId)))}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">ยอดเปิดร้าน</dt><dd className="font-semibold tabular-nums">{fmtQty(impactRow.opening, posUnit(product(impact.productId)))}</dd></div>
                      </dl>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3">
                    <span className="text-sm text-muted-foreground">{payText(bill)}</span>
                    {bill.requestIds.length > 0 ? (
                      <Button variant="outline" size="sm" onClick={() => setRequestId(bill.requestIds[0]!)}>เปิดคำขอจ่าย</Button>
                    ) : (
                      !readOnly && bill.funds.length === 0 && (
                        <Button variant="outline" size="sm" onClick={() => setDraft(requestDraftFromBill(state, date, bill.lines.map((l) => l.id)))}>
                          สร้างคำขอจ่าย
                        </Button>
                      )
                    )}
                  </div>
                </section>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Reconcile
        date={date}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft /> แผนซื้อ</Button>
            <div className="flex items-center gap-3">
              {!hasBills && <span className="text-xs text-muted-foreground">บันทึกบิลอย่างน้อย 1 ใบก่อน</span>}
              <Button onClick={onNext} disabled={!hasBills}>ตรวจยอดเปิดร้าน <ArrowRight /></Button>
            </div>
          </>
        }
      />

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form?.replaces ? 'แก้ไขบิล' : 'เพิ่มบิล'}</DialogTitle>
            <DialogDescription>กรอกของที่ได้รับจริงในหน่วยซื้อของสินค้า ทุกบรรทัดในบิลเดียวกัน</DialogDescription>
          </DialogHeader>
          {form && (
            <fieldset disabled={readOnly} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="pu-vendor">ร้านที่ซื้อ</Label>
                  <NativeSelect id="pu-vendor" className="h-11" value={form.vendorId} onChange={(e) => set({ vendorId: e.target.value })}>
                    {state.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pu-no">เลขที่บิล</Label>
                  <Input id="pu-no" className="h-11" value={form.billNo} placeholder="ไม่ระบุก็ได้" onChange={(e) => set({ billNo: e.target.value })} />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <h3 className="text-sm font-semibold">รายการในบิล ({form.lines.length})</h3>
                  <span className="text-sm font-semibold tabular-nums">รวม {formatBaht(toSatang(formTotal))} บาท</span>
                </div>
                <ol className="space-y-2">
                  {form.lines.map((l, i) => {
                    const unit = product(l.productId)?.buyUnit;
                    return (
                      <li key={l.key} className="grid grid-cols-[1fr_5.5rem_6.5rem_auto] items-end gap-2 rounded-xl border p-2 max-sm:grid-cols-2">
                        <div className="space-y-1 max-sm:col-span-2">
                          <Label htmlFor={`pu-p-${l.key}`} className="text-xs">สินค้า #{i + 1}</Label>
                          <NativeSelect id={`pu-p-${l.key}`} className="h-10" value={l.productId}
                            onChange={(e) => setLine(l.key, { productId: e.target.value })}>
                            {products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.buyUnit || 'หน่วย'}</option>)}
                          </NativeSelect>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`pu-q-${l.key}`} className="text-xs">จำนวน{unit ? ` (${unit})` : ''}</Label>
                          <Input id={`pu-q-${l.key}`} className="h-10" type="number" min="0" step="any" inputMode="decimal"
                            value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`pu-a-${l.key}`} className="text-xs">ยอดเงิน (บาท)</Label>
                          <Input id={`pu-a-${l.key}`} className="h-10" type="number" min="0" step="0.01" inputMode="decimal"
                            value={l.amount} onChange={(e) => setLine(l.key, { amount: e.target.value })} />
                        </div>
                        <Button variant="ghost" size="icon" className="size-10 max-sm:col-span-2 max-sm:w-full"
                          aria-label={`ลบรายการที่ ${i + 1}`} disabled={form.lines.length === 1}
                          onClick={() => set({ lines: form.lines.filter((x) => x.key !== l.key) })}>
                          <XIcon />
                        </Button>
                      </li>
                    );
                  })}
                </ol>
                <Button variant="outline" size="sm" onClick={() => set({ lines: [...form.lines, blankLine()] })}>
                  <PlusIcon /> เพิ่มรายการ
                </Button>
              </div>

              {form.viaRequest ? (
                <p className="rounded-xl border bg-field px-3 py-2 text-sm text-muted-foreground">
                  บิลนี้จ่ายผ่านคำขอจ่าย ไม่หักจากกองเงินตอนบันทึก
                </p>
              ) : (
                <FundSelect id="pu-fund" className="h-11" value={form.fundId} amount={fundDelta} onChange={(fundId) => set({ fundId })} />
              )}
              {!readOnly && (
                <div className="space-y-1.5">
                  <Label htmlFor="pu-file">แนบหลักฐานบิล</Label>
                  <Input id="pu-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => pickFile(e.target.files?.[0])} />
                </div>
              )}
              {form.evidenceName && !file && (
                <p className="text-sm text-muted-foreground">หลักฐาน: <EvidenceLink evidenceId={form.evidenceId} name={form.evidenceName} /></p>
              )}
              <ErrorText text={localError ?? act.error} />
              {blocker && !readOnly && (
                <p id="pu-blocker" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <TriangleAlert className="size-3.5 shrink-0" /> {blocker}
                </p>
              )}
            </fieldset>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setForm(null)}>{readOnly ? 'ปิด' : 'ยกเลิก'}</Button>
            {!readOnly && (
              <Button onClick={submit} disabled={busy || act.pending || !!blocker} aria-describedby={blocker ? 'pu-blocker' : undefined}>
                ยืนยันข้อมูลบิล
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!confirmDel} onOpenChange={(o) => !o && setConfirmDel(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ลบบิลนี้?</DialogTitle>
            <DialogDescription>
              ลบทั้ง {confirmDel?.lines.length} รายการในบิล กู้คืนไม่ได้ ยอดเปิดร้านต้องตรวจใหม่
              {confirmDel?.funds.length ? ` · คืนเงิน ${formatBaht(confirmDel.lines.reduce((n, l) => n + (l.paidFund ? l.amount : 0), 0))} บาท เข้า${confirmDel.funds.map(fundName).join(', ')}` : ''}
            </DialogDescription>
          </DialogHeader>
          <ErrorText text={act.error} />
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmDel(null)}>ยกเลิก</Button>
            <Button variant="destructive" onClick={remove} disabled={act.pending}>ยืนยันลบ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <RequestFormDialog kind="dialog" open={!!draft} onClose={() => setDraft(null)} draft={draft} />
      <RequestDrawer id={requestId} onClose={() => setRequestId(null)} />
    </div>
  );
}

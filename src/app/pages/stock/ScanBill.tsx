import { useEffect, useMemo, useRef, useState } from 'react';
import { CameraIcon, ImageIcon, Loader2Icon, PlusIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react';
import { toSatang, type Round } from '@/domain';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { cn, SHEET_DIALOG } from '@/app/lib/utils';
import { useAction, useBackend, useShop } from '../../state';
import { ErrorText, NativeSelect } from './common';
import { matchByName, mockReadBill, type BillReader } from './billReader';

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const read: BillReader = mockReadBill;

/** 48px touch targets and 16px text (no iOS zoom on focus). */
const FIELD = 'h-12 text-base md:text-base';

interface Line {
  key: string;
  /** Text as printed on the bill ('' for a line added by hand). */
  printed: string;
  productId: string;
  qty: string;
  amount: string;
}
interface Draft {
  file: File;
  vendorId: string;
  /** Shop name as read from the bill, shown when it matched no vendor. */
  vendorRead: string;
  receiptNo: string;
  total: string;
  lines: Line[];
}

const newKey = () => crypto.randomUUID();
const baht = (n: number) => n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "สแกนบิล": photo → read lines (mock for now) → review, fix, add → save one purchase per line. */
export function ScanBill({ round }: { round: Round }) {
  const { shopId, state } = useShop();
  const { api } = useBackend();
  const act = useAction();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showPhoto, setShowPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const products = useMemo(
    () => state.products.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name)),
    [state.products],
  );

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const onPhoto = async (f: File | undefined) => {
    setError(null);
    if (!f) return;
    if (!TYPES.includes(f.type)) return setError('สแกนได้เฉพาะรูป JPG, PNG หรือ WebP');
    if (f.size > MAX_BYTES) return setError('รูปใหญ่เกิน 5 MB');
    setPreview(URL.createObjectURL(f));
    setReading(true);
    try {
      // planned items first: those are what was most likely bought
      const planned = round.posImport?.rows.map((r) => r.productId) ?? [];
      const ordered = [...products].sort((a, b) => Number(planned.includes(b.id)) - Number(planned.includes(a.id)));
      const bill = await read(f, { productNames: ordered.map((p) => p.name) });
      const v = matchByName(bill.vendorName, state.vendors);
      act.setError(null);
      setShowPhoto(false);
      setDraft({
        file: f,
        vendorId: v?.id ?? '',
        vendorRead: bill.vendorName,
        receiptNo: bill.receiptNo,
        total: String(bill.total),
        lines: bill.lines.map((l) => ({
          key: newKey(),
          printed: l.name,
          productId: matchByName(l.name, products)?.id ?? '',
          qty: String(l.qty),
          amount: String(l.amount),
        })),
      });
    } catch {
      setError('อ่านบิลไม่สำเร็จ ลองถ่ายใหม่ หรือกรอกเอง');
    } finally {
      setReading(false);
    }
  };

  const setLine = (key: string, patch: Partial<Line>) =>
    setDraft((d) => d && { ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });
  const removeLine = (key: string) => setDraft((d) => d && { ...d, lines: d.lines.filter((l) => l.key !== key) });
  const addLine = () => {
    const key = newKey();
    setDraft((d) => d && { ...d, lines: [...d.lines, { key, printed: '', productId: '', qty: '', amount: '' }] });
    // bring the new card into view above the fixed footer, then open its product picker
    setTimeout(() => {
      const el = document.getElementById(`sb-product-${key}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus();
    }, 50);
  };

  const sum = draft?.lines.reduce((n, l) => n + (Number(l.amount) || 0), 0) ?? 0;
  const total = Number(draft?.total);
  const totalOff = !!draft && draft.total !== '' && Math.abs(sum - total) >= 0.005;
  const unmatched = draft?.lines.filter((l) => !l.productId).length ?? 0;

  const confirm = async () => {
    if (!draft) return;
    setError(null);
    if (!draft.vendorId) return setError('เลือกร้านที่ซื้อ');
    if (draft.lines.length === 0) return setError('บิลนี้ยังไม่มีรายการ');
    if (unmatched) return setError(`มี ${unmatched} รายการที่ยังไม่ได้เลือกสินค้า เลือกให้ตรงหรือลบออกก่อน`);
    const bad = draft.lines.findIndex((l) => !(Number(l.qty) > 0) || l.amount === '' || !(Number(l.amount) >= 0));
    if (bad >= 0) return setError(`ตรวจจำนวนและยอดของรายการที่ ${bad + 1} อีกครั้ง`);
    setBusy(true);
    try {
      const evidenceId = await api.uploadEvidence(shopId, draft.file);
      const lines = [...draft.lines];
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i]!;
        const last = i === lines.length - 1;
        const ok = await act.run(
          'savePurchase',
          { date: round.date, productId: l.productId, vendorId: draft.vendorId, qty: Number(l.qty),
            amount: toSatang(Number(l.amount)), evidenceId },
          last ? `บันทึกบิลแล้ว ${lines.length} รายการ` : undefined,
        );
        if (!ok) {
          // drop what was saved so a retry does not add it twice
          setDraft((d) => d && { ...d, lines: d.lines.slice(i) });
          setError(`บันทึกแล้ว ${i} จาก ${lines.length} รายการ ที่เหลือยังไม่ได้บันทึก`);
          return;
        }
      }
      setDraft(null);
      setPreview(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'อัปโหลดรูปบิลไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    if (busy) return;
    setDraft(null);
    setPreview(null);
  };

  return (
    <div className="max-sm:flex-1">
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-label="รูปบิล"
        onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = ''; }}
      />
      <Button
        variant="outline"
        className="w-full sm:w-auto"
        title="ถ่ายบิลทั้งใบให้เห็นชัด ระบบจะอ่านรายการให้ตรวจก่อนบันทึก"
        onClick={() => input.current?.click()}
        disabled={reading}
      >
        <CameraIcon /> สแกนบิล
      </Button>
      {!draft && <ErrorText text={error} />}

      {/* reading */}
      <Dialog open={reading}>
        <DialogContent className="max-w-sm gap-3 [&>button:last-child]:hidden" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>อ่านบิล</DialogTitle>
            <DialogDescription>กำลังเตรียมผลอ่านให้คนตรวจ</DialogDescription>
          </DialogHeader>
          {preview && <img src={preview} alt="" className="mx-auto max-h-40 rounded-xl border object-contain" />}
          <div className="h-2 overflow-hidden rounded-full bg-primary-tint" role="progressbar" aria-label="กำลังอ่านบิล">
            <div className="h-full w-1/2 animate-[scan_1.2s_ease-in-out_infinite] rounded-full bg-primary" />
          </div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" aria-hidden /> กำลังอ่านรายการจากบิล…
          </p>
        </DialogContent>
      </Dialog>

      {/* review */}
      <Dialog open={!!draft} onOpenChange={(o) => !o && close()}>
        <DialogContent className={SHEET_DIALOG} onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader className="border-b px-4 pt-4 pb-3 pr-12 sm:px-6">
            <DialogTitle>ตรวจข้อมูลที่อ่านจากบิล</DialogTitle>
            <DialogDescription>ตรวจจำนวนและยอดเงินให้ตรงกับบิลก่อนยืนยัน (ตัวอ่านบิลตอนนี้เป็นตัวจำลอง)</DialogDescription>
          </DialogHeader>

          {draft && (
            <>
              <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
                {/* photo: collapsed by default, tap to compare while editing */}
                {preview && (
                  <div className="overflow-hidden rounded-lg border">
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 p-2 text-left text-sm"
                      onClick={() => setShowPhoto((s) => !s)}
                      aria-expanded={showPhoto}
                    >
                      <img src={preview} alt="" className="size-12 rounded object-cover" />
                      <span className="flex-1">
                        <ImageIcon className="mr-1 inline size-4" />
                        {showPhoto ? 'ซ่อนรูปบิล' : 'ดูรูปบิล'}
                      </span>
                    </button>
                    {showPhoto && <img src={preview} alt="รูปบิล" className="max-h-[60vh] w-full bg-muted object-contain" />}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2 space-y-1">
                    <Label htmlFor="sb-vendor">ร้านที่ซื้อ</Label>
                    <NativeSelect id="sb-vendor" className={FIELD} value={draft.vendorId}
                      onChange={(e) => setDraft({ ...draft, vendorId: e.target.value })}>
                      <option value="">— เลือกร้าน —</option>
                      {state.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </NativeSelect>
                    {!draft.vendorId && draft.vendorRead && (
                      <p className="text-xs text-attention-text">บนบิลเขียนว่า “{draft.vendorRead}” ไม่พบในรายชื่อร้าน เลือกเอง</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sb-no">เลขที่บิล</Label>
                    <Input id="sb-no" className={FIELD} inputMode="numeric" value={draft.receiptNo}
                      onChange={(e) => setDraft({ ...draft, receiptNo: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sb-total">ยอดบิล (บาท)</Label>
                    <Input id="sb-total" className={FIELD} type="number" min="0" step="0.01" inputMode="decimal" value={draft.total}
                      onChange={(e) => setDraft({ ...draft, total: e.target.value })} />
                  </div>
                </div>

                <div className="flex items-baseline justify-between">
                  <h3 className="font-medium">รายการ ({draft.lines.length})</h3>
                  {unmatched > 0 && (
                    <span className="flex items-center gap-1 text-sm text-attention-text">
                      <TriangleAlertIcon className="size-4" /> ต้องเลือกสินค้า {unmatched} รายการ
                    </span>
                  )}
                </div>

                <ul className="space-y-3">
                  {draft.lines.length === 0 && (
                    <li className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">ยังไม่มีรายการ</li>
                  )}
                  {draft.lines.map((l, i) => {
                    const p = products.find((x) => x.id === l.productId);
                    return (
                      <li
                        key={l.key}
                        className={cn('space-y-2 rounded-lg border p-3', !l.productId && 'border-attention-border bg-attention-wash/50')}
                      >
                        <div className="flex items-start gap-2">
                          <span className="mt-3 w-5 shrink-0 text-sm text-muted-foreground tabular-nums">{i + 1}</span>
                          <div className="min-w-0 flex-1 space-y-1">
                            <NativeSelect
                              id={`sb-product-${l.key}`}
                              aria-label={`สินค้า รายการ ${i + 1}`}
                              className={cn(FIELD, !l.productId && 'border-attention-border')}
                              value={l.productId}
                              onChange={(e) => setLine(l.key, { productId: e.target.value })}
                            >
                              <option value="">— เลือกสินค้าที่ตรง —</option>
                              {products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                            </NativeSelect>
                            {l.printed && (!p || p.name !== l.printed) && (
                              <p className={cn('text-xs', p ? 'text-muted-foreground' : 'text-attention-text')}>
                                บนบิล: “{l.printed}”{!p && ' ไม่พบในร้าน เลือกสินค้าที่ตรง หรือลบออก'}
                              </p>
                            )}
                          </div>
                          <Button variant="ghost" size="icon" className="size-12 shrink-0 text-muted-foreground"
                            aria-label={`ลบรายการ ${i + 1}`} onClick={() => removeLine(l.key)}>
                            <Trash2Icon className="size-5" />
                          </Button>
                        </div>
                        <div className="grid grid-cols-2 gap-2 pl-7">
                          <label className="space-y-1">
                            <span className="text-xs text-muted-foreground">จำนวน{p?.buyUnit ? ` (${p.buyUnit})` : ''}</span>
                            <Input className={FIELD} type="number" min="0" step="any" inputMode="decimal" value={l.qty}
                              aria-label={`จำนวน รายการ ${i + 1}`} onChange={(e) => setLine(l.key, { qty: e.target.value })} />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs text-muted-foreground">ยอด (บาท)</span>
                            <Input className={FIELD} type="number" min="0" step="0.01" inputMode="decimal" value={l.amount}
                              aria-label={`ยอด รายการ ${i + 1}`} onChange={(e) => setLine(l.key, { amount: e.target.value })} />
                          </label>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <Button variant="outline" className="h-12 w-full border-dashed text-base" onClick={addLine}>
                  <PlusIcon /> เพิ่มรายการเอง
                </Button>
              </div>

              {/* fixed footer: totals + confirm stay in reach of the thumb */}
              <div className="space-y-2 border-t bg-popover px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span>รวม {draft.lines.length} รายการ</span>
                  <span className="text-lg font-semibold tabular-nums">{baht(sum)} บาท</span>
                </div>
                {totalOff && (
                  <p className="text-right text-xs text-attention-text">
                    ไม่ตรงกับยอดบิล {baht(total)} (ต่าง {baht(sum - total)})
                  </p>
                )}
                <ErrorText text={error ?? act.error} />
                <div className="flex gap-2">
                  <Button variant="outline" className="hidden h-12 sm:inline-flex" onClick={close} disabled={busy}>ยกเลิก</Button>
                  <Button className="h-12 flex-1 text-base" onClick={confirm} disabled={busy || act.pending}>
                    {busy ? <><Loader2Icon className="animate-spin" /> กำลังบันทึก…</> : `ยืนยันบิลนี้ (${draft.lines.length} รายการ)`}
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

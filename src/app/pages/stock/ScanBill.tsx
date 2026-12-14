import { useMemo, useRef, useState } from 'react';
import { CameraIcon, ImageIcon, Loader2Icon, PlusIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react';
import { toSatang, type Round } from '@/domain';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { ApiError } from '@/app/lib/api';
import { shrinkImage } from '@/app/lib/shrinkImage';
import { stitchImages } from '@/app/lib/stitchImages';
import { cn, SHEET_DIALOG } from '@/app/lib/utils';
import { useAction, useBackend, useShop } from '../../state';
import { DEFAULT_FUND, ErrorText, FundSelect, NativeSelect, type FundChoice } from './common';
import { foldDiscounts, matchByName, mergeScannedBills } from './billReader';
import { ScanBillPhotos } from './ScanBillPhotos';
import { addBillPhoto, applyReads, replaceBillPhoto, type BillPhoto } from './billPhotos';

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** 48px touch targets and 16px text (no iOS zoom on focus). */
const FIELD = 'h-12 text-base md:text-base';

interface Line {
  key: string;
  /** Text as printed on the bill ('' for a line added by hand). */
  printed: string;
  productId: string;
  qty: string;
  amount: string;
  /** A discount line (negative amount on the bill): no product, subtracted from another line. */
  discount: boolean;
  /** Key of the line a discount is subtracted from; null = not chosen yet (always null for item lines). */
  discountFor: string | null;
  /** Photo the line was read from (0-based); null = added by hand. */
  photo: number | null;
}
interface Draft {
  /** The original photos, top of the bill first, stored as evidence (OCR got shrunk copies). */
  photos: { file: File; preview: string }[];
  /** The photos joined into one image, kept so a retry uploads the same bytes (same evidence id). */
  evidenceFile?: File;
  vendorId: string;
  /** Fund that pays this bill now; '' = not paid yet. */
  fundId: FundChoice;
  /** Shop name as read from the bill, shown when it matched no vendor. */
  vendorRead: string;
  receiptNo: string;
  total: string;
  lines: Line[];
}

const newKey = () => crypto.randomUUID();
/** Signed amount of a line: a discount always subtracts, even if typed without the minus. */
const signed = (l: Line) => (l.discount ? -Math.abs(Number(l.amount) || 0) : Number(l.amount) || 0);
const baht = (n: number) => n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const revoke = (photos: { preview: string }[]) => photos.forEach((p) => URL.revokeObjectURL(p.preview));

/** Checks and shrinks one photo for OCR; a Thai message when it cannot be used. */
async function preparePhoto(f: File): Promise<BillPhoto | string> {
  if (!TYPES.includes(f.type)) return 'สแกนได้เฉพาะรูป JPG, PNG หรือ WebP';
  if (f.size > MAX_BYTES) return 'รูปใหญ่เกิน 5 MB';
  try {
    const small = await shrinkImage(f);
    return { key: newKey(), file: f, small, preview: URL.createObjectURL(f) };
  } catch (e) {
    return e instanceof Error ? e.message : 'อ่านรูปนี้ไม่ได้ ลองถ่ายใหม่เป็น JPG';
  }
}

/**
 * "สแกนบิล": photos of one bill (a long one takes several) → read each (POST /api/bill-scan) → one
 * review grouped by photo, fix, add → save one purchase per line.
 */
export function ScanBill({ round }: { round: Round }) {
  const { shopId, state } = useShop();
  const { api } = useBackend();
  const act = useAction();
  const input = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<BillPhoto[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showPhoto, setShowPhoto] = useState(false);
  /** Photo opened from its group heading in the review (several photos only). */
  const [openPhoto, setOpenPhoto] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const products = useMemo(
    () => state.products.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name)),
    [state.products],
  );

  // Every change to the photo list goes through `commit`, computed from the ref: async steps (shrinking a
  // photo, reading) then apply to the list as it is now, not as it was when they started.
  const photosRef = useRef<BillPhoto[]>([]);
  const commit = (next: BillPhoto[], dropped: BillPhoto[] = []) => {
    revoke(dropped);
    photosRef.current = next;
    setPhotos(next);
  };
  /** Checks and shrinks a picked photo; the picker is locked meanwhile. */
  const prepare = async (f: File) => {
    setPreparing(true);
    try {
      return await preparePhoto(f);
    } finally {
      setPreparing(false);
    }
  };

  /** The first photo, from the "สแกนบิล" button: opens "ภาพบิล" when it can be used. */
  const onPhoto = async (f: File | undefined) => {
    setError(null);
    if (!f) return;
    const p = await prepare(f);
    if (typeof p === 'string') return setError(p);
    setPhotoError(null);
    commit([p], photosRef.current);
  };
  const addPhoto = async (f: File | undefined) => {
    setPhotoError(null);
    if (!f) return;
    const p = await prepare(f);
    if (typeof p === 'string') return setPhotoError(p);
    const r = addBillPhoto(photosRef.current, p);
    commit(r.photos, r.dropped);
  };
  const replacePhoto = async (key: string, f: File | undefined) => {
    setPhotoError(null);
    if (!f) return;
    const p = await prepare(f);
    if (typeof p === 'string') return setPhotoError(p);
    const r = replaceBillPhoto(photosRef.current, key, p);
    commit(r.photos, r.dropped);
  };
  const removePhoto = (key: string) => {
    setPhotoError(null);
    const ps = photosRef.current;
    commit(ps.filter((x) => x.key !== key), ps.filter((x) => x.key === key));
  };
  const cancelPhotos = () => commit([], photosRef.current);

  /** Reads every photo not read yet (in parallel); opens the review once all of them are read. */
  const readPhotos = async () => {
    setPhotoError(null);
    setReading(true);
    try {
      const pending = photosRef.current.filter((p) => !p.bill);
      const settled = await Promise.allSettled(pending.map((p) => api.scanBill(shopId, p.small, p.small.name)));
      const results = new Map(pending.map((p, i) => {
        const r = settled[i]!;
        return [p.key, r.status === 'fulfilled'
          ? { bill: r.value.bill }
          : { error: r.reason instanceof ApiError ? r.reason.message : 'อ่านบิลไม่สำเร็จ ลองถ่ายใหม่ หรือกรอกเอง' }];
      }));
      const read = applyReads(photosRef.current, results);
      if (read.length === 0 || read.some((p) => !p.bill)) return commit(read);
      const bill = mergeScannedBills(read.map((p) => p.bill!));
      const v = matchByName(bill.vendorName, state.vendors);
      const lines: Line[] = [];
      for (const l of bill.lines) {
        const discount = l.amount < 0;
        lines.push({
          key: newKey(),
          printed: l.name,
          productId: discount ? '' : (matchByName(l.name, products)?.id ?? ''),
          qty: String(l.qty),
          amount: String(l.amount),
          discount,
          // a discount usually belongs to the item printed just above it
          discountFor: discount ? (lines.findLast((x) => !x.discount)?.key ?? null) : null,
          photo: l.photo,
        });
      }
      act.setError(null);
      setShowPhoto(false);
      setDraft({
        photos: read.map(({ file, preview }) => ({ file, preview })),
        vendorId: v?.id ?? '',
        fundId: DEFAULT_FUND,
        vendorRead: bill.vendorName,
        receiptNo: bill.receiptNo,
        total: String(bill.total),
        lines,
      });
      setOpenPhoto(null);
      commit([]);
    } finally {
      setReading(false);
    }
  };

  const setLine = (key: string, patch: Partial<Line>) =>
    setDraft((d) => d && { ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });
  const removeLine = (key: string) =>
    setDraft((d) => d && {
      ...d,
      // a discount that pointed at the removed line has to be pointed somewhere else
      lines: d.lines.filter((l) => l.key !== key).map((l) => (l.discountFor === key ? { ...l, discountFor: null } : l)),
    });
  const addLine = () => {
    const key = newKey();
    setDraft((d) => d && {
      ...d,
      lines: [...d.lines, { key, printed: '', productId: '', qty: '', amount: '', discount: false, discountFor: null, photo: null }],
    });
    // bring the new card into view above the fixed footer, then open its product picker
    setTimeout(() => {
      const el = document.getElementById(`sb-product-${key}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus();
    }, 50);
  };

  // includes discount lines, so it matches the total printed on the bill
  const sum = Math.round((draft?.lines.reduce((n, l) => n + signed(l), 0) ?? 0) * 100) / 100;
  const total = Number(draft?.total);
  const totalOff = !!draft && draft.total !== '' && Math.abs(sum - total) >= 0.005;
  const itemCount = draft?.lines.filter((l) => !l.discount).length ?? 0;
  const discountCount = (draft?.lines.length ?? 0) - itemCount;
  const unmatched = draft?.lines.filter((l) => !l.discount && !l.productId).length ?? 0;
  /** What a line is called in messages and in the "หักจากรายการ" list. */
  const lineLabel = (l: Line) => products.find((p) => p.id === l.productId)?.name || l.printed || 'รายการที่เพิ่มเอง';

  /** Everything that must hold before the bill can be saved: the reason it can't yet, or the discounts folded into the lines. */
  const check = (d: Draft): { error: string } | { folded: { ok: true; amounts: Record<string, number> } } => {
    if (!d.vendorId) return { error: 'เลือกร้านที่ซื้อก่อน' };
    if (itemCount === 0) return { error: 'บิลนี้ยังไม่มีรายการ' };
    if (unmatched) return { error: `มี ${unmatched} รายการที่ยังไม่ได้เลือกสินค้า เลือกให้ตรงหรือลบออกก่อน` };
    const bad = d.lines.findIndex((l) => !l.discount && (!(Number(l.qty) > 0) || l.amount === '' || !(Number(l.amount) >= 0)));
    if (bad >= 0) return { error: `ตรวจจำนวนและยอดของรายการที่ ${bad + 1} อีกครั้ง` };
    const badDiscount = d.lines.findIndex((l) => l.discount && (l.amount === '' || !Number.isFinite(Number(l.amount))));
    if (badDiscount >= 0) return { error: `ตรวจยอดส่วนลดของรายการที่ ${badDiscount + 1} อีกครั้ง` };
    const folded = foldDiscounts(d.lines.map((l) => ({
      key: l.key,
      label: lineLabel(l),
      // a discount typed without the minus still subtracts
      amount: l.discount ? -Math.abs(Number(l.amount)) : Number(l.amount),
      discountFor: l.discount ? l.discountFor : null,
    })));
    if (!folded.ok) return { error: folded.error };
    return { folded };
  };
  const checked = draft ? check(draft) : null;
  /** Why confirm is disabled right now, if it is. */
  const blocker = checked && 'error' in checked ? checked.error : null;
  const multi = (draft?.photos.length ?? 0) > 1;
  /** "หักจากรายการ" choice: says which photo the line is on when the bill has several. */
  const optionLabel = (x: Line, j: number) =>
    `${multi && x.photo !== null ? `ภาพ ${x.photo + 1} · ` : ''}${j + 1}. ${x.printed || lineLabel(x)}`;
  /**
   * Group headings (several photos only). Lines are ordered by photo, hand-added ones last; every photo
   * gets a heading, also one with no lines (say the bottom of the bill with only the total), so it can
   * still be opened. `headersBefore(i)` gives the headings that go before line i, `headersBefore(len)`
   * the ones after the last line.
   */
  const headersBefore = (i: number) => {
    if (!draft || !multi) return [];
    const n = draft.photos.length;
    const at = (j: number) => draft.lines[j]!.photo ?? n;
    const from = i > 0 ? at(i - 1) + 1 : 0;
    const to = i < draft.lines.length ? at(i) : n - 1;
    const out = [];
    for (let k = from; k <= to; k++) out.push(groupHeader(k));
    return out;
  };
  /** Heading of photo `photo` (tap to see it), or of the hand-added lines when photo = photos.length. */
  const groupHeader = (photo: number) => {
    if (!draft) return null;
    const hand = photo === draft.photos.length;
    const count = draft.lines.filter((x) => x.photo === (hand ? null : photo)).length;
    if (hand) {
      return (
        <li key="g-hand" role="presentation" className="border-b pt-2 pb-1 text-sm font-medium text-muted-foreground">
          {`เพิ่มเอง · ${count} รายการ`}
        </li>
      );
    }
    const src = draft.photos[photo]?.preview;
    const open = openPhoto === photo;
    return (
      <li key={`g-${photo}`} role="presentation" className="overflow-hidden rounded-lg border bg-muted/40">
        <button type="button" className="flex min-h-12 w-full items-center gap-3 p-2 text-left text-sm"
          aria-expanded={open} onClick={() => setOpenPhoto(open ? null : photo)}>
          {src && <img src={src} alt="" className="size-10 rounded object-cover" />}
          <span className="flex-1 font-medium">{`ภาพ ${photo + 1} · ${count} รายการ`}</span>
          <span className="text-xs text-muted-foreground"><ImageIcon className="mr-1 inline size-4" />{open ? 'ซ่อนรูป' : 'ดูรูป'}</span>
        </button>
        {open && src && <img src={src} alt={`รูปบิล ภาพ ${photo + 1}`} className="max-h-[60vh] w-full bg-muted object-contain" />}
      </li>
    );
  };

  const confirm = async () => {
    if (!draft) return;
    setError(null);
    // the button is disabled while this fails; checked again in case of a stale click
    const c = check(draft);
    if ('error' in c) return setError(c.error);
    const { folded } = c;
    setBusy(true);
    try {
      let file = draft.photos[0]!.file;
      if (draft.photos.length > 1) {
        file = draft.evidenceFile ?? (await stitchImages(draft.photos.map((p) => p.file)));
        const joined = file;
        setDraft((d) => d && { ...d, evidenceFile: joined });
      }
      const evidenceId = await api.uploadEvidence(shopId, file);
      // the server dedupes evidence by content: same photo → same id
      if (round.purchases.some((p) => p.evidenceId === evidenceId))
        return setError('บิลนี้บันทึกในรอบนี้ไปแล้ว');
      const lines = draft.lines.filter((l) => !l.discount);
      // one action: every line, and the fund payment, are saved together or not at all
      const ok = await act.run(
        'saveBill',
        { date: round.date, vendorId: draft.vendorId, fundId: draft.fundId || null, billNo: draft.receiptNo.trim() || null, source: 'scan', evidenceId,
          lines: lines.map((l) => ({ productId: l.productId, qty: Number(l.qty), amount: toSatang(folded.amounts[l.key]!) })) },
        `บันทึกบิลแล้ว ${lines.length} รายการ`,
      );
      if (!ok) return; // nothing was saved: fix and press again
      revoke(draft.photos);
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'อัปโหลดรูปบิลไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    if (busy) return;
    if (draft) revoke(draft.photos);
    setDraft(null);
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
        disabled={reading || preparing}
      >
        <CameraIcon /> สแกนบิล
      </Button>
      {!draft && <ErrorText text={error} />}

      {/* photos of this bill, then reading them */}
      <ScanBillPhotos
        photos={photos}
        reading={reading}
        preparing={preparing}
        error={photoError}
        onAdd={(f) => void addPhoto(f)}
        onReplace={(key, f) => void replacePhoto(key, f)}
        onRemove={removePhoto}
        onRead={() => void readPhotos()}
        onCancel={cancelPhotos}
      />

      {/* review */}
      <Dialog open={!!draft} onOpenChange={(o) => !o && close()}>
        <DialogContent className={SHEET_DIALOG} onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader className="border-b px-4 pt-4 pb-3 pr-12 sm:px-6">
            <DialogTitle>ตรวจข้อมูลที่อ่านจากบิล</DialogTitle>
            <DialogDescription>ตรวจจำนวนและยอดเงินให้ตรงกับบิลก่อนยืนยัน</DialogDescription>
          </DialogHeader>

          {draft && (
            <>
              <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
                {/* photo: collapsed by default, tap to compare while editing */}
                {draft.photos.length === 1 && (
                  <div className="overflow-hidden rounded-lg border">
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 p-2 text-left text-sm"
                      onClick={() => setShowPhoto((s) => !s)}
                      aria-expanded={showPhoto}
                    >
                      <img src={draft.photos[0]!.preview} alt="" className="size-12 rounded object-cover" />
                      <span className="flex-1">
                        <ImageIcon className="mr-1 inline size-4" />
                        {showPhoto ? 'ซ่อนรูปบิล' : 'ดูรูปบิล'}
                      </span>
                    </button>
                    {showPhoto && <img src={draft.photos[0]!.preview} alt="รูปบิล" className="max-h-[60vh] w-full bg-muted object-contain" />}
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
                  <div className="col-span-2">
                    <FundSelect id="sb-fund" className={FIELD} value={draft.fundId} amount={toSatang(sum)}
                      onChange={(fundId) => setDraft({ ...draft, fundId })} />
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
                  {draft.lines.flatMap((l, i) => [...headersBefore(i), (() => {
                    if (l.discount) {
                      return (
                        <li key={l.key} className={cn('space-y-2 rounded-lg border border-dashed p-3', !l.discountFor && 'border-attention-border bg-attention-wash/50')}>
                          <div className="flex items-start gap-2">
                            <span className="mt-3 w-5 shrink-0 text-sm text-muted-foreground tabular-nums">{i + 1}</span>
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="mt-2.5 font-medium">ส่วนลด</p>
                              {l.printed && <p className="text-xs text-muted-foreground">บนบิล: “{l.printed}”</p>}
                            </div>
                            <Button variant="ghost" size="icon" className="size-12 shrink-0 text-muted-foreground"
                              aria-label={`ลบรายการ ${i + 1}`} onClick={() => removeLine(l.key)}>
                              <Trash2Icon className="size-5" />
                            </Button>
                          </div>
                          <div className="grid grid-cols-2 gap-2 pl-7">
                            <label className="space-y-1">
                              <span className="text-xs text-muted-foreground">หักจากรายการ</span>
                              <NativeSelect
                                aria-label={`หักจากรายการ (ส่วนลด รายการ ${i + 1})`}
                                className={cn(FIELD, !l.discountFor && 'border-attention-border')}
                                value={l.discountFor ?? ''}
                                onChange={(e) => setLine(l.key, { discountFor: e.target.value || null })}
                              >
                                <option value="">— เลือกรายการ —</option>
                                {draft.lines.map((x, j) => !x.discount && (
                                  <option key={x.key} value={x.key}>{optionLabel(x, j)}</option>
                                ))}
                              </NativeSelect>
                            </label>
                            <label className="space-y-1">
                              <span className="text-xs text-muted-foreground">ยอด (บาท)</span>
                              <Input className={FIELD} type="number" step="0.01" inputMode="decimal" value={l.amount}
                                aria-label={`ยอด รายการ ${i + 1}`} onChange={(e) => setLine(l.key, { amount: e.target.value })} />
                            </label>
                          </div>
                        </li>
                      );
                    }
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
                  })()])}
                  {headersBefore(draft.lines.length)}
                </ul>
                <Button variant="outline" className="h-12 w-full border-dashed text-base" onClick={addLine}>
                  <PlusIcon /> เพิ่มรายการเอง
                </Button>
              </div>

              {/* fixed footer: totals + confirm stay in reach of the thumb */}
              <div className="space-y-2 border-t bg-popover px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span>รวม {itemCount} รายการ{discountCount > 0 && ` · ส่วนลด ${discountCount}`}</span>
                  <span className="text-lg font-semibold tabular-nums">{baht(sum)} บาท</span>
                </div>
                {totalOff && (
                  <p className="text-right text-xs text-attention-text">
                    ไม่ตรงกับยอดบิล {baht(total)} (ต่าง {baht(sum - total)})
                  </p>
                )}
                <ErrorText text={error ?? act.error} />
                {blocker && (
                  <p id="sb-blocker" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <TriangleAlertIcon className="size-3.5 shrink-0" /> {blocker}
                  </p>
                )}
                <div className="flex gap-2">
                  <Button variant="outline" className="hidden h-12 sm:inline-flex" onClick={close} disabled={busy}>ยกเลิก</Button>
                  <Button
                    className="h-12 flex-1 text-base"
                    onClick={confirm}
                    disabled={busy || act.pending || !!blocker}
                    aria-describedby={blocker ? 'sb-blocker' : undefined}
                  >
                    {busy ? <><Loader2Icon className="animate-spin" /> กำลังบันทึก…</> : `ยืนยันบิลนี้ (${itemCount} รายการ)`}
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

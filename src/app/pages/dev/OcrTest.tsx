import { useEffect, useRef, useState, type DragEvent } from 'react';
import { AlertTriangle, CheckCircle2, Copy, FileText, Loader2, RotateCcw, ScanText, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { OCR_ACCEPT, checkReceiptFile, normalizeReceiptDocs, ocrErrorText, type ReceiptOcr } from '@/domain';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { PageHeader } from '../../components/PageHeader';
import { cn } from '../../lib/utils';

type Result =
  | { ok: true; docs: ReceiptOcr[]; body: unknown; roundTripMs: number }
  | { ok: false; status: number; message: string; body: unknown };

type LogEntry = { at: string; file: string; size: number; status: number; ms: number; text: string; ok: boolean };

const money = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sizeText = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function Conf({ v }: { v: number | undefined }) {
  if (v === undefined) return null;
  const pct = Math.round(v * 100);
  return (
    <Badge variant={v >= 0.9 ? 'success' : v >= 0.7 ? 'pending' : 'attention'} className="tabular-nums" title="ความมั่นใจของ OCR">
      {pct}%
    </Badge>
  );
}

function Field({ label, value, conf, mono }: { label: string; value: string | null; conf?: number; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)_auto] items-baseline gap-2 border-b border-border py-2 last:border-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={cn('min-w-0 break-words text-sm', !value && 'text-muted-foreground', mono && 'tabular-nums')}>{value ?? '—'}</dd>
      <Conf v={conf} />
    </div>
  );
}

/** Dev-only page (route /dev/ocr): upload a receipt and inspect what iApp Receipt OCR reads from it. */
export function OcrTest() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [withRaw, setWithRaw] = useState(true);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [drag, setDrag] = useState(false);
  const [page, setPage] = useState(0);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => {
    if (!busy) return;
    const t0 = Date.now();
    const id = setInterval(() => setElapsed(Date.now() - t0), 100);
    return () => clearInterval(id);
  }, [busy]);

  function pick(f: File | undefined) {
    if (!f) return;
    const err = checkReceiptFile(f);
    setFileError(err);
    setResult(null);
    setFile(err ? null : f);
    setPreview(!err && f.type.startsWith('image/') && !/hei[cf]/i.test(f.type) ? URL.createObjectURL(f) : null);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDrag(false);
    pick(e.dataTransfer.files[0]);
  }

  async function send() {
    if (!file || busy) return;
    setBusy(true);
    setElapsed(0);
    setResult(null);
    setPage(0);
    const t0 = Date.now();
    const at = new Date().toLocaleTimeString('th-TH', { hour12: false });
    const addLog = (status: number, ok: boolean, text: string) =>
      setLogs((l) => [{ at, file: file.name, size: file.size, status, ms: Date.now() - t0, ok, text }, ...l].slice(0, 30));
    const fd = new FormData();
    fd.set('file', file, file.name);
    fd.set('return_ocr', String(withRaw));
    try {
      const res = await fetch('/api/ocr-receipt', { method: 'POST', body: fd });
      const payload = (await res.json().catch(() => null)) as
        | { body?: unknown; roundTripMs?: number; error?: string; upstreamStatus?: number }
        | null;
      const body = payload?.body ?? payload;
      if (!res.ok) {
        const code = (payload?.error ?? (body as { code?: string } | null)?.code) || null;
        const message = ocrErrorText(res.status, code);
        setResult({ ok: false, status: res.status, message, body });
        addLog(res.status, false, message);
        return;
      }
      try {
        const docs = normalizeReceiptDocs(body);
        setResult({ ok: true, docs, body, roundTripMs: payload?.roundTripMs ?? 0 });
        addLog(res.status, true, `${docs.length} หน้า · ${docs.reduce((n, d) => n + d.items.length, 0)} รายการ`);
      } catch (e) {
        const message = e instanceof Error ? e.message : 'อ่านผลลัพธ์ไม่ได้';
        setResult({ ok: false, status: res.status, message, body });
        addLog(res.status, false, `${message} · keys: ${Object.keys((body ?? {}) as object).join(', ') || '-'}`);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'ส่งไม่สำเร็จ';
      setResult({ ok: false, status: 0, message, body: null });
      addLog(0, false, message);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setFile(null);
    setPreview(null);
    setResult(null);
    setFileError(null);
    if (input.current) input.current.value = '';
  }

  const docs = result?.ok ? result.docs : [];
  const d = docs[Math.min(page, docs.length - 1)] ?? null;

  return (
    <main className="mx-auto max-w-[var(--content-width)] space-y-6 px-[var(--gutter)] py-8 pb-24">
      <PageHeader
        back={{ to: '/', label: 'กลับหน้าหลัก' }}
        title="ทดสอบ OCR ใบเสร็จ"
        aside={<Badge variant="info">หน้าทดสอบ · dev เท่านั้น</Badge>}
        description="อัปโหลดใบเสร็จแล้วดูว่า iApp Receipt OCR อ่านอะไรได้บ้าง ส่ง 1 ครั้งใช้ 1 เครดิตต่อหน้า"
      />

      <div className="grid items-start gap-6 lg:grid-cols-[5fr_7fr]">
        <Card className="lg:sticky lg:top-24">
          <CardHeader>
            <CardTitle>ไฟล์ใบเสร็จ</CardTitle>
            <CardDescription>PDF, JPG, PNG, WebP, HEIC, TIFF, GIF · ไม่เกิน 50 MB · ด้านยาวควรเกิน 1,600 px</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={onDrop}
              className={cn(
                'flex min-h-56 cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border-2 border-dashed border-border bg-muted/50 p-4 text-center transition-colors hover:bg-muted',
                drag && 'border-primary bg-primary/10',
              )}
            >
              <input
                ref={input}
                type="file"
                accept={[...OCR_ACCEPT, '.heic', '.heif'].join(',')}
                className="sr-only"
                aria-label="เลือกไฟล์ใบเสร็จ"
                onChange={(e) => pick(e.target.files?.[0])}
              />
              {preview ? (
                <img src={preview} alt="ตัวอย่างใบเสร็จ" className="max-h-[28rem] w-auto rounded-lg object-contain" />
              ) : file ? (
                <>
                  <FileText className="size-10 text-muted-foreground" aria-hidden />
                  <span className="text-sm">ดูตัวอย่างไม่ได้ แต่ส่งตรวจได้</span>
                </>
              ) : (
                <>
                  <Upload className="size-8 text-muted-foreground" aria-hidden />
                  <span className="font-medium">ลากไฟล์มาวาง หรือกดเพื่อเลือก</span>
                  <span className="text-sm text-muted-foreground">ถ่ายตรง แสงสม่ำเสมอ เห็นทั้งใบ</span>
                </>
              )}
            </label>

            {file && (
              <p className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{file.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{sizeText(file.size)}</span>
              </p>
            )}
            {fileError && <p role="alert" className="text-sm text-attention-text">{fileError}</p>}

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={withRaw} onChange={(e) => setWithRaw(e.target.checked)} />
              ขอข้อความดิบ (raw OCR) มาด้วย
            </label>

            <div className="flex flex-wrap gap-2">
              <Button onClick={send} disabled={!file || busy}>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <ScanText aria-hidden />}
                {busy ? `กำลังอ่าน… ${(elapsed / 1000).toFixed(1)} วิ` : 'ส่งอ่าน OCR'}
              </Button>
              {(file || result) && (
                <Button variant="outline" onClick={reset} disabled={busy}>
                  <RotateCcw aria-hidden /> เริ่มใหม่
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">ปกติใช้เวลาราว 7–10 วินาทีต่อใบ</p>
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-6" aria-live="polite">
          {!result && !busy && (
            <Card>
              <CardContent className="py-10 text-center text-muted-foreground">ผลการอ่านจะแสดงตรงนี้</CardContent>
            </Card>
          )}

          {result && !result.ok && (
            <Card className="border-attention-border bg-attention-wash">
              <CardContent className="space-y-2">
                <p className="flex items-center gap-2 font-semibold text-attention-text">
                  <AlertTriangle className="size-5" aria-hidden /> {result.message}
                </p>
                {result.status > 0 && <p className="text-sm text-attention-text">HTTP {result.status}</p>}
                {result.body != null && (
                  <pre className="max-h-48 overflow-auto rounded-lg bg-card p-3 text-xs">{JSON.stringify(result.body, null, 2)}</pre>
                )}
              </CardContent>
            </Card>
          )}

          {d && result?.ok && (
            <>
              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <CheckCircle2 className="size-5 text-success-text" aria-hidden /> อ่านสำเร็จ
                  </CardTitle>
                  <span className="text-sm tabular-nums text-muted-foreground">
                    OCR {d.processMs !== null ? `${(d.processMs / 1000).toFixed(1)} วิ` : '—'} · ไป-กลับ {(result.roundTripMs / 1000).toFixed(1)} วิ
                  </span>
                </CardHeader>
                <CardContent>
                  {docs.length > 1 && (
                    <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="หน้าเอกสาร">
                      {docs.map((_, i) => (
                        <Button key={i} size="sm" variant={i === page ? 'default' : 'outline'} role="tab" aria-selected={i === page} onClick={() => setPage(i)}>
                          หน้า {i + 1}
                        </Button>
                      ))}
                    </div>
                  )}
                  <dl>
                    <Field label="ประเภทเอกสาร" value={d.type} conf={d.confidence.invoiceType} />
                    <Field label="ร้าน / ผู้ออก" value={d.issuer.name} conf={d.confidence.issuerName} />
                    <Field label="เลขผู้เสียภาษี" value={d.issuer.taxId} conf={d.confidence.issuerTaxID} mono />
                    <Field label="ที่อยู่ร้าน" value={d.issuer.address} />
                    <Field label="โทรร้าน" value={d.issuer.phone} mono />
                    <Field label="เล่มที่" value={d.book} conf={d.confidence.invoiceBook} mono />
                    <Field label="เลขที่ใบเสร็จ" value={d.number} conf={d.confidence.invoiceID} mono />
                    <Field
                      label="วันที่"
                      value={d.dateText ? `${d.dateText}${d.date ? ` → ${d.date}` : ' (แปลงวันที่ไม่ได้)'}` : null}
                      conf={d.confidence.invoiceDate}
                      mono
                    />
                    <Field label="ชำระโดย" value={d.paymentMethod} conf={d.confidence.paymentMethod} />
                    {d.paymentRef && <Field label="อ้างอิงการชำระ" value={d.paymentRef} mono />}
                    {(d.customer.name || d.customer.taxId) && (
                      <>
                        <Field label="ลูกค้า" value={d.customer.name} />
                        <Field label="เลขภาษีลูกค้า" value={d.customer.taxId} mono />
                      </>
                    )}
                  </dl>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                  <CardTitle>รายการสินค้า ({d.items.length})</CardTitle>
                  <Conf v={d.confidence.items} />
                </CardHeader>
                <CardContent className="space-y-4">
                  {d.items.length === 0 ? (
                    <p className="text-sm text-muted-foreground">ไม่พบรายการสินค้า</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-10">#</TableHead>
                            <TableHead>สินค้า</TableHead>
                            <TableHead className="text-right">จำนวน</TableHead>
                            <TableHead className="text-right">ราคา/หน่วย</TableHead>
                            <TableHead className="text-right">รวม</TableHead>
                            <TableHead className="text-right">ลด</TableHead>
                            <TableHead className="text-right">สุทธิ</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {d.items.map((it, i) => (
                            <TableRow key={i}>
                              <TableCell className="tabular-nums text-muted-foreground">{it.no ?? i + 1}</TableCell>
                              <TableCell className="whitespace-normal">
                                {it.name || <span className="text-muted-foreground">(ไม่มีชื่อ)</span>}
                                {it.code && <span className="block text-xs text-muted-foreground">{it.code}</span>}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">{it.qty ?? '—'}</TableCell>
                              <TableCell className="text-right tabular-nums">{money(it.unitCost)}</TableCell>
                              <TableCell className="text-right tabular-nums">{money(it.total)}</TableCell>
                              <TableCell className="text-right tabular-nums text-muted-foreground">{it.discount ? money(it.discount) : '—'}</TableCell>
                              <TableCell className={cn('text-right tabular-nums font-medium', (it.net ?? 0) < 0 && 'text-attention-text')}>{money(it.net)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}

                  <dl className="ml-auto max-w-sm text-sm">
                    {([
                      ['รวมก่อนส่วนลด', d.totalCost, 'totalCost'],
                      [d.discountText ? `ส่วนลด · ${d.discountText}` : d.discountPercent !== null ? `ส่วนลด ${d.discountPercent}%` : 'ส่วนลด', d.discount, 'discount'],
                      ['หลังส่วนลด', d.afterDiscount, 'totalCostAfterDiscount'],
                      ['VAT', d.vat, 'vat'],
                    ] as const).map(([label, v, k]) => (
                      <div key={k} className="flex items-center justify-between gap-3 py-1">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="flex items-center gap-2 tabular-nums">{money(v)} <Conf v={d.confidence[k]} /></dd>
                      </div>
                    ))}
                    <div className="mt-1 flex items-center justify-between gap-3 border-t border-border pt-2 text-base font-semibold">
                      <dt>ยอดสุทธิ</dt>
                      <dd className="flex items-center gap-2 tabular-nums">{money(d.grandTotal)} บาท <Conf v={d.confidence.grandTotal} /></dd>
                    </div>
                  </dl>

                  {d.amountInWords && <p className="text-right text-sm text-muted-foreground">({d.amountInWords})</p>}
                  {d.itemsMatch === false && (
                    <p className="flex items-start gap-2 rounded-xl bg-attention-wash p-3 text-sm text-attention-text">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                      ผลรวมรายการ {money(d.itemsSum)} ไม่ตรงกับยอดรวม {money(d.totalCost)} หรือยอดหลังส่วนลด {money(d.afterDiscount)} อาจอ่านรายการตกหล่นหรือผิด
                    </p>
                  )}
                  {d.itemsMatch === true && (
                    <p className="flex items-center gap-2 text-sm text-success-text">
                      <CheckCircle2 className="size-4" aria-hidden /> ผลรวมรายการ {money(d.itemsSum)} ตรงกับยอดในใบเสร็จ
                    </p>
                  )}
                </CardContent>
              </Card>

              {d.raw && (
                <Card>
                  <CardHeader><CardTitle>ข้อความดิบจาก OCR</CardTitle></CardHeader>
                  <CardContent>
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{d.raw}</pre>
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardContent>
                  <details>
                    <summary className="flex cursor-pointer items-center justify-between gap-2 font-medium">
                      JSON ที่ได้จาก iApp
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.preventDefault();
                          void navigator.clipboard.writeText(JSON.stringify(result.body, null, 2)).then(() => toast.success('คัดลอก JSON แล้ว'));
                        }}
                      >
                        <Copy aria-hidden /> คัดลอก
                      </Button>
                    </summary>
                    <pre className="mt-3 max-h-[32rem] overflow-auto rounded-lg bg-muted p-3 text-xs">{JSON.stringify(result.body, null, 2)}</pre>
                  </details>
                </CardContent>
              </Card>
            </>
          )}

          {logs.length > 0 && (
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-2">
                <CardTitle>Log การส่ง ({logs.length})</CardTitle>
                <Button variant="ghost" size="sm" onClick={() => setLogs([])}>ล้าง</Button>
              </CardHeader>
              <CardContent>
                <ol className="space-y-1 font-mono text-xs">
                  {logs.map((l, i) => (
                    <li key={i} className={cn('flex flex-wrap gap-x-3 rounded-md px-2 py-1', l.ok ? 'bg-muted/60' : 'bg-attention-wash text-attention-text')}>
                      <span>{l.at}</span>
                      <span className="tabular-nums">{l.status || 'ERR'}</span>
                      <span className="tabular-nums">{(l.ms / 1000).toFixed(1)}s</span>
                      <span className="max-w-48 truncate">{l.file}</span>
                      <span className="tabular-nums">{sizeText(l.size)}</span>
                      <span className="basis-full sm:basis-auto">{l.text}</span>
                    </li>
                  ))}
                </ol>
                <p className="mt-2 text-xs text-muted-foreground">log ฝั่งเซิร์ฟเวอร์ดูได้ใน terminal ที่รัน npm run dev (ขึ้นต้นด้วย [ocr-receipt])</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </main>
  );
}

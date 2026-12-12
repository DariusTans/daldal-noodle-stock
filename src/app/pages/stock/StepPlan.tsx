import { useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckIcon, ChevronRightIcon, FileText, RouteIcon, SearchIcon, TriangleAlertIcon, Upload } from 'lucide-react';
import {
  DomainError, lastBills, orderStops, parsePosExport, planProgress, planQty, plannedVendor, previousDay, recommended, roundStops, stockLevel,
  type PosParsed, type Product, type Round, type StockLevel, type VendorSource,
} from '@/domain';
import { cn } from '@/app/lib/utils';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Checkbox } from '@/app/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Progress } from '@/app/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { IconTile } from '../../components/IconTile';
import { StatusChip } from '../../components/StatusChip';
import { StickyActionBar } from '../../components/StickyActionBar';
import { fmtDate, fmtQty } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText, NativeSelect } from './common';
import { readReturn, RouteSheet } from './RouteSheet';

/** Colour and word for each stock level; the word keeps it readable without colour. */
const LEVEL: Record<StockLevel, { label: string; chip: string }> = {
  out: { label: 'หมด', chip: 'bg-destructive text-white border-destructive' },
  low: { label: 'น้อย', chip: 'bg-attention-wash text-attention-text border-attention-border' },
  ok: { label: 'พอใช้', chip: 'bg-muted text-muted-foreground border-border' },
  high: { label: 'เยอะ', chip: 'bg-plenty-wash text-plenty-text border-plenty-border' },
};
const LEVEL_ORDER: StockLevel[] = ['out', 'low', 'ok', 'high'];
const SOURCE_TAG: Record<VendorSource, string> = { plan: 'แผนรอบนี้', bill: 'บิลล่าสุด', default: 'ประจำ' };
const TAG = 'mt-0.5 inline-block rounded-full border px-1.5 text-[11px] leading-4';
const unitOf = (p: Product) => p.posUnit || 'หน่วย POS';

type Row = { p: Product; left: number };
/** One store section of the list; `kind` 'skip' holds the products with nothing to buy this round. */
type Group = { key: string; kind: 'vendor' | 'none' | 'skip'; no: number; name: string; rows: Row[] };

export function StepPlan({ round, onNext, readOnly }: { round: Round; onNext: () => void; readOnly?: boolean }) {
  const { state } = useShop();
  const act = useAction();
  const imp = useAction();
  const next = useAction();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [parsed, setParsed] = useState<PosParsed | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  /** '' = automatic (last bill / regular vendor). */
  const [vendor, setVendor] = useState('');
  const [vendorsOpen, setVendorsOpen] = useState(false);
  const [query, setQuery] = useState('');
  /** Section open/closed as the user set it; unset = the default (see `isOpen`). */
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkVendor, setBulkVendor] = useState('');
  /** Stock levels picked in the summary chips; empty = show every level. */
  const [levels, setLevels] = useState<StockLevel[]>([]);
  const toggleLevel = (l: StockLevel) =>
    setLevels((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));
  const date = round.date;
  const posDay = fmtDate(previousDay(date));

  const rows = useMemo(
    () => {
      const all = (round.posImport?.rows ?? []).flatMap((r) => {
        const p = state.products.find((x) => x.id === r.productId);
        return p ? [{ p, left: r.left }] : [];
      });
      const want = (x: { p: (typeof all)[number]['p']; left: number }) => planQty(round, x.p, x.left) > 0;
      // rows to buy first; both groups keep POS-file order
      return [...all.filter(want), ...all.filter((x) => !want(x))];
    },
    [round, state.products],
  );
  const q = query.trim().toLowerCase();
  const matches = ({ p, left }: Row) =>
    (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)) &&
    (levels.length === 0 || levels.includes(stockLevel(p.goal, left)));

  // store sections in shopping-route order, then "no store yet", then what needs no buying
  const groups = useMemo((): Group[] => {
    const byId = new Map(rows.map((r) => [r.p.id, r]));
    let no = 0;
    const stores = orderStops(state.home, roundStops(state, round), readReturn()).map((s): Group => ({
      key: s.vendorId ?? 'none',
      kind: s.vendorId ? 'vendor' : 'none',
      no: s.vendorId ? ++no : 0,
      name: s.name,
      rows: s.items.flatMap((i) => byId.get(i.productId) ?? []),
    }));
    const skip = rows.filter((r) => planQty(round, r.p, r.left) <= 0);
    return skip.length ? [...stores, { key: 'skip', kind: 'skip', no: 0, name: 'ไม่ต้องซื้อรอบนี้', rows: skip }] : stores;
  }, [rows, state, round]);
  const checkedIn = (g: Group) => g.rows.filter((r) => round.checks[r.p.id]).length;
  /** Every section starts open; only the user's own toggle closes one. */
  const isOpen = (g: Group) => openGroups[g.key] ?? true;
  const setOpen = (g: Group, o: boolean) => setOpenGroups((cur) => ({ ...cur, [g.key]: o }));
  const shownGroups = groups.map((g) => ({ g, shown: g.rows.filter(matches) })).filter((x) => x.shown.length > 0);
  const unassigned = groups.find((g) => g.kind === 'none');

  // last-bill vendor per product: one pass over the history per state change, not per row/render
  const bills = useMemo(() => lastBills(state), [state]);
  const progress = useMemo(() => planProgress(state, round), [state, round]);

  const levelCount = useMemo(() => {
    const n: Record<StockLevel, number> = { out: 0, low: 0, ok: 0, high: 0 };
    for (const { p, left } of rows) n[stockLevel(p.goal, left)]++;
    return n;
  }, [rows]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const csv = await f.text();
    setParseError(null);
    setParsed(null);
    try {
      setParsed(parsePosExport(csv));
    } catch (e) {
      setParseError(e instanceof DomainError ? e.message : 'อ่านไฟล์ไม่ได้');
    }
    imp.setError(null);
    setFile({ name: f.name, csv });
  };
  const confirmImport = async () => {
    if (!file) return;
    if (await imp.run('importPos', { date, fileName: file.name, csv: file.csv }, 'รับยอดจาก POS แล้ว')) {
      setFile(null);
    }
  };

  const editRow = rows.find((r) => r.p.id === editing);
  const vendorName = (id: string) => state.vendors.find((v) => v.id === id)?.name ?? '—';
  /** The automatic choice for a product, i.e. what applies when this round's plan names no vendor. */
  const autoVendor = (productId: string) => plannedVendor(state, { ...round, planVendor: {} }, productId, bills);
  const openEdit = (productId: string, n: number) => {
    act.setError(null);
    setQty(String(n));
    setVendor(round.planVendor?.[productId] ?? '');
    setEditing(productId);
  };
  const savePlanQty = async () => {
    if (!editing) return;
    if (!(await act.run('setPlanQty', { date, productId: editing, qty: Number(qty) }, 'บันทึกจำนวนในแผนแล้ว'))) return;
    if (vendor !== (round.planVendor?.[editing] ?? '')) {
      if (!(await act.run('setPlanVendor', { date, productIds: [editing], vendorId: vendor || null }))) return;
    }
    setEditing(null);
  };
  /** Prototype: going on to step 2 confirms the plan. */
  const confirmAndNext = async () => {
    if (readOnly) return onNext();
    if (await next.run('savePlan', { date }, 'ยืนยันแผนซื้อแล้ว')) onNext();
  };

  const toggle = (p: Product, c: boolean) => void act.run('toggleCheck', { date, productId: p.id, checked: c });
  /** In a store section the header names the store, so the row only says where that choice came from. */
  const vendorCell = (p: Product, withName: boolean) => {
    const pv = plannedVendor(state, round, p.id, bills);
    if (!withName && !pv) return null;
    return pv ? (
      <>
        {withName && (
          <><span className={pv.source === 'plan' ? 'font-semibold' : 'text-muted-foreground'}>{vendorName(pv.vendorId)}</span>{' '}</>
        )}
        <span className={cn(TAG, pv.source === 'plan' ? 'border-primary-border bg-primary-tint' : 'text-muted-foreground')}>
          {SOURCE_TAG[pv.source]}
        </span>
      </>
    ) : (
      <span className={cn(TAG, 'text-muted-foreground')}>ยังไม่ระบุร้าน</span>
    );
  };
  const openBulk = () => {
    act.setError(null);
    setBulkVendor('');
    setBulkOpen(true);
  };
  const saveBulk = async () => {
    if (!unassigned || !bulkVendor) return;
    const ids = unassigned.rows.map((r) => r.p.id);
    if (await act.run('setPlanVendor', { date, productIds: ids, vendorId: bulkVendor }, `กำหนดร้านให้ ${ids.length} รายการแล้ว`)) {
      setBulkOpen(false);
    }
  };

  /** Section title: route number, store, how many to buy and how many are already bought. */
  const groupHeader = (g: Group) => {
    const done = checkedIn(g);
    const total = g.rows.length;
    const complete = g.kind !== 'skip' && done === total;
    const open = isOpen(g);
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(g, !open)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden />
          {g.kind === 'vendor' && (
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground tabular-nums">
              {g.no}
            </span>
          )}
          {g.kind === 'none' && <TriangleAlertIcon className="size-4 shrink-0 text-attention-text" aria-hidden />}
          <span className={cn('truncate font-semibold', g.kind === 'none' && 'text-attention-text', g.kind === 'skip' && 'font-medium text-muted-foreground')}>
            {g.name}
          </span>
          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
            {g.kind === 'skip' ? `${total} รายการ` : complete ? (
              <span className="inline-flex items-center gap-1 text-plenty-text"><CheckIcon className="size-3.5" aria-hidden /> ซื้อครบ {done}/{total}</span>
            ) : `${total} รายการ · ซื้อแล้ว ${done}/${total}`}
          </span>
        </button>
        {g.kind !== 'skip' && !complete && (
          <Progress value={(done / total) * 100} className="h-1.5 w-20 shrink-0" aria-label={`ความคืบหน้า ${g.name}`} />
        )}
        {g.kind === 'none' && !readOnly && (
          <Button size="sm" variant="outline" className="h-8" onClick={openBulk}>กำหนดร้านให้ทั้งกลุ่ม</Button>
        )}
      </div>
    );
  };

  const planButton = (p: Product, n: number, className?: string) =>
    readOnly ? (
      <span className={cn('font-semibold tabular-nums', className)}>ซื้อ {fmtQty(n)}</span>
    ) : (
      <Button size="sm" variant="outline" className={className} onClick={() => openEdit(p.id, n)}>ซื้อ {fmtQty(n)}</Button>
    );

  return (
    <div className="space-y-4">
      <input
        ref={fileInput}
        id="pos-file"
        type="file"
        accept=".csv,text/csv"
        aria-label="ไฟล์ POS (.csv)"
        className="sr-only"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {!round.posImport && (
        <Card>
          <CardHeader>
            <CardTitle className="card-title-lg">รับยอดคงเหลือหลังปิดร้าน</CardTitle>
            <CardDescription>ยอดจาก LOY POS ณ {posDay}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-field p-3">
              <IconTile icon={FileText} />
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-medium">ไฟล์ส่งออกรายการสินค้าจาก POS (.csv)</div>
                <div className="text-muted-foreground">ใช้เทียบยอดคงเหลือกับเป้าหมายของแต่ละสินค้า</div>
              </div>
              {!readOnly && (
                <Button onClick={() => fileInput.current?.click()}><Upload /> เลือกไฟล์ POS</Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {round.posImport && (
        <>
          <Card className="gap-3 pb-0">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5">
                <CardTitle className="card-title-lg">รายการแนะนำซื้อ</CardTitle>
                <CardDescription>ติ๊กซื้อแล้วไว้ติดตามระหว่างซื้อ ข้ามไปบันทึกของซื้อได้ทุกเมื่อ</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip tone="success">รับยอดแล้ว</StatusChip>
                <span className="rounded-full border bg-field px-2.5 py-0.5 text-xs font-medium tabular-nums" aria-label="ความคืบหน้าการซื้อ">
                  ซื้อแล้ว {progress.checked}/{progress.total}
                </span>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-field px-3 py-2 text-sm">
                <FileText className="size-4 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  {round.posImport.fileName} · {round.posImport.rows.length} รายการ · ยอดหลังปิดร้าน {posDay}
                </span>
                {!readOnly && (
                  <Button size="sm" variant="ghost" onClick={() => fileInput.current?.click()}><Upload /> เปลี่ยนไฟล์</Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap gap-2" role="group" aria-label="กรองตามของคงเหลือ">
                  {LEVEL_ORDER.map((l) => {
                    const on = levels.includes(l);
                    const dim = levels.length > 0 && !on;
                    return (
                      <button
                        key={l}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleLevel(l)}
                        className={cn(
                          'inline-flex cursor-pointer items-baseline gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition',
                          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none',
                          LEVEL[l].chip,
                          on && 'ring-2 ring-foreground/70 ring-offset-1',
                          dim && 'opacity-45 hover:opacity-80',
                        )}
                      >
                        {LEVEL[l].label}
                        <span className="font-semibold tabular-nums">{levelCount[l]}</span>
                      </button>
                    );
                  })}
                  {levels.length > 0 && (
                    <Button size="sm" variant="ghost" className="h-8" onClick={() => setLevels([])}>ล้างตัวกรอง</Button>
                  )}
                </div>
                <div className="relative ml-auto w-full sm:w-64">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input
                    type="search"
                    aria-label="ค้นหาสินค้า"
                    placeholder="ค้นหาสินค้าหรือรหัส"
                    className="pl-9"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              </div>
            </CardContent>

            {shownGroups.length === 0 && <p className="px-5 pb-6 text-center text-sm text-muted-foreground">{levels.length > 0 && !q ? 'ไม่มีสินค้าในสถานะที่เลือก' : 'ไม่พบสินค้าที่ค้นหา'}</p>}

            {/* desktop table */}
            <div className="hidden overflow-x-auto sm:block">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">สินค้า / หน่วย POS</TableHead>
                    <TableHead className="text-right">เหลือ</TableHead>
                    <TableHead className="text-right">เป้าหมาย</TableHead>
                    <TableHead className="text-right font-semibold text-foreground">แนะนำ</TableHead>
                    <TableHead>แผนซื้อ</TableHead>
                    <TableHead>ร้าน</TableHead>
                    <TableHead className="pr-5">ซื้อแล้ว</TableHead>
                  </TableRow>
                </TableHeader>
                {shownGroups.map(({ g, shown }) => (
                <TableBody key={g.key} className="border-t">
                  <TableRow className={cn('hover:bg-transparent', g.kind === 'none' ? 'bg-attention-wash/40' : 'bg-field')}>
                    <TableCell colSpan={7} className="px-5 py-2.5 whitespace-normal">{groupHeader(g)}</TableCell>
                  </TableRow>
                  {isOpen(g) && shown.map(({ p, left }) => {
                    const n = planQty(round, p, left);
                    const lv = LEVEL[stockLevel(p.goal, left)];
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="pl-5 whitespace-normal">
                          <div className="font-medium">{p.name}</div>
                          <div className="text-xs text-muted-foreground">{p.sku} · {unitOf(p)}</div>
                        </TableCell>
                        <TableCell className="text-right">
                          <span className={cn('inline-flex min-w-[4.5rem] items-center justify-end gap-1.5 rounded-full border px-2 py-0.5 tabular-nums', lv.chip)}>
                            <span className="text-xs font-normal">{lv.label}</span>
                            <span className="font-semibold">{fmtQty(left)}</span>
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{fmtQty(p.goal)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{fmtQty(recommended(p, left))}</TableCell>
                        <TableCell>{planButton(p, n)}</TableCell>
                        <TableCell className="max-w-48 whitespace-normal text-sm">{vendorCell(p, g.kind === 'skip')}</TableCell>
                        <TableCell className="pr-5">
                          <Checkbox
                            aria-label={`ซื้อแล้ว ${p.name}`}
                            checked={!!round.checks[p.id]}
                            disabled={readOnly}
                            onCheckedChange={(c) => toggle(p, c === true)}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                ))}
              </Table>
            </div>

            {/* mobile cards */}
            <div className="border-t sm:hidden">
              {shownGroups.map(({ g, shown }) => (
              <section key={g.key} className="border-b last:border-b-0">
                <div className={cn('sticky top-0 z-10 border-b px-4 py-2.5', g.kind === 'none' ? 'bg-attention-wash' : 'bg-field')}>
                  {groupHeader(g)}
                </div>
                {isOpen(g) && (
              <ul className="divide-y">
              {shown.map(({ p, left }) => {
                const n = planQty(round, p, left);
                const lv = LEVEL[stockLevel(p.goal, left)];
                return (
                  <li key={p.id} className="space-y-2 px-4 py-3">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{p.name}</div>
                        <div className="text-xs text-muted-foreground">{p.sku} · {unitOf(p)}</div>
                      </div>
                      {planButton(p, n, 'shrink-0')}
                    </div>
                    <dl className="grid grid-cols-3 gap-2 rounded-xl bg-muted/60 p-2 text-center text-sm">
                      <div>
                        <dt className="text-xs text-muted-foreground">เหลือ</dt>
                        <dd>
                          <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 tabular-nums', lv.chip)}>
                            <span className="text-xs">{lv.label}</span>
                            <span className="font-semibold">{fmtQty(left)}</span>
                          </span>
                        </dd>
                      </div>
                      <div><dt className="text-xs text-muted-foreground">เป้าหมาย</dt><dd className="tabular-nums">{fmtQty(p.goal)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">แนะนำ</dt><dd className="font-semibold tabular-nums">{fmtQty(recommended(p, left))}</dd></div>
                    </dl>
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0">{vendorCell(p, g.kind === 'skip')}</span>
                      <Label className="flex shrink-0 items-center gap-2">
                        <Checkbox checked={!!round.checks[p.id]} disabled={readOnly} onCheckedChange={(c) => toggle(p, c === true)} />
                        ซื้อแล้ว
                      </Label>
                    </div>
                  </li>
                );
              })}
              </ul>
                )}
              </section>
              ))}
            </div>
          </Card>
          <ErrorText text={editing || bulkOpen ? null : (act.error ?? next.error)} />
          <StickyActionBar
            start={<Button variant="outline" onClick={() => setVendorsOpen(true)}><RouteIcon /> ลำดับร้านแนะนำ</Button>}
            end={<Button onClick={() => void confirmAndNext()} disabled={next.pending}>ไปบันทึกของซื้อ <ArrowRight /></Button>}
          />
        </>
      )}

      <Dialog open={!!file} onOpenChange={(o) => !o && setFile(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ตรวจไฟล์ POS</DialogTitle>
            <DialogDescription>ข้อมูลหลังปิดร้าน ณ {posDay}</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-3 rounded-2xl border bg-field p-3 text-sm">
            <IconTile icon={FileText} />
            <div className="min-w-0">
              <div className="truncate font-medium">{file?.name}</div>
              {parsed && (
                <div className="text-muted-foreground">สาขา {parsed.location} · {parsed.rows.length} รายการสำหรับเทียบกับเป้าหมาย</div>
              )}
            </div>
          </div>
          <ErrorText text={parseError ?? imp.error} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setFile(null)}>ยกเลิก</Button>
            <Button onClick={confirmImport} disabled={!parsed || imp.pending}>ยืนยันรับยอด</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>ปรับจำนวนในรายการซื้อ</DialogTitle>
            <DialogDescription>
              {editRow && `${editRow.p.name} · แนะนำ ${fmtQty(recommended(editRow.p, editRow.left), unitOf(editRow.p))}`}
            </DialogDescription>
          </DialogHeader>
          <form id="plan-form" noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); void savePlanQty(); }}>
            <div className="space-y-1.5">
              <Label htmlFor="plan-qty">จำนวนที่วางแผนจะซื้อ ({editRow ? unitOf(editRow.p) : ''})</Label>
              <Input
                id="plan-qty" type="number" min="0" step="any" inputMode="decimal" autoFocus
                className="h-12 text-base md:text-base" value={qty}
                onFocus={(e) => e.target.select()} onChange={(e) => setQty(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-vendor">ร้านที่ตั้งใจไปซื้อ</Label>
              <NativeSelect id="plan-vendor" className="h-12 text-base" value={vendor} onChange={(e) => setVendor(e.target.value)}>
                <option value="">
                  {(() => {
                    const a = editing ? autoVendor(editing) : null;
                    return a ? `อัตโนมัติ — ${vendorName(a.vendorId)} (${SOURCE_TAG[a.source]})` : 'อัตโนมัติ — ยังไม่ระบุ';
                  })()}
                </option>
                {state.vendors.map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </NativeSelect>
            </div>
            <ErrorText text={act.error} />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>ยกเลิก</Button>
            <Button type="submit" form="plan-form" disabled={act.pending}>บันทึกแผน</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>กำหนดร้านให้ทั้งกลุ่ม</DialogTitle>
            <DialogDescription>
              {unassigned && `${unassigned.rows.length} รายการที่ยังไม่ระบุร้าน จะไปซื้อที่ร้านนี้ในรอบนี้`}
            </DialogDescription>
          </DialogHeader>
          <form id="bulk-form" noValidate className="space-y-3" onSubmit={(e) => { e.preventDefault(); void saveBulk(); }}>
            <ul className="max-h-40 overflow-y-auto rounded-xl border bg-field px-3 py-2 text-sm">
              {unassigned?.rows.map(({ p }) => <li key={p.id}>{p.name}</li>)}
            </ul>
            <div className="space-y-1.5">
              <Label htmlFor="bulk-vendor">ร้านที่ตั้งใจไปซื้อ</Label>
              <NativeSelect id="bulk-vendor" className="h-12 text-base" value={bulkVendor} onChange={(e) => setBulkVendor(e.target.value)}>
                <option value="" disabled>เลือกร้าน</option>
                {state.vendors.map((v) => (
                  <option key={v.id} value={v.id}>{v.name}</option>
                ))}
              </NativeSelect>
            </div>
            <ErrorText text={act.error} />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkOpen(false)}>ยกเลิก</Button>
            <Button type="submit" form="bulk-form" disabled={!bulkVendor || act.pending}>บันทึก</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RouteSheet round={round} open={vendorsOpen} onOpenChange={setVendorsOpen} />
    </div>
  );
}

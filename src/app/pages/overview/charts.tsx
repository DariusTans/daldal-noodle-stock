/** Overview charts, prototype style: KPI tile + interactive chart. Bars carry data-testid="bar". */
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  REQUEST_STATUS_LABEL, donutSegments, formatBaht, planVsBought, requestsByStatus, stockoutWindow,
  weeklyPurchases, type RequestStatus, type ShopState,
} from '@/domain';
import { Card } from '@/app/components/ui/card';
import { cn } from '../../lib/utils';
import { NativeSelect } from '../stock/common';
import { fmtDate, fmtDay, fmtQty } from '../../lib/format';

const SELECT = 'h-10 w-auto max-w-full rounded-xl border-input bg-field/80';

function ChartCard({ id, title, subtitle, controls, kpi, children }: {
  id: string; title: string; subtitle?: ReactNode; controls?: ReactNode; kpi?: ReactNode; children: ReactNode;
}) {
  return (
    <Card data-testid={id} role="group" aria-label={title} className="gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-[650]">{title}</h3>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {controls && <div className="flex flex-wrap gap-2">{controls}</div>}
      </div>
      <div className={cn('grid gap-4', kpi && 'sm:grid-cols-[minmax(140px,168px)_1fr]')}>
        {kpi}
        <div className="min-w-0">{children}</div>
      </div>
    </Card>
  );
}

const KPI_TONE = {
  info: 'border-info-border bg-info-wash text-info-text',
  attention: 'border-attention-border bg-attention-wash text-attention-text',
  plain: 'border-border bg-muted text-foreground',
} as const;

function Kpi({ tone, label, value, unit, note }: {
  tone: keyof typeof KPI_TONE; label: ReactNode; value: ReactNode; unit?: string; note?: ReactNode;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-3 self-start rounded-xl border p-3 max-sm:w-full sm:flex-col sm:items-start sm:justify-start', KPI_TONE[tone])}>
      <div className="text-sm">{label}</div>
      <div className="text-right sm:text-left">
        <div className="flex flex-wrap items-baseline gap-x-1 max-sm:justify-end">
          <span className="text-[22px] font-bold leading-tight tabular-nums">{value}</span>
          {unit && <span className="text-sm">{unit}</span>}
        </div>
        {note && <div className="text-xs opacity-80">{note}</div>}
      </div>
    </div>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return <div className="rounded-lg bg-foreground px-3 py-2 text-xs text-background shadow-md">{children}</div>;
}

const Empty = ({ text = 'ยังไม่มีข้อมูล' }: { text?: string }) => (
  <p className="flex h-32 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">{text}</p>
);

/** Horizontal meter (stockout rows). */
function Meter({ value, max }: { value: number; max: number }) {
  const w = max > 0 ? Math.max(value > 0 ? 4 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-attention-wash">
      <div data-testid="bar" className="h-full rounded-full bg-sauce" style={{ width: `${w}%` }} />
    </div>
  );
}

export function WeeklyChart({ state, end }: { state: ShopState; end: string }) {
  const [by, setBy] = useState<'vendor' | 'product'>('vendor');
  const [vendor, setVendor] = useState('');
  const weeks = useMemo(() => weeklyPurchases(state, end, by, vendor || undefined), [state, end, by, vendor]);
  const [sel, setSel] = useState<string | null>(null);
  const cur = weeks.find((w) => w.weekStart === sel) ?? weeks[weeks.length - 1];
  const max = Math.max(0, ...weeks.map((w) => w.total));
  const sum = weeks.reduce((n, w) => n + w.total, 0);
  const range = (w: typeof cur) => `${fmtDay(w.weekStart)} ถึง ${fmtDay(w.weekEnd)}`;
  return (
    <ChartCard
      id="chart-weekly"
      title="ยอดตามบิลซื้อ"
      subtitle={`ยอดรวม 4 สัปดาห์ · ถึง ${fmtDay(end)}`}
      controls={
        <>
          <NativeSelect aria-label="มุมมองยอดบิลซื้อ" className={SELECT} value={by} onChange={(e) => setBy(e.target.value as 'vendor' | 'product')}>
            <option value="vendor">ตามร้าน</option>
            <option value="product">ตามสินค้า</option>
          </NativeSelect>
          <NativeSelect aria-label="เลือกร้าน" className={SELECT} value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="">ทุกร้าน</option>
            {state.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </NativeSelect>
        </>
      }
      kpi={<Kpi tone="info" label="รวม 4 สัปดาห์" value={formatBaht(sum)} unit="บาท" note="สัปดาห์เริ่มวันจันทร์" />}
    >
      <div className="flex justify-end">
        <Tip>{range(cur)}<div className="font-semibold">{formatBaht(cur.total)} บาท</div></Tip>
      </div>
      <div className="mt-2 flex h-36 items-end gap-3 border-b border-border">
        {weeks.map((w) => {
          const on = w.weekStart === cur.weekStart;
          const h = max > 0 ? (w.total / max) * 100 : 0;
          return (
            <button
              key={w.weekStart}
              type="button"
              aria-pressed={on}
              aria-label={`${range(w)} ${formatBaht(w.total)} บาท`}
              onClick={() => setSel(w.weekStart)}
              className="flex h-full flex-1 items-end justify-center rounded-t-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span
                data-testid="bar"
                className={cn('w-full max-w-14 rounded-t-lg transition-colors', on ? 'bg-steel' : 'bg-steel/60 hover:bg-steel/80')}
                style={{ height: `max(${h}%, 4px)` }}
              />
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex gap-3 text-xs text-muted-foreground">
        {weeks.map((w) => (
          <span key={w.weekStart} className={cn('flex-1 text-center', w.weekStart === cur.weekStart && 'font-semibold text-foreground')}>
            {fmtDay(w.weekStart)}
          </span>
        ))}
      </div>
      {cur.parts.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {cur.parts.slice(0, 3).map((p) => (
            <li key={p.key} className="flex justify-between gap-2">
              <span className="truncate text-muted-foreground">{p.label}</span>
              <span className="shrink-0 tabular-nums">{formatBaht(p.total)} บาท</span>
            </li>
          ))}
        </ul>
      )}
    </ChartCard>
  );
}

export function StockoutChart({ state, end }: { state: ShopState; end: string }) {
  const [days, setDays] = useState<7 | 30>(7);
  const w = useMemo(() => stockoutWindow(state, end, days, 5), [state, end, days]);
  const [open, setOpen] = useState<string | null>(null);
  const product = (id: string) => state.products.find((p) => p.id === id);
  const name = (id: string) => product(id)?.name ?? id;
  const sel = w.rows.find((r) => r.productId === open);
  const top = w.rows[0];
  const max = Math.max(0, ...w.rows.map((r) => r.total));
  return (
    <ChartCard
      id="chart-stockout"
      title="สินค้าหมดบ่อยตอนปิดร้าน"
      subtitle={`5 อันดับ · ${fmtDay(w.from)} ถึง ${fmtDay(w.to)}`}
      controls={
        <NativeSelect aria-label="ช่วงเวลาสินค้าหมดบ่อย" className={SELECT} value={days} onChange={(e) => { setDays(Number(e.target.value) as 7 | 30); setOpen(null); }}>
          <option value={7}>ย้อนหลัง 7 วัน</option>
          <option value={30}>ย้อนหลัง 30 วัน</option>
        </NativeSelect>
      }
      kpi={top && (sel
        ? <Kpi tone="attention" label="รายการที่เลือก" value={sel.out} unit="วัน" note={name(sel.productId)} />
        : <Kpi tone="attention" label="หมดบ่อยที่สุด" value={top.out} unit="วัน"
            note={w.rows.length > 1 ? `${name(top.productId)} และอีก ${w.rows.length - 1} รายการ` : name(top.productId)} />)}
    >
      {w.rows.length === 0 ? <Empty text="ไม่มีสินค้าหมดในช่วงนี้" /> : (
        <ul className="space-y-1">
          {w.rows.map((r) => {
            const on = open === r.productId;
            const unit = product(r.productId)?.posUnit;
            return (
              <li key={r.productId}>
                <button
                  type="button"
                  aria-expanded={on}
                  onClick={() => setOpen(on ? null : r.productId)}
                  className={cn('w-full space-y-1.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-attention-wash/60', on && 'bg-attention-wash')}
                >
                  <span className="flex justify-between gap-2">
                    <span className="truncate font-medium">{name(r.productId)}</span>
                    <span className="shrink-0 tabular-nums">{r.out}/{r.total} วัน</span>
                  </span>
                  <Meter value={r.out} max={max} />
                </button>
                {on && (
                  <div className="mx-2.5 mb-2 mt-1 rounded-xl border border-attention-border bg-card p-3 text-sm">
                    <div className="mb-1 font-semibold">{name(r.productId)} · ยอดคงเหลือรายวัน</div>
                    <ul className="space-y-0.5 text-muted-foreground">
                      {r.daily.map((d) => (
                        <li key={d.date} className={cn(d.left <= 0 && 'font-medium text-attention-text')}>
                          {fmtDate(d.date)} — {d.left <= 0 ? 'หมด · ' : ''}{fmtQty(Math.max(0, d.left), unit)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted-foreground">นับเฉพาะวันที่มียอดปิดร้าน กดสินค้าเพื่อดูรายวัน</p>
    </ChartCard>
  );
}

export function PlanChart({ state }: { state: ShopState }) {
  const candidates = useMemo(
    () => state.products.filter((p) => p.tracked && planVsBought(state, p.id).length > 0),
    [state],
  );
  const [pid, setPid] = useState('');
  const productId = candidates.some((p) => p.id === pid) ? pid : (candidates[0]?.id ?? '');
  const rows = useMemo(() => (productId ? planVsBought(state, productId) : []), [state, productId]);
  const [selDate, setSelDate] = useState<string | null>(null);
  const cur = rows.find((r) => r.date === selDate) ?? rows[rows.length - 1];
  const last = rows[rows.length - 1];
  const unit = state.products.find((p) => p.id === productId)?.posUnit;
  const maxAbs = Math.max(0, ...rows.map((r) => Math.abs(r.diff)));
  const diffText = (r: (typeof rows)[number]) =>
    r.status === 'over' ? `เกิน ${fmtQty(r.diff, unit)}` : r.status === 'under' ? `ต่ำกว่า ${fmtQty(-r.diff, unit)}` : 'ตรงแผน';
  return (
    <ChartCard
      id="chart-plan"
      title="แผนซื้อเทียบจำนวนซื้อจริง"
      subtitle="ผลต่างรายรอบ · ซื้อจริงลบจำนวนตามแผน"
      controls={candidates.length > 0 && (
        <NativeSelect aria-label="เลือกสินค้าสำหรับกราฟแผนซื้อ" className={SELECT} value={productId} onChange={(e) => { setPid(e.target.value); setSelDate(null); }}>
          {candidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </NativeSelect>
      )}
      kpi={last && <Kpi tone="plain" label={`ซื้อล่าสุด · ${fmtDay(last.date)}`} value={fmtQty(last.bought)} unit={unit} note={diffText(last)} />}
    >
      {rows.length === 0 ? <Empty text="ยังไม่มีรอบที่ส่งออกแล้ว" /> : (
        <>
          <div className="flex justify-end">
            <Tip>
              {fmtDay(cur.date)} · {diffText(cur)}
              <div className="font-semibold">จริง {fmtQty(cur.bought)} / แผน {fmtQty(cur.plan, unit)}</div>
            </Tip>
          </div>
          <div className="relative mt-2 flex h-40 gap-1.5">
            <div aria-hidden className="absolute inset-x-0 top-1/2 border-t border-border" />
            {rows.map((r) => {
              const on = r.date === cur.date;
              const h = maxAbs > 0 ? (Math.abs(r.diff) / maxAbs) * 50 : 0;
              return (
                <button
                  key={r.date}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${fmtDay(r.date)} · ${diffText(r)} จริง ${fmtQty(r.bought)} / แผน ${fmtQty(r.plan, unit)}`}
                  onClick={() => setSelDate(r.date)}
                  className={cn('relative flex-1 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', on && 'bg-muted')}
                >
                  {r.status === 'on' ? (
                    <span data-testid="bar" className="absolute left-1/2 top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-border ring-2 ring-card" />
                  ) : (
                    <span
                      data-testid="bar"
                      className={cn('absolute inset-x-1 mx-auto max-w-8', r.status === 'over' ? 'bottom-1/2 rounded-t-md bg-primary' : 'top-1/2 rounded-b-md bg-steel/50')}
                      style={{ height: `max(${h}%, 3px)` }}
                    />
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-1 flex gap-1.5 text-[11px] text-muted-foreground">
            {rows.map((r) => (
              <span key={r.date} className={cn('flex-1 truncate text-center', r.date === cur.date && 'font-semibold text-foreground')}>{fmtDay(r.date)}</span>
            ))}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span><span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-primary" />ซื้อเกินแผน</span>
            <span><span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-steel/50" />ซื้อต่ำกว่าแผน</span>
            <span><span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-border" />ตรงแผน</span>
          </p>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-medium text-primary-text">ดูตัวเลขตามรอบ</summary>
            <table className="mt-2 w-full text-left">
              <thead className="text-xs text-muted-foreground">
                <tr><th className="py-1 font-medium">วันที่</th><th className="py-1 text-right font-medium">ตามแผน{unit ? ` (${unit})` : ''}</th><th className="py-1 text-right font-medium">ซื้อจริง{unit ? ` (${unit})` : ''}</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.date} className="border-t">
                    <td className="py-1">{fmtDay(r.date)}</td>
                    <td className="py-1 text-right tabular-nums">{fmtQty(r.plan)}</td>
                    <td className="py-1 text-right tabular-nums">{fmtQty(r.bought)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </ChartCard>
  );
}

const STATUS_COLOR: Record<RequestStatus, { stroke: string; dot: string }> = {
  review: { stroke: 'var(--primary)', dot: 'bg-primary' },
  due: { stroke: 'var(--ci-steel)', dot: 'bg-steel' },
  paid: { stroke: 'var(--ci-lime)', dot: 'bg-lime' },
  returned: { stroke: 'var(--ci-sauce)', dot: 'bg-sauce' },
};

export function StatusChart({ state, base }: { state: ShopState; base: string }) {
  const by = requestsByStatus(state);
  const keys = Object.keys(by) as RequestStatus[];
  const total = keys.reduce((n, k) => n + by[k], 0);
  const segs = donutSegments(keys.map((k) => ({ key: k, value: by[k] })), 100);
  const [hover, setHover] = useState<RequestStatus | null>(null);
  const GAP = segs.length > 1 ? 1.2 : 0;
  return (
    <ChartCard id="chart-status" title="จำนวนคำขอจ่ายแยกตามสถานะ" subtitle="สัดส่วนจากสถานะล่าสุดของแต่ละคำขอ">
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:justify-center sm:gap-8">
        <div className="relative size-44 shrink-0">
          <svg viewBox="0 0 42 42" className="size-full -rotate-90" aria-hidden>
            <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--muted)" strokeWidth="6" />
            {segs.map((s) => (
              <circle
                key={s.key}
                data-testid="bar"
                cx="21" cy="21" r="15.9155" fill="none"
                stroke={STATUS_COLOR[s.key].stroke}
                strokeWidth={hover === s.key ? 7 : 6}
                strokeDasharray={`${Math.max(0.5, s.length - GAP)} ${100 - Math.max(0.5, s.length - GAP)}`}
                strokeDashoffset={-s.offset}
                className="transition-[stroke-width]"
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-3xl font-bold tabular-nums">{hover ? by[hover] : total}</span>
            <span className="text-xs text-muted-foreground">{hover ? REQUEST_STATUS_LABEL[hover] : 'คำขอทั้งหมด'}</span>
          </div>
        </div>
        <ul className="w-full max-w-60 space-y-1">
          {keys.map((k) => (
            <li key={k}>
              <Link
                to={`${base}/money?status=${k}`}
                onMouseEnter={() => setHover(k)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(k)}
                onBlur={() => setHover(null)}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <span aria-hidden className={cn('size-2.5 rounded-full', STATUS_COLOR[k].dot)} />
                <span className="flex-1">{REQUEST_STATUS_LABEL[k]}</span>
                <span className="font-semibold tabular-nums">{by[k]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </ChartCard>
  );
}

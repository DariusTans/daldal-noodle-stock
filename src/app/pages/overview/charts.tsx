/** Overview charts, prototype style: KPI tile + interactive chart. Bars carry data-testid="bar". */
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  FUND_KINDS, FUND_KIND_LABEL, REQUEST_STATUS_LABEL, cashFlow, planVsBought, requestsByStatus, stockoutWindow,
  weeklyPurchases, type CashFlowDay, type FundId, type FundKind, type RequestStatus, type ShopState,
} from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Card } from '@/app/components/ui/card';
import { cn } from '../../lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/app/components/ui/select';
import { fmtDate, fmtDay, fmtQty } from '../../lib/format';
import { paginate } from '../../lib/paginate';
import { KIND_COLOR } from '../money/fundKind';
import './charts.css';

/** Whole baht for chart readouts (amounts are stored in satang). */
/** Rows per page in the cash-flow entry list. */
const ENTRIES_PER_PAGE = 10;

const baht = (minor: number) => Math.round(minor / 100).toLocaleString('en-US');

function ChartSelect({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: [string, string][];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-10 min-w-0 max-w-[min(100%,12rem)] gap-3 rounded-xl bg-field/80 px-4 [&>span]:truncate">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {options.map(([v, t]) => <SelectItem key={v} value={v}>{t}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function ChartCard({ id, title, subtitle, controls, className, children }: {
  id: string; title: string; subtitle?: ReactNode; controls?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <Card data-testid={id} role="group" aria-label={title} className={cn('ov-chart min-w-0 gap-4 p-4 lg:p-6', className)}>
      <header className="flex w-full flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="grid min-w-0 gap-1">
          <h3 className="text-base font-[650]">{title}</h3>
          {subtitle && <p className="text-[13px] text-muted-foreground">{subtitle}</p>}
        </div>
        {controls && <div className="flex min-w-0 max-w-full flex-wrap gap-2">{controls}</div>}
      </header>
      {children}
    </Card>
  );
}

function Kpi({ tone, label, value, unit, detail }: {
  tone?: 'info' | 'attention'; label: ReactNode; value: ReactNode; unit?: string; detail?: ReactNode;
}) {
  return (
    <div className="ov-kpi" data-tone={tone}>
      <p>{label}</p>
      <div className="ov-kpi-value">
        <strong>{value}</strong>
        {unit && <span>{unit}</span>}
      </div>
      <p>{detail}</p>
    </div>
  );
}

const Empty = ({ text = 'ยังไม่มีข้อมูล' }: { text?: string }) => (
  <p className="flex h-32 w-full items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">{text}</p>
);

type Point = { id: string; label: string; title: string; readout: string; value: number };

/** Column chart with a tooltip that follows the active column. `comparison` puts zero in the middle. */
function Columns({ points, comparison = false, selected, onSelect }: {
  points: Point[]; comparison?: boolean; selected: string; onSelect: (id: string) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const active = points.find((p) => p.id === hovered) ?? points.find((p) => p.id === selected) ?? points[points.length - 1];
  const max = Math.max(1, ...points.map((p) => Math.abs(p.value)));
  const pos = `${((points.indexOf(active) + 0.5) / points.length) * 100}%`;
  return (
    <div className="ov-interactive">
      <div className="ov-tip-slot" style={{ '--tip-pos': pos } as CSSProperties}>
        <div className="ov-tip">
          <span>{active.title}</span>
          <strong>{active.readout}</strong>
        </div>
      </div>
      <div className="ov-cols" data-comparison={comparison || undefined} style={{ '--points': points.length } as CSSProperties}>
        {points.map((p) => (
          <button
            key={p.id}
            type="button"
            className="ov-point"
            data-active={active.id === p.id || undefined}
            aria-pressed={active.id === p.id}
            aria-label={`${p.title} ${p.readout}`}
            onClick={() => onSelect(p.id)}
            onFocus={() => onSelect(p.id)}
            onPointerEnter={(e) => { if (e.pointerType !== 'touch') setHovered(p.id); }}
            onPointerLeave={() => setHovered(null)}
          >
            <span className="ov-plot" aria-hidden>
              <span
                data-testid="bar"
                className="ov-bar"
                data-sign={Math.sign(p.value)}
                style={{ '--bar-h': `${(Math.abs(p.value) / max) * (comparison ? 37 : 80)}%` } as CSSProperties}
              />
            </span>
            <span className="ov-label">{p.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function WeeklyChart({ state, end }: { state: ShopState; end: string }) {
  const [by, setBy] = useState<'vendor' | 'product'>('vendor');
  const [vendor, setVendor] = useState('');
  const weeks = useMemo(() => weeklyPurchases(state, end, by, vendor || undefined), [state, end, by, vendor]);
  const [sel, setSel] = useState('');
  const sum = weeks.reduce((n, w) => n + w.total, 0);
  const points: Point[] = weeks.map((w) => ({
    id: w.weekStart,
    label: fmtDay(w.weekStart),
    title: `${fmtDay(w.weekStart)} ถึง ${fmtDay(w.weekEnd)}`,
    readout: `${baht(w.total)} บาท`,
    value: w.total,
  }));
  return (
    <ChartCard
      id="chart-weekly"
      className="ov-bills"
      title="ยอดตามบิลซื้อ"
      subtitle={`ยอดรวม 4 สัปดาห์ · ถึง ${fmtDay(end)}`}
      controls={
        <>
          <ChartSelect label="มุมมองยอดบิลซื้อ" value={by} onChange={(v) => { setBy(v as 'vendor' | 'product'); setVendor(''); }}
            options={[['vendor', 'ตามร้าน'], ['product', 'ตามสินค้า']]} />
          <ChartSelect label="เลือกร้าน" value={vendor || 'all'} onChange={(v) => setVendor(v === 'all' ? '' : v)}
            options={[['all', 'ทุกร้าน'], ...state.vendors.map((v): [string, string] => [v.id, v.name])]} />
        </>
      }
    >
      {points.length === 0 || sum === 0 ? <Empty text="ไม่มีบิลซื้อในช่วงที่เลือก" /> : (
        <div className="ov-layout">
          <Kpi tone="info" label="รวม 4 สัปดาห์" value={baht(sum)} unit="บาท" detail="สัปดาห์เริ่มวันจันทร์" />
          <Columns points={points} selected={sel} onSelect={setSel} />
        </div>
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
  const tied = top ? w.rows.filter((r) => r.out === top.out).length : 0;
  const selUnit = sel ? product(sel.productId)?.posUnit : undefined;
  return (
    <ChartCard
      id="chart-stockout"
      title="สินค้าหมดบ่อยตอนปิดร้าน"
      subtitle={`5 อันดับ · ${fmtDay(w.from)} ถึง ${fmtDay(w.to)}`}
      controls={
        <ChartSelect label="ช่วงเวลาสินค้าหมดบ่อย" value={String(days)} onChange={(v) => { setDays(Number(v) as 7 | 30); setOpen(null); }}
          options={[['7', 'ย้อนหลัง 7 วัน'], ['30', 'ย้อนหลัง 30 วัน']]} />
      }
    >
      {!top ? <Empty text="ไม่มีสินค้าหมดในช่วงนี้" /> : (
        <>
          <div className="ov-layout">
            <Kpi
              tone="attention"
              label={sel ? 'รายการที่เลือก' : 'หมดบ่อยที่สุด'}
              value={(sel ?? top).out}
              unit="วัน"
              detail={sel ? name(sel.productId) : name(top.productId) + (tied > 1 ? ` และอีก ${tied - 1} รายการ` : '')}
            />
            <ul className="ov-ranks">
              {w.rows.map((r) => (
                <li key={r.productId}>
                  <button
                    type="button"
                    className="ov-rank"
                    aria-expanded={open === r.productId}
                    onClick={() => setOpen(open === r.productId ? null : r.productId)}
                  >
                    <span>{name(r.productId)}</span>
                    <strong>{r.out}/{r.total} วัน</strong>
                    <span aria-hidden className="ov-track">
                      <span data-testid="bar" style={{ width: `${(r.out / Math.max(1, r.total)) * 100}%` }} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <p className="ov-note">นับเฉพาะวันที่มียอดปิดร้าน กดสินค้าเพื่อดูรายวัน</p>
          {sel && (
            <section className="ov-details" aria-label={`ยอดคงเหลือรายวัน ${name(sel.productId)}`}>
              <h4>{name(sel.productId)} · ยอดคงเหลือรายวัน</h4>
              <ul className="ov-days">
                {[...sel.daily].reverse().map((d) => (
                  <li key={d.date}>
                    <time dateTime={d.date}>{fmtDate(d.date)}</time>
                    <strong className={cn(d.left <= 0 && 'text-attention-text')}>
                      {d.left <= 0 ? 'หมด · ' : ''}{fmtQty(Math.max(0, d.left), selUnit)}
                    </strong>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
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
  const rows = useMemo(() => (productId ? planVsBought(state, productId).slice(-8) : []), [state, productId]);
  const [selDate, setSelDate] = useState('');
  const last = rows[rows.length - 1];
  const unit = state.products.find((p) => p.id === productId)?.posUnit;
  const diffText = (r: (typeof rows)[number]) =>
    r.status === 'over' ? `เกิน ${fmtQty(r.diff, unit)}` : r.status === 'under' ? `ต่ำกว่า ${fmtQty(-r.diff, unit)}` : 'ตรงแผน';
  const points: Point[] = rows.map((r) => ({
    id: r.date,
    label: fmtDay(r.date),
    title: `${fmtDay(r.date)} · ${diffText(r)}`,
    readout: `จริง ${fmtQty(r.bought)} / แผน ${fmtQty(r.plan, unit)}`,
    value: r.status === 'on' ? 0 : r.diff,
  }));
  return (
    <ChartCard
      id="chart-plan"
      title="แผนซื้อเทียบจำนวนซื้อจริง"
      subtitle="ผลต่างรายรอบ · ซื้อจริงลบจำนวนตามแผน"
      controls={candidates.length > 0 && (
        <ChartSelect label="เลือกสินค้าสำหรับกราฟแผนซื้อ" value={productId} onChange={(v) => { setPid(v); setSelDate(''); }}
          options={candidates.map((p): [string, string] => [p.id, p.name])} />
      )}
    >
      {!last ? <Empty text="ยังไม่มีรอบที่ส่งออกแล้ว" /> : (
        <>
          <div className="ov-layout">
            <Kpi label={`ซื้อล่าสุด · ${fmtDay(last.date)}`} value={fmtQty(last.bought)} unit={unit} detail={diffText(last)} />
            <Columns key={productId} points={points} comparison selected={selDate} onSelect={setSelDate} />
          </div>
          <details className="ov-details">
            <summary>ดูตัวเลขตามรอบ</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">วันที่</th>
                  <th scope="col">ตามแผน{unit ? ` (${unit})` : ''}</th>
                  <th scope="col">ซื้อจริง{unit ? ` (${unit})` : ''}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.date}>
                    <td>{fmtDay(r.date)}</td>
                    <td>{fmtQty(r.plan)}</td>
                    <td>{fmtQty(r.bought)}</td>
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

const STATUS_COLOR: Record<RequestStatus, string> = {
  review: 'var(--primary)',
  due: 'var(--ci-steel)',
  paid: 'var(--ci-lime)',
  returned: 'var(--ci-sauce)',
};

export function StatusChart({ state, base }: { state: ShopState; base: string }) {
  const by = requestsByStatus(state);
  const keys = Object.keys(by) as RequestStatus[];
  const total = keys.reduce((n, k) => n + by[k], 0);
  const [hover, setHover] = useState<RequestStatus | null>(null);
  let angle = 0;
  const stops = keys.filter((k) => by[k] > 0).flatMap((k) => {
    const next = angle + (by[k] / total) * 360;
    const gap = Math.min(2.25, (next - angle) * 0.16);
    const color = hover && hover !== k ? `color-mix(in srgb, ${STATUS_COLOR[k]} 60%, var(--card))` : STATUS_COLOR[k];
    const seg = [`${color} ${angle}deg ${next - gap}deg`, `transparent ${next - gap}deg ${next}deg`];
    angle = next;
    return seg;
  });
  return (
    <ChartCard id="chart-status" title="จำนวนคำขอจ่ายแยกตามสถานะ" subtitle="สัดส่วนจากสถานะล่าสุดของแต่ละคำขอ">
      {total === 0 ? <Empty text="ยังไม่มีคำขอจ่าย" /> : (
        <div className="ov-donut-body">
          <div className="ov-donut">
            <div data-testid="bar" aria-hidden className="ov-donut-ring" style={{ '--donut-fill': `conic-gradient(${stops.join(',')})` } as CSSProperties} />
            <div className="ov-donut-value" aria-live="polite">
              <strong>{hover ? by[hover] : total}</strong>
              <span>{hover ? REQUEST_STATUS_LABEL[hover] : 'คำขอทั้งหมด'}</span>
            </div>
          </div>
          <ul className="ov-donut-key">
            {keys.map((k) => (
              <li key={k}>
                <Link
                  to={`${base}/money?status=${k}`}
                  aria-label={`${REQUEST_STATUS_LABEL[k]} ${by[k]} รายการ`}
                  onPointerEnter={(e) => { if (e.pointerType !== 'touch') setHover(k); }}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover(k)}
                  onBlur={() => setHover(null)}
                >
                  <i aria-hidden style={{ backgroundColor: STATUS_COLOR[k] }} />
                  <span>{REQUEST_STATUS_LABEL[k]}</span>
                  <strong>{by[k]}</strong>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ChartCard>
  );
}

/** Bar height in percent of the tallest day; refunds that push a day below zero draw nothing. */
export const barHeight = (value: number, max: number): number => (value <= 0 || max <= 0 ? 0 : Math.min(100, (value / max) * 100));

const IN_KINDS: FundKind[] = ['topup', 'storefront'];
const OUT_KINDS: FundKind[] = ['bill', 'other'];
const signed = (minor: number) => (minor > 0 ? '+' : minor < 0 ? '−' : '') + baht(Math.abs(minor));

function Stack({ kinds, day, max, dir, showValue }: {
  kinds: FundKind[]; day: CashFlowDay; max: number; dir: 'up' | 'down'; showValue: boolean;
}) {
  const parts = kinds.map((k) => ({ k, v: Math.max(0, day.byKind[k]) })).filter((p) => p.v > 0);
  const total = parts.reduce((n, p) => n + p.v, 0);
  const isIn = kinds === IN_KINDS;
  if (total === 0) return null;
  return (
    <span className="cf-stack" data-dir={dir} data-side={isIn ? 'in' : 'out'} style={{ '--h': `${barHeight(total, max)}%` } as CSSProperties}>
      {showValue && <span className="cf-val">{isIn ? '+' : '−'}{baht(total)}</span>}
      {parts.map((p) => (
        <span key={p.k} data-testid="bar" className="cf-seg" style={{ flexGrow: p.v, background: KIND_COLOR[p.k] }} />
      ))}
    </span>
  );
}

export function CashFlowChart({ state, end: initialEnd }: { state: ShopState; end: string }) {
  const [fund, setFund] = useState<'all' | FundId>('all');
  const [days, setDays] = useState(7);
  const [end, setEnd] = useState(initialEnd);
  const [view, setView] = useState<'split' | 'pair'>('split');
  const [day, setDay] = useState<string | null>(null);
  const [kind, setKind] = useState<'all' | FundKind>('all');
  const flow = useMemo(() => cashFlow(state, { end, days, fundId: fund === 'all' ? undefined : fund }), [state, end, days, fund]);
  const { totals } = flow;
  const max = Math.max(1, ...flow.days.map((d) => Math.max(d.inTotal, d.outTotal)));
  const fundName = (id: string) => state.funds.find((f) => f.id === id)?.name ?? id;
  const rows = flow.entries.filter((e) => (!day || e.date === day) && (kind === 'all' || e.kind === kind));
  // The page belongs to one set of filters: changing any filter starts again at page 1.
  const listKey = `${fund}|${days}|${end}|${day}|${kind}`;
  const [pageState, setPageState] = useState({ key: listKey, page: 1 });
  const paged = paginate(rows, pageState.key === listKey ? pageState.page : 1, ENTRIES_PER_PAGE);
  const goTo = (page: number) => setPageState({ key: listKey, page });
  // Any filter change shows the whole range again.
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setDay(null); };
  const netText = totals.net > 0 ? 'เงินเข้ามากกว่าเงินออก' : totals.net < 0 ? 'เงินออกมากกว่าเงินเข้า' : 'เงินเข้าเท่ากับเงินออก';
  return (
    <ChartCard
      id="cashflow"
      title="เงินเข้าและเงินออก"
      subtitle={`${fmtDay(flow.from)} – ${fmtDate(flow.to)} · บาท${state.demo ? ' · ข้อมูลจำลอง' : ''}`}
      controls={
        <>
          <ChartSelect label="กองเงิน" value={fund} onChange={reset((v: string) => setFund(v as 'all' | FundId))}
            options={[['all', 'ทุกกองเงิน'], ...state.funds.map((f): [string, string] => [f.id, f.name])]} />
          <ChartSelect label="ช่วงเวลา" value={String(days)} onChange={reset((v: string) => setDays(Number(v)))}
            options={[['7', '7 วัน'], ['14', '14 วัน'], ['30', '30 วัน']]} />
          <input type="date" aria-label="วันสิ้นสุด" value={end} className="h-10 rounded-xl border bg-field/80 px-3 text-sm"
            onChange={(e) => { if (e.target.value) reset(setEnd)(e.target.value); }} />
        </>
      }
    >
      <div className="cf-kpis">
        <div className="cf-kpi" data-tone="in">
          <p>เงินเข้ารวม</p><strong>{baht(totals.inTotal)}</strong><p>เติมเงิน {baht(totals.byKind.topup)} บาท</p>
        </div>
        <div className="cf-kpi" data-tone="out">
          <p>เงินออกรวม</p><strong>{baht(totals.outTotal)}</strong><p>จ่ายตามบิล {baht(totals.byKind.bill)} บาท</p>
        </div>
        <div className="cf-kpi" data-tone="net">
          <p>เงินสุทธิ</p><strong>{signed(totals.net).replace(/^\+/, '')}</strong><p>{netText}</p>
        </div>
      </div>

      <div className="flex w-full flex-wrap items-center justify-between gap-3">
        <ul className="cf-legend">
          {FUND_KINDS.map((k) => (
            <li key={k}><i style={{ background: KIND_COLOR[k] }} />{FUND_KIND_LABEL[k]}</li>
          ))}
        </ul>
        <div className="cf-toggle" role="group" aria-label="มุมมองกราฟ">
          <button type="button" aria-pressed={view === 'split'} onClick={() => setView('split')}>แยกเข้า–ออก</button>
          <button type="button" aria-pressed={view === 'pair'} onClick={() => setView('pair')}>เทียบคู่</button>
        </div>
      </div>

      <div className="cf-scroll">
        <div className="cf-cols" data-view={view} data-dense={days > 14 || undefined} style={{ '--points': flow.days.length } as CSSProperties}>
          {flow.days.map((d) => (
            <button
              key={d.date}
              type="button"
              className="cf-day"
              aria-pressed={day === d.date}
              aria-label={`${fmtDate(d.date)} เงินเข้า ${baht(d.inTotal)} บาท เงินออก ${baht(d.outTotal)} บาท`}
              onClick={() => setDay(day === d.date ? null : d.date)}
            >
              <span className="cf-plot" aria-hidden>
                <Stack kinds={IN_KINDS} day={d} max={max} dir="up" showValue={days <= 14} />
                <Stack kinds={OUT_KINDS} day={d} max={max} dir={view === 'split' ? 'down' : 'up'} showValue={days <= 14} />
              </span>
              <span className="cf-label">{fmtDay(d.date)}</span>
            </button>
          ))}
        </div>
      </div>
      {flow.entries.length === 0 && <Empty text="ยังไม่มีเงินเข้าออกในช่วงนี้" />}

      <div className="flex w-full flex-wrap items-center justify-between gap-2 pt-2">
        <h4 className="text-base font-[650]">
          {day ? fmtDay(day) : 'รายการในช่วงนี้'} · {rows.length} รายการ
        </h4>
        <div className="flex flex-wrap gap-2">
          <ChartSelect label="ประเภทรายการ" value={kind} onChange={(v) => setKind(v as 'all' | FundKind)}
            options={[['all', 'ทุกประเภท'], ...FUND_KINDS.map((k): [string, string] => [k, FUND_KIND_LABEL[k]])]} />
          {day && <button type="button" className="h-10 rounded-xl border bg-field/80 px-4 text-sm" onClick={() => setDay(null)}>แสดงทั้งช่วง</button>}
        </div>
      </div>
      <ul className="cf-list">
        {paged.items.map((e, i) => (
          <li key={`${e.at}-${paged.from + i}`}>
            <i style={{ background: KIND_COLOR[e.kind] }} aria-hidden />
            <span className="cf-date">{fmtDay(e.date)}</span>
            <span className="min-w-0">
              <span className="block truncate">{e.title}</span>
              <span className="block text-sm text-muted-foreground">{FUND_KIND_LABEL[e.kind]} · {fundName(e.fundId)}</span>
            </span>
            <strong data-sign={Math.sign(e.amount)}>{signed(e.amount)} บาท</strong>
          </li>
        ))}
      </ul>
      {paged.pages > 1 && (
        <nav aria-label="หน้ารายการ" className="flex w-full flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground tabular-nums">แสดง {paged.from}–{paged.to} จาก {paged.total} รายการ</p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" aria-label="หน้าก่อน" disabled={paged.page <= 1} onClick={() => goTo(paged.page - 1)}>
              <ChevronLeft />
            </Button>
            <span className="min-w-16 text-center text-sm tabular-nums" aria-live="polite">หน้า {paged.page} / {paged.pages}</span>
            <Button variant="outline" size="icon" aria-label="หน้าถัดไป" disabled={paged.page >= paged.pages} onClick={() => goTo(paged.page + 1)}>
              <ChevronRight />
            </Button>
          </div>
        </nav>
      )}
    </ChartCard>
  );
}

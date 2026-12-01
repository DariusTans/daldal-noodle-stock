/** Hand-built charts (CSS bars). Every chart is a labelled group whose rows carry visible numbers. */
import { useMemo, useState, type ReactNode } from 'react';
import {
  REQUEST_STATUS_LABEL, formatBaht, frequentStockouts, planVsBought, requestsByStatus,
  weeklyPurchases, type ShopState,
} from '@/domain';
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card';
import { NativeSelect } from '../stock/common';
import { fmtDate, fmtQty } from '../../lib/format';

export function Bar({ value, max, tone = 'primary' }: { value: number; max: number; tone?: 'primary' | 'muted' }) {
  const w = max > 0 ? Math.max(value > 0 ? 2 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
      <div
        data-testid="bar"
        className={tone === 'primary' ? 'h-full bg-primary' : 'h-full bg-muted-foreground/60'}
        style={{ width: `${w}%` }}
      />
    </div>
  );
}

function ChartCard({ id, title, children, extra }: { id: string; title: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <Card data-testid={id} role="group" aria-label={title}>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>
          <h3>{title}</h3>
        </CardTitle>
        {extra}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

const Empty = () => <p className="text-sm text-muted-foreground">ยังไม่มีข้อมูล</p>;

export function WeeklyChart({ state, end }: { state: ShopState; end: string }) {
  const [by, setBy] = useState<'vendor' | 'product'>('vendor');
  const weeks = useMemo(() => weeklyPurchases(state, end, by), [state, end, by]);
  const max = Math.max(0, ...weeks.map((w) => w.total));
  return (
    <ChartCard
      id="chart-weekly"
      title="ยอดตามบิลซื้อ"
      extra={
        <NativeSelect aria-label="ดูยอดตาม" className="w-auto" value={by} onChange={(e) => setBy(e.target.value as 'vendor' | 'product')}>
          <option value="vendor">ตามร้าน</option>
          <option value="product">ตามสินค้า</option>
        </NativeSelect>
      }
    >
      {weeks.map((w) => (
        <div key={w.weekStart} className="space-y-1">
          <div className="flex justify-between gap-2 text-sm">
            <span>สัปดาห์ {fmtDate(w.weekStart)}</span>
            <span className="font-medium">{formatBaht(w.total)} บาท</span>
          </div>
          <Bar value={w.total} max={max} />
          {w.parts.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {w.parts.slice(0, 3).map((p) => `${p.label} ${formatBaht(p.total)}`).join(' · ')}
            </p>
          )}
        </div>
      ))}
    </ChartCard>
  );
}

export function StockoutChart({ state }: { state: ShopState }) {
  const rows = useMemo(() => frequentStockouts(state, 5), [state]);
  const [open, setOpen] = useState<string | null>(null);
  const max = Math.max(0, ...rows.map((r) => r.days));
  const name = (id: string) => state.products.find((p) => p.id === id)?.name ?? id;
  return (
    <ChartCard id="chart-stockout" title="สินค้าหมดบ่อยตอนปิดร้าน">
      {rows.length === 0 && <Empty />}
      {rows.map((r) => (
        <div key={r.productId} className="space-y-1">
          <div className="flex justify-between gap-2 text-sm">
            <button
              type="button"
              className="min-w-0 truncate text-left underline-offset-2 hover:underline"
              aria-expanded={open === r.productId}
              onClick={() => setOpen(open === r.productId ? null : r.productId)}
            >
              {name(r.productId)}
            </button>
            <span className="shrink-0 font-medium">{r.days} วัน</span>
          </div>
          <Bar value={r.days} max={max} />
          {open === r.productId && (
            <p className="text-xs text-muted-foreground">{r.dates.map((d) => fmtDate(d)).join(', ')}</p>
          )}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">นับเฉพาะวันที่มียอดปิดร้าน</p>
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
  const rows = productId ? planVsBought(state, productId) : [];
  const max = Math.max(0, ...rows.flatMap((r) => [r.plan, r.bought]));
  const unit = state.products.find((p) => p.id === productId)?.posUnit;
  return (
    <ChartCard
      id="chart-plan"
      title="แผนซื้อเทียบจำนวนซื้อจริง"
      extra={
        candidates.length > 0 && (
          <NativeSelect aria-label="เลือกสินค้า" className="w-auto max-w-full" value={productId} onChange={(e) => setPid(e.target.value)}>
            {candidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </NativeSelect>
        )
      }
    >
      {rows.length === 0 && <Empty />}
      {rows.map((r) => (
        <div key={r.date} className="space-y-1">
          <p className="text-sm">{fmtDate(r.date)}</p>
          <Bar value={r.plan} max={max} />
          <Bar value={r.bought} max={max} tone="muted" />
          <p className="text-xs text-muted-foreground">แผน {fmtQty(r.plan, unit)} · ซื้อจริง {fmtQty(r.bought, unit)}</p>
        </div>
      ))}
      {rows.length > 0 && (
        <p className="flex gap-4 text-xs text-muted-foreground">
          <span><span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-primary" />แผนซื้อ</span>
          <span><span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-muted-foreground/60" />ซื้อจริง</span>
        </p>
      )}
    </ChartCard>
  );
}

export function StatusChart({ state }: { state: ShopState }) {
  const by = requestsByStatus(state);
  const keys = Object.keys(by) as (keyof typeof by)[];
  const max = Math.max(0, ...keys.map((k) => by[k]));
  return (
    <ChartCard id="chart-status" title="จำนวนคำขอจ่ายแยกตามสถานะ">
      {keys.map((k) => (
        <div key={k} className="space-y-1">
          <div className="flex justify-between text-sm">
            <span>{REQUEST_STATUS_LABEL[k]}</span>
            <span className="font-medium">{by[k]}</span>
          </div>
          <Bar value={by[k]} max={max} />
        </div>
      ))}
    </ChartCard>
  );
}

import { useState, type ComponentProps } from 'react';
import { formatBaht, type FundId } from '@/domain';
import { Label } from '@/app/components/ui/label';
import { cn } from '@/app/lib/utils';
import { useBackend, useShop, useToast } from '../../state';

/** Native select styled like the shadcn input (reliable on mobile and in tests). */
export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'native-select h-9 w-full cursor-pointer rounded-md border border-input bg-field pl-4 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

/** '' = not paid yet (pay later through a payment request). */
export type FundChoice = FundId | '';
export const DEFAULT_FUND: FundChoice = 'working';

/**
 * "จ่ายจากกองเงิน" for a bill: every fund with its balance, or "not paid yet". With `amount`
 * (satang still to take out, after any earlier payment) it previews the balance afterwards.
 */
export function FundSelect({ id, value, onChange, amount, className, disabled }: {
  id: string; value: FundChoice; onChange: (v: FundChoice) => void; amount?: number; className?: string; disabled?: boolean;
}) {
  const { state } = useShop();
  const fund = state.funds.find((f) => f.id === value);
  const after = fund && amount !== undefined ? fund.balance - amount : null;
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>จ่ายจากกองเงิน</Label>
      <NativeSelect id={id} className={className} value={value} disabled={disabled}
        onChange={(e) => onChange(e.target.value as FundChoice)}>
        {state.funds.map((f) => (
          <option key={f.id} value={f.id}>{f.name} · คงเหลือ {formatBaht(f.balance)} บาท</option>
        ))}
        <option value="">ยังไม่จ่าย (ทำคำขอจ่ายภายหลัง)</option>
      </NativeSelect>
      {fund && after !== null && amount !== 0 && (
        <p className={cn('text-xs tabular-nums', after < 0 ? 'text-destructive' : 'text-muted-foreground')}>
          หลังบันทึก {fund.name} {formatBaht(fund.balance)} → {formatBaht(after)} บาท
          {after < 0 && ' (ติดลบ)'}
        </p>
      )}
      {!fund && <p className="text-xs text-muted-foreground">บันทึกของเข้าก่อน แล้วสร้างคำขอจ่ายจากบิลนี้ทีหลัง</p>}
    </div>
  );
}

export const ErrorText = ({ text }: { text: string | null }) =>
  text ? (
    <p role="alert" className="text-sm text-destructive">
      {text}
    </p>
  ) : null;

/** File name that opens the stored evidence (signed URL) in a new tab. */
export function EvidenceLink({ evidenceId, name }: { evidenceId: string | null; name: string | null }) {
  const { api } = useBackend();
  const { shopId } = useShop();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!name) return null;
  if (!evidenceId) return <span>{name}</span>;
  const open = async () => {
    setBusy(true);
    const w = window.open('', '_blank'); // opened synchronously so popup blockers allow it
    try {
      const r = await api.evidenceUrl(shopId, evidenceId);
      if (w) w.location.href = r.url;
      else window.location.href = r.url;
    } catch {
      w?.close();
      toast('เปิดไฟล์หลักฐานไม่ได้ กรุณาลองใหม่', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="underline underline-offset-2" onClick={() => void open()} disabled={busy}>
      {name}
    </button>
  );
}

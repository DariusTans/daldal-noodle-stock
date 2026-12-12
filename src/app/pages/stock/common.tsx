import { useState, type ComponentProps } from 'react';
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

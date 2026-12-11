import { useRef } from 'react';
import { CameraIcon, Loader2Icon, PlusIcon, RotateCcwIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import type { ScannedBill } from '@/domain';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { cn } from '@/app/lib/utils';
import { ErrorText } from './common';

/** One photo of a bill: the original (kept as evidence), the shrunk copy sent to OCR, and its result. */
export interface BillPhoto {
  key: string;
  file: File;
  small: File;
  preview: string;
  /** Set once OCR read this photo: it is not sent again. */
  bill?: ScannedBill;
  /** Why this photo could not be read (shown on it). */
  error?: string;
}

export const MAX_PHOTOS = 4;

/** "ภาพบิล": every photo of one long bill, top to bottom, before they are read. State lives in ScanBill. */
export function ScanBillPhotos(props: {
  photos: BillPhoto[];
  reading: boolean;
  /** A photo that could not be added or replaced (the list keeps the photos it had). */
  error: string | null;
  onAdd(f: File | undefined): void;
  onReplace(key: string, f: File | undefined): void;
  onRemove(key: string): void;
  onRead(): void;
  onCancel(): void;
}) {
  const { photos, reading } = props;
  const input = useRef<HTMLInputElement>(null);
  /** Key of the photo the next pick replaces; null = add a new one. */
  const replacing = useRef<string | null>(null);
  const pick = (key: string | null) => {
    replacing.current = key;
    input.current?.click();
  };

  return (
    <Dialog open={photos.length > 0} onOpenChange={(o) => !o && !reading && props.onCancel()}>
      <DialogContent className="max-w-md gap-4" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>ภาพบิล</DialogTitle>
          <DialogDescription>ถ่ายให้ครบทั้งใบ เรียงจากบนลงล่าง</DialogDescription>
        </DialogHeader>
        <input
          ref={input}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          aria-label="เพิ่มภาพบิล"
          onChange={(e) => {
            const f = e.target.files?.[0];
            const key = replacing.current;
            if (key) props.onReplace(key, f);
            else props.onAdd(f);
            replacing.current = null;
            e.target.value = '';
          }}
        />
        <ul className="grid grid-cols-2 gap-3">
          {photos.map((p, i) => (
            <li
              key={p.key}
              className={cn('relative overflow-hidden rounded-lg border', p.error && 'border-attention-border bg-attention-wash/50')}
            >
              <img src={p.preview} alt={`ภาพ ${i + 1}`} className="h-36 w-full bg-muted object-cover" />
              <span className="absolute top-1 left-1 rounded bg-background/90 px-2 py-0.5 text-sm font-medium">ภาพ {i + 1}</span>
              <Button
                variant="secondary"
                size="icon"
                className="absolute top-0 right-0 size-12 rounded-none rounded-bl-lg bg-background/90"
                aria-label={`ลบภาพ ${i + 1}`}
                disabled={reading}
                onClick={() => props.onRemove(p.key)}
              >
                <XIcon className="size-5" />
              </Button>
              {p.error && (
                <div className="space-y-2 p-2">
                  <p className="flex gap-1 text-xs text-attention-text">
                    <TriangleAlertIcon className="size-4 shrink-0" /> {p.error}
                  </p>
                  <Button variant="outline" className="h-12 w-full" aria-label={`ถ่ายภาพ ${i + 1} ใหม่`} disabled={reading}
                    onClick={() => pick(p.key)}>
                    <RotateCcwIcon /> ถ่ายใหม่
                  </Button>
                </div>
              )}
            </li>
          ))}
          {photos.length < MAX_PHOTOS && (
            <li>
              <Button variant="outline" className="h-36 w-full flex-col border-dashed text-base" disabled={reading} onClick={() => pick(null)}>
                <PlusIcon className="size-6" /> ถ่ายต่อ
              </Button>
            </li>
          )}
        </ul>
        <ErrorText text={props.error} />
        {reading && (
          <div className="h-2 overflow-hidden rounded-full bg-primary-tint" role="progressbar" aria-label="กำลังอ่านบิล">
            <div className="h-full w-1/2 animate-[scan_1.2s_ease-in-out_infinite] rounded-full bg-primary" />
          </div>
        )}
        <div className="flex gap-2">
          <Button variant="outline" className="h-12" onClick={props.onCancel} disabled={reading}>ยกเลิก</Button>
          <Button className="h-12 flex-1 text-base" onClick={props.onRead} disabled={reading}>
            {reading
              ? <><Loader2Icon className="animate-spin" /> กำลังอ่าน…</>
              : <><CameraIcon /> อ่านบิล ({photos.length} ภาพ)</>}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { buildOpeningCsv, DomainError } from '@/domain';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { downloadText } from '../../lib/download';
import { fmtDate } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText } from './common';

/** Shared opening-stock CSV export flow: `start(date)` opens the confirm dialog; render `dialog`. */
export function useCsvExport(): { start: (date: string) => void; dialog: ReactNode } {
  const { state } = useShop();
  const exp = useAction();
  const [date, setDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const doExport = async () => {
    if (!date) return;
    setError(null);
    try {
      downloadText(`daldal-opening-stock-${date}.csv`, buildOpeningCsv(state, date));
    } catch (e) {
      setError(e instanceof DomainError ? e.message : 'ดาวน์โหลดไม่สำเร็จ');
      return;
    }
    if (await exp.run('recordExport', { date }, 'ดาวน์โหลดไฟล์แล้ว')) setDate(null);
  };

  const dialog = (
    <Dialog open={!!date} onOpenChange={(o) => !o && setDate(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>ส่งออกยอดเปิดร้าน</DialogTitle>
          <DialogDescription>
            รอบ {date ? fmtDate(date) : ''} · ดาวน์โหลดไฟล์ CSV จากยอดที่บันทึกไว้
          </DialogDescription>
        </DialogHeader>
        {date && date !== Object.keys(state.rounds).sort().at(-1) && (
          <p role="status" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
            รอบนี้ไม่ใช่รอบล่าสุด การนำเข้า POS จะย้อนยอดเป็นของวันที่ {fmtDate(date)}
          </p>
        )}
        <ErrorText text={error ?? exp.error} />
        <DialogFooter>
          <Button variant="outline" onClick={() => setDate(null)}>ยกเลิก</Button>
          <Button onClick={doExport} disabled={exp.pending}><Download /> ดาวน์โหลด CSV</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return {
    start: (d) => { setError(null); exp.setError(null); setDate(d); },
    dialog,
  };
}

import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { todayBangkok } from '../../lib/format';
import { useAction, useShop } from '../../state';
import { ErrorText } from './common';

/** Prototype "สร้างรอบเติมสต็อก" dialog, shared by the overview and the round list. */
export function useCreateRound(): { start: () => void; dialog: ReactNode } {
  const { shopId, state } = useShop();
  const nav = useNavigate();
  const create = useAction();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(todayBangkok());
  const go = (d: string) => nav(`/s/${shopId}/stock/${d}`);
  const exists = !!state.rounds[date];

  const submit = async () => {
    if (await create.run('createRound', { date }, 'สร้างรอบเติมสต็อกแล้ว')) {
      setOpen(false);
      go(date);
    }
  };

  const dialog = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>สร้างรอบเติมสต็อก</DialogTitle>
          <DialogDescription>เลือกวันที่เปิดร้านสำหรับรอบนี้</DialogDescription>
        </DialogHeader>
        <form
          id="create-round"
          noValidate
          className="space-y-1.5"
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <Label htmlFor="round-date">วันที่เปิดร้าน</Label>
          <Input id="round-date" type="date" required value={date} onChange={(e) => { create.setError(null); setDate(e.target.value); }} />
          <ErrorText text={create.error} />
          {create.error && exists && (
            <Button type="button" variant="outline" size="sm" onClick={() => { setOpen(false); go(date); }}>
              เปิดรอบเดิม
            </Button>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>ยกเลิก</Button>
          <Button type="submit" form="create-round" disabled={create.pending || !date}>สร้างรอบ</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return {
    start: () => { create.setError(null); setDate(todayBangkok()); setOpen(true); },
    dialog,
  };
}

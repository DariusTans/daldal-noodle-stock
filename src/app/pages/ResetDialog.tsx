import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import type { DemoBackend } from '../lib/backend';
import { useBackend } from '../state';

/** Confirm dialog for restoring the demo data (shared by the user sheet and Settings). */
export function ResetDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { backend } = useBackend();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>คืนค่าตัวอย่าง?</DialogTitle>
          <DialogDescription>
            ข้อมูลทดลองที่แก้ไขไว้ในเบราว์เซอร์นี้จะถูกลบและกลับเป็นข้อมูลตั้งต้น
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
          <Button variant="destructive" onClick={() => void (backend as DemoBackend).reset()}>คืนค่า</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

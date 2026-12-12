import { useState } from 'react';
import { ArrowRight, CalendarClock, ClipboardList, FileText, Package, Plus, Route } from 'lucide-react';
import { toast } from 'sonner';
import { REQUEST_STATUS_LABEL, ROUND_STATUS_LABEL, type RoundStep, type StepKey } from '@/domain';
import { REQUEST_TONE, ROUND_TONE } from '../../lib/status';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../../components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '../../components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { IconTile } from '../../components/IconTile';
import { PageHeader } from '../../components/PageHeader';
import { StatusChip } from '../../components/StatusChip';
import { Stepper } from '../../components/Stepper';
import { StickyActionBar } from '../../components/StickyActionBar';

const STEP_SETS: { name: string; steps: RoundStep[] }[] = [
  { name: 'ก่อนรับยอด POS', steps: mk(['current', 'locked', 'locked']) },
  { name: 'บันทึกของซื้อ', steps: mk(['done', 'current', 'todo']) },
  { name: 'เสร็จทุกขั้น', steps: mk(['done', 'done', 'done']) },
];
function mk(states: RoundStep['state'][]): RoundStep[] {
  const keys: StepKey[] = ['plan', 'purchases', 'opening'];
  const labels = ['เตรียมซื้อ', 'บันทึกของซื้อ', 'เตรียมยอดเปิดร้าน'];
  return keys.map((key, i) => ({ key, n: (i + 1) as 1 | 2 | 3, label: labels[i], state: states[i] }));
}

/** Dev-only showcase of the prototype primitives (route /dev/ui, not built into production). */
export function UiKit() {
  const [step, setStep] = useState<StepKey>('plan');
  return (
    <main className="mx-auto max-w-[var(--content-width)] space-y-10 px-[var(--gutter)] py-8 pb-40">
      <PageHeader
        back={{ to: '/', label: 'กลับหน้าหลัก' }}
        title="UI Kit"
        description="ชิ้นส่วนหน้าตาตาม prototype สำหรับตรวจเทียบ"
        aside={<StatusChip tone="pending">ตัวอย่าง</StatusChip>}
        actions={<Button><Plus /> สร้างรอบเติมสต็อก</Button>}
      />

      <section className="space-y-3">
        <h2 className="band-title">ปุ่ม</h2>
        <div className="flex flex-wrap gap-2">
          <Button>Primary</Button>
          <Button variant="outline">Outline <ArrowRight /></Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">ตรวจคำขอ ›</Button>
          <Button variant="destructive">ลบ</Button>
          <Button variant="link">ลิงก์</Button>
          <Button size="sm" variant="outline">ซื้อ 10</Button>
          <Button size="lg">ใหญ่</Button>
          <Button disabled>Disabled</Button>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="band-title">Chip สถานะ</h2>
        <div className="flex flex-wrap gap-2">
          {Object.entries(ROUND_STATUS_LABEL).map(([k, v]) => (
            <StatusChip key={k} tone={ROUND_TONE[k as keyof typeof ROUND_TONE]}>{v}</StatusChip>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(REQUEST_STATUS_LABEL).map(([k, v]) => (
            <StatusChip key={k} tone={REQUEST_TONE[k as keyof typeof REQUEST_TONE]}>{v}</StatusChip>
          ))}
          <Badge variant="secondary">ข้อมูลจำลอง</Badge>
          <Badge variant="outline">outline</Badge>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="band-title">Stepper</h2>
        {STEP_SETS.map((s) => (
          <div key={s.name} className="space-y-1">
            <p className="text-sm text-muted-foreground">{s.name}</p>
            <Stepper steps={s.steps} value={s.steps.find((x) => x.state === 'current')?.key ?? step} onChange={setStep} />
          </div>
        ))}
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="card-title-lg">งานวันนี้</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Row icon={Package} title="รอบเติมสต็อก" sub="ยังไม่ได้สร้างรอบวันนี้" highlight action={<Button size="sm">สร้างรอบวันนี้ <Plus /></Button>} />
            <Row icon={ClipboardList} title="คำขอรออนุมัติ" sub="2 รายการ" action={<Button size="sm" variant="ghost">ตรวจคำขอ ›</Button>} />
            <Row icon={CalendarClock} title="ถึงกำหนดจ่าย" sub="233.00 บาท · 2 รายการ" action={<Button size="sm" variant="ghost">ดูรายการจ่าย ›</Button>} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>ของที่ซื้อจริง</CardTitle>
            <CardDescription>จำนวนในบิลและของที่ได้จริงสำหรับคำนวณยอดพร้อมขาย</CardDescription>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow><TableHead className="pl-5">รายการ / ร้าน</TableHead><TableHead>จำนวนซื้อ</TableHead><TableHead>ยอดเงิน</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              <TableRow><TableCell className="pl-5">ไข่ไก่<div className="text-xs text-muted-foreground">ฟาร์มไข่</div></TableCell><TableCell>9 ฟอง</TableCell><TableCell>450.00 บาท</TableCell></TableRow>
            </TableBody>
          </Table>
          <CardFooter band className="justify-between">
            <Button variant="ghost" size="sm">← แผนซื้อ</Button>
            <Button size="sm">ตรวจยอดเปิดร้าน <ArrowRight /></Button>
          </CardFooter>
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="band-title">Tabs</h2>
        <Tabs defaultValue="a">
          <TabsList variant="underline">
            <TabsTrigger value="a"><ClipboardList /> คำขอจ่าย</TabsTrigger>
            <TabsTrigger value="b">กองเงิน</TabsTrigger>
          </TabsList>
          <TabsContent value="a" className="text-sm text-muted-foreground">แบบเส้นใต้</TabsContent>
          <TabsContent value="b" className="text-sm text-muted-foreground">แท็บที่สอง</TabsContent>
        </Tabs>
        <Tabs defaultValue="a">
          <TabsList>
            <TabsTrigger value="a">ตามร้าน</TabsTrigger>
            <TabsTrigger value="b">ตามสินค้า</TabsTrigger>
          </TabsList>
        </Tabs>
      </section>

      <section className="flex flex-wrap gap-2">
        <Dialog>
          <DialogTrigger asChild><Button variant="outline">เปิด Dialog</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>สร้างรอบเติมสต็อก</DialogTitle>
              <DialogDescription>เลือกวันที่เปิดร้านสำหรับรอบนี้</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5"><Label htmlFor="d">วันที่เปิดร้าน</Label><Input id="d" type="date" /></div>
            <DialogFooter>
              <Button variant="outline">ยกเลิก</Button>
              <Button>สร้างรอบ</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Sheet>
          <SheetTrigger asChild><Button variant="outline">เปิด Drawer</Button></SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>GT-001 · ค่ากล่องและถุงใส่อาหาร</SheetTitle>
              <SheetDescription>รายละเอียดคำขอจ่าย</SheetDescription>
            </SheetHeader>
          </SheetContent>
        </Sheet>
        <Button variant="outline" onClick={() => toast.success('บันทึกจำนวนในแผนแล้ว')}>ทดสอบ Toast</Button>
      </section>

      <div className="space-y-2">
        <div className="flex items-center gap-3 rounded-xl border bg-field p-3">
          <IconTile icon={FileText} />
          <div className="text-sm"><div className="font-medium">GT-export_items.csv</div><div className="text-muted-foreground">25 รายการสำหรับเทียบกับเป้าหมาย</div></div>
        </div>
      </div>

      <StickyActionBar
        start={<Button variant="outline"><Route /> ลำดับร้านแนะนำ</Button>}
        end={<Button>ไปบันทึกของซื้อ <ArrowRight /></Button>}
      />
    </main>
  );
}

function Row({ icon, title, sub, action, highlight }: { icon: typeof Package; title: string; sub: string; action: React.ReactNode; highlight?: boolean }) {
  return (
    <div className={highlight ? 'flex items-center gap-3 rounded-2xl border border-primary-border bg-primary-tint p-3' : 'flex items-center gap-3 p-3'}>
      <IconTile icon={icon} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{title}</div>
        <div className="text-sm text-muted-foreground">{sub}</div>
      </div>
      {action}
    </div>
  );
}

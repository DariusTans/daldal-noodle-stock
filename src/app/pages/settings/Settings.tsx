import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { PlusIcon } from 'lucide-react';
import type { Product } from '@/domain';
import type { Role } from '@/server/view';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/components/ui/tabs';
import { ApiError, type MemberInfo } from '../../lib/api';
import { fmtQty, roleName } from '../../lib/format';
import { useAction, useBackend, useShop, useToast } from '../../state';
import { ResetDialog } from '../ResetDialog';
import { ErrorText, NativeSelect } from '../stock/common';

const ROLES: Role[] = ['owner', 'manager', 'staff'];

export function Settings() {
  const { state } = useShop();
  const [resetOpen, setResetOpen] = useState(false);
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">ตั้งค่า</h1>
        {state.demo && (
          <Button variant="outline" onClick={() => setResetOpen(true)}>คืนค่าตัวอย่าง</Button>
        )}
      </div>
      <Tabs defaultValue="products">
        <TabsList className="w-full">
          <TabsTrigger value="products">สินค้าและหน่วย</TabsTrigger>
          <TabsTrigger value="vendors">ร้านค้า</TabsTrigger>
          <TabsTrigger value="users">ผู้ใช้</TabsTrigger>
        </TabsList>
        <TabsContent value="products"><ProductsTab /></TabsContent>
        <TabsContent value="vendors"><VendorsTab /></TabsContent>
        <TabsContent value="users"><UsersTab /></TabsContent>
      </Tabs>
      {state.demo && <ResetDialog open={resetOpen} onOpenChange={setResetOpen} />}
    </section>
  );
}

function ProductsTab() {
  const { state } = useShop();
  const act = useAction();
  const [edit, setEdit] = useState<Product | null>(null);
  const [f, setF] = useState({ goal: '', posUnit: '', buyUnit: '', ratio: '', vendor: '' });
  const vendor = (id: string | null) => state.vendors.find((v) => v.id === id)?.name ?? '—';
  const open = (p: Product) => {
    act.setError(null);
    setF({ goal: String(p.goal), posUnit: p.posUnit, buyUnit: p.buyUnit, ratio: String(p.ratio), vendor: p.defaultVendorId ?? '' });
    setEdit(p);
  };
  const save = async () => {
    if (!edit) return;
    const ok = await act.run(
      'saveProduct',
      {
        id: edit.id,
        goal: Number(f.goal),
        posUnit: f.posUnit,
        buyUnit: f.buyUnit,
        ratio: Number(f.ratio),
        defaultVendorId: f.vendor || null,
      },
      'บันทึกการตั้งค่าแล้ว',
    );
    if (ok) setEdit(null);
  };
  const products = state.products.filter((p) => p.tracked);
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table className="min-w-[640px]">
        <TableHeader>
          <TableRow>
            <TableHead>สินค้า</TableHead>
            <TableHead>รหัส POS</TableHead>
            <TableHead className="text-right">เป้าหมายสต็อก</TableHead>
            <TableHead>หน่วย POS</TableHead>
            <TableHead>หน่วยซื้อ</TableHead>
            <TableHead className="text-right">อัตราแปลง</TableHead>
            <TableHead>ร้านประจำ</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {products.length === 0 && (
            <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">ยังไม่มีสินค้า</TableCell></TableRow>
          )}
          {products.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="whitespace-normal">{p.name}</TableCell>
              <TableCell>{p.sku}</TableCell>
              <TableCell className="text-right">{fmtQty(p.goal)}</TableCell>
              <TableCell>{p.posUnit}</TableCell>
              <TableCell>{p.buyUnit}</TableCell>
              <TableCell className="text-right">{fmtQty(p.ratio)}</TableCell>
              <TableCell>{vendor(p.defaultVendorId)}</TableCell>
              <TableCell className="text-right">
                <Button size="sm" variant="outline" aria-label={`แก้ไข ${p.name}`} onClick={() => open(p)}>แก้ไข</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>แก้ไขสินค้า</DialogTitle>
            <DialogDescription>ค่าที่บันทึกใช้กับรอบที่สร้างหลังจากนั้น</DialogDescription>
          </DialogHeader>
          {edit && (
            <div className="grid gap-3">
              <div className="rounded-md bg-muted p-3 text-sm">
                <p className="font-medium">{edit.name}</p>
                <p className="text-muted-foreground">รหัส POS {edit.sku} (แก้ไขที่ POS)</p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="p-goal">เป้าหมายสต็อก</Label>
                <Input id="p-goal" type="number" inputMode="decimal" value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="p-posunit">หน่วย POS</Label>
                <Input id="p-posunit" value={f.posUnit} onChange={(e) => setF({ ...f, posUnit: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="p-buyunit">หน่วยซื้อ</Label>
                <Input id="p-buyunit" value={f.buyUnit} onChange={(e) => setF({ ...f, buyUnit: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="p-ratio">อัตราแปลง</Label>
                <Input id="p-ratio" type="number" inputMode="decimal" value={f.ratio} onChange={(e) => setF({ ...f, ratio: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="p-vendor">ร้านประจำ</Label>
                <NativeSelect id="p-vendor" value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })}>
                  <option value="">ไม่กำหนด</option>
                  {state.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </NativeSelect>
              </div>
              <ErrorText text={act.error} />
            </div>
          )}
          <DialogFooter>
            <Button onClick={save} disabled={act.pending}>บันทึกการตั้งค่า</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function VendorsTab() {
  const { state } = useShop();
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const save = async () => {
    if (await act.run('addVendor', { name }, 'เพิ่มร้านแล้ว')) {
      setOpen(false);
      setName('');
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => { act.setError(null); setOpen(true); }}><PlusIcon /> เพิ่มร้าน</Button>
      </div>
      <ul className="divide-y rounded-lg border">
        {state.vendors.length === 0 && <li className="p-3 text-center text-sm text-muted-foreground">ยังไม่มีร้านค้า</li>}
        {state.vendors.map((v) => <li key={v.id} className="p-3 text-sm">{v.name}</li>)}
      </ul>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>เพิ่มร้าน</DialogTitle>
            <DialogDescription>ใช้เลือกร้านตอนบันทึกบิลหรือกำหนดร้านประจำ</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="v-name">ชื่อร้าน</Label>
            <Input id="v-name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
            <ErrorText text={act.error} />
          </div>
          <DialogFooter>
            <Button onClick={save} disabled={act.pending || !name.trim()}>บันทึกร้าน</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function useMemberMutation() {
  const { api } = useBackend();
  const { shopId, me } = useShop();
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function mutate(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['members', shopId, me.userId] });
      toast(success);
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'ทำรายการไม่สำเร็จ');
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { api, shopId, mutate, error, busy };
}

function UsersTab() {
  const { members, me } = useShop();
  const owner = me.role === 'owner';
  const [inviting, setInviting] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{members.filter((m) => m.active).length} คนที่ใช้งาน</p>
        {owner && <Button onClick={() => setInviting(true)}><PlusIcon /> เชิญสมาชิก</Button>}
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <Table className="min-w-[480px]">
          <TableHeader>
            <TableRow>
              <TableHead>ชื่อที่แสดง</TableHead>
              <TableHead>บทบาท</TableHead>
              <TableHead>สถานะ</TableHead>
              {owner && <TableHead className="text-right">จัดการ</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((m) => (
              <MemberRow key={m.userId} m={m} owner={owner} self={m.userId === me.userId} />
            ))}
          </TableBody>
        </Table>
      </div>
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </div>
  );
}

function MemberRow({ m, owner, self }: { m: MemberInfo; owner: boolean; self: boolean }) {
  const { api, shopId, mutate, error, busy } = useMemberMutation();
  const editable = owner && !self;
  return (
    <TableRow>
      <TableCell className="whitespace-normal">
        <span className="font-medium">{m.displayName}</span>
        {self && <span className="block text-xs text-muted-foreground">บัญชีของคุณ</span>}
      </TableCell>
      <TableCell>
        {editable ? (
          <NativeSelect
            aria-label={'บทบาทของ ' + m.displayName}
            className="w-auto"
            value={m.role}
            disabled={busy}
            onChange={(e) =>
              mutate(() => api.updateMember(shopId, { userId: m.userId, role: e.target.value as Role }), 'เปลี่ยนบทบาทแล้ว')
            }
          >
            {ROLES.map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
          </NativeSelect>
        ) : (
          roleName(m.role)
        )}
      </TableCell>
      <TableCell>
        <Badge variant={m.active ? 'outline' : 'secondary'}>{m.active ? 'ใช้งาน' : 'พักการใช้งาน'}</Badge>
      </TableCell>
      {owner && (
        <TableCell className="text-right">
          {editable && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={(m.active ? 'พัก ' : 'เปิดใช้ ') + m.displayName}
              onClick={() =>
                mutate(
                  () => api.updateMember(shopId, { userId: m.userId, active: !m.active }),
                  m.active ? 'พักการใช้งานแล้ว' : 'เปิดใช้งานแล้ว',
                )
              }
            >
              {m.active ? 'พัก' : 'เปิดใช้'}
            </Button>
          )}
          <ErrorText text={error} />
        </TableCell>
      )}
    </TableRow>
  );
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const { api, shopId, mutate, error, busy } = useMemberMutation();
  const { mode } = useBackend();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const ok = await mutate(
      () =>
        api.invite(shopId, {
          email: String(f.get('email')).trim(),
          displayName: String(f.get('displayName')).trim(),
          role: f.get('role') as Role,
        }),
      'เพิ่มสมาชิกแล้ว',
    );
    if (ok) onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-3">
          <DialogHeader>
            <DialogTitle>เชิญสมาชิก</DialogTitle>
            <DialogDescription>
              {mode === 'cloud'
                ? 'ระบบจะส่งอีเมลเชิญให้ตั้งรหัสผ่าน (ถ้ายังไม่มีบัญชี)'
                : 'โหมดทดลอง: ไม่ส่งอีเมลจริง'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="m-email">อีเมล</Label>
            <Input id="m-email" name="email" type="email" required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="m-name">ชื่อที่แสดง</Label>
            <Input id="m-name" name="displayName" required maxLength={80} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="m-role">บทบาท</Label>
            <NativeSelect id="m-role" name="role" defaultValue="staff">
              {ROLES.map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
            </NativeSelect>
          </div>
          <ErrorText text={error} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
            <Button type="submit" disabled={busy}>เพิ่มสมาชิก</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

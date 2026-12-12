import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronRightIcon, MapPinIcon, MapPinOffIcon, PlusIcon } from 'lucide-react';
import type { Geo, Product, Vendor } from '@/domain';
import { GeoPicker } from '@/app/components/map/GeoPicker';
import { formatGeo } from '@/app/lib/geo';
import { SHEET_DIALOG } from '@/app/lib/utils';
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
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'products';
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">ตั้งค่า</h1>
        {state.demo && (
          <Button variant="outline" onClick={() => setResetOpen(true)}>คืนค่าตัวอย่าง</Button>
        )}
      </div>
      <Tabs value={tab} onValueChange={(t) => setSp({ tab: t }, { replace: true })}>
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
  const [sp, setSp] = useSearchParams();
  const [adding, setAdding] = useState(false);
  // ?vendor=<id> opens that vendor (deep link from the route sheet's "ตั้งพิกัด")
  const editing = state.vendors.find((v) => v.id === sp.get('vendor')) ?? null;
  const edit = (id: string | null) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      if (id) n.set('vendor', id);
      else n.delete('vendor');
      return n;
    }, { replace: true });
  return (
    <div className="space-y-3">
      <HomeCard />
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium">ร้านค้า</h2>
        <Button className="h-12 text-base" onClick={() => setAdding(true)}><PlusIcon /> เพิ่มร้าน</Button>
      </div>
      <ul className="divide-y rounded-lg border">
        {state.vendors.length === 0 && <li className="p-3 text-center text-sm text-muted-foreground">ยังไม่มีร้านค้า</li>}
        {state.vendors.map((v) => (
          <li key={v.id}>
            <button
              type="button"
              className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted"
              onClick={() => edit(v.id)}
              aria-label={`${v.name} · ${v.geo ? 'มีพิกัดแล้ว' : 'ยังไม่ได้ปักหมุด'}`}
            >
              <span
                className={v.geo
                  ? 'flex size-9 shrink-0 items-center justify-center rounded-full bg-plenty-wash text-plenty-text'
                  : 'flex size-9 shrink-0 items-center justify-center rounded-full bg-attention-wash text-attention-text'}
                aria-hidden
              >
                {v.geo ? <MapPinIcon className="size-4.5" /> : <MapPinOffIcon className="size-4.5" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base">{v.name}</span>
                <span className={v.geo ? 'block truncate font-mono text-xs text-muted-foreground' : 'block text-xs text-attention-text'}>
                  {v.geo ? formatGeo(v.geo) : 'ยังไม่ได้ปักหมุด · แตะเพื่อตั้งพิกัด'}
                </span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {adding && <VendorDialog vendor={null} onClose={() => setAdding(false)} />}
      {editing && <VendorDialog key={editing.id} vendor={editing} onClose={() => edit(null)} />}
    </div>
  );
}

/** Our shop's location: the start (and end) of the shopping route. */
function HomeCard() {
  const { state } = useShop();
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [geo, setGeo] = useState<Geo | null>(null);
  const start = () => {
    act.setError(null);
    setGeo(state.home);
    setOpen(true);
  };
  const save = async () => {
    if (await act.run('setHome', { geo }, 'บันทึกตำแหน่งร้านแล้ว')) setOpen(false);
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
      <div className="min-w-0">
        <h2 className="font-medium">ตำแหน่งร้านเรา</h2>
        <p className="font-mono text-sm text-muted-foreground">{state.home ? formatGeo(state.home) : 'ยังไม่ได้ตั้ง'}</p>
        <p className="text-xs text-muted-foreground">จุดเริ่มของเส้นทางไปซื้อของ</p>
      </div>
      <Button variant="outline" className="h-12 text-base" onClick={start}>ตั้งตำแหน่ง</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={SHEET_DIALOG} onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader className="border-b px-4 pt-4 pb-3 pr-12 sm:px-6">
            <DialogTitle>ตำแหน่งร้านเรา</DialogTitle>
            <DialogDescription>ค้นชื่อ แตะแผนที่ ใช้ตำแหน่งตอนนี้ หรือวางพิกัด</DialogDescription>
          </DialogHeader>
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
            {open && <GeoPicker value={geo} near={null} onChange={setGeo} />}
            <ErrorText text={act.error} />
          </div>
          <SheetFooter>
            <Button className="h-12 w-full text-base" onClick={save} disabled={act.pending}>บันทึก</Button>
          </SheetFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Add (vendor = null) or edit a vendor: name and optional location. */
function VendorDialog({ vendor, onClose }: { vendor: Vendor | null; onClose: () => void }) {
  const { state } = useShop();
  const act = useAction();
  const [name, setName] = useState(vendor?.name ?? '');
  const [geo, setGeo] = useState<Geo | null>(vendor?.geo ?? null);
  const save = async () => {
    const ok = vendor
      ? await act.run('updateVendor', { id: vendor.id, name, geo }, 'บันทึกร้านแล้ว')
      : await act.run('addVendor', { name, geo }, 'เพิ่มร้านแล้ว');
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={SHEET_DIALOG} onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="border-b px-4 pt-4 pb-3 pr-12 sm:px-6">
          <DialogTitle>{vendor ? 'แก้ร้าน' : 'เพิ่มร้าน'}</DialogTitle>
          <DialogDescription>ใช้เลือกร้านตอนบันทึกบิล กำหนดร้านประจำ และจัดเส้นทางไปซื้อของ</DialogDescription>
        </DialogHeader>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="space-y-1">
            <Label htmlFor="v-name">ชื่อร้าน</Label>
            <Input id="v-name" className="h-12 text-base md:text-base" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>พิกัดร้าน (ไม่บังคับ)</Label>
            <GeoPicker value={geo} near={state.home} onChange={setGeo} />
          </div>
          <ErrorText text={act.error} />
        </div>
        <SheetFooter>
          <Button className="h-12 w-full text-base" onClick={save} disabled={act.pending || !name.trim()}>บันทึก</Button>
        </SheetFooter>
      </DialogContent>
    </Dialog>
  );
}

function SheetFooter({ children }: { children: ReactNode }) {
  return (
    <div className="border-t bg-popover px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">{children}</div>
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

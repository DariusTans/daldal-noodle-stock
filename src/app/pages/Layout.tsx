/** App shell: brand, nav (top on desktop, bottom bar on mobile), shop switcher, user menu. */
import {
  BanknoteIcon,
  LayoutDashboardIcon,
  PackagePlusIcon,
  SettingsIcon,
  UserIcon,
} from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { Navigate, NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/app/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/app/components/ui/sheet';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/app/components/ui/select';
import { cn } from '@/app/lib/utils';
import { DEMO_PEOPLE, type DemoBackend, type DemoPerson } from '../lib/backend';
import { roleName } from '../lib/format';
import {
  ShopProvider,
  useBackend,
  useMemberships,
  useShop,
  useShopQueries,
} from '../state';
import { Loading } from './Entry';

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  end?: boolean;
}

const NAV: NavItem[] = [
  { to: '', label: 'ภาพรวม', icon: LayoutDashboardIcon, end: true },
  { to: 'stock', label: 'เติมสต็อก', icon: PackagePlusIcon },
  { to: 'money', label: 'เงินร้าน', icon: BanknoteIcon },
  { to: 'settings', label: 'ตั้งค่า', icon: SettingsIcon },
];

export function ShopLayout() {
  const { shopId = '' } = useParams();
  const { identity, mode } = useBackend();
  const me = useMemberships();
  const { view, members } = useShopQueries(shopId);

  if (!identity) return mode === 'cloud' ? <Navigate to="/login" replace /> : <Loading />;
  if (me.isPending || view.isPending || members.isPending) return <Loading />;
  const membership = me.data?.memberships.find((m) => m.shopId === shopId);
  if (!membership) return <Navigate to="/" replace />;
  if (view.isError || members.isError)
    return (
      <main className="p-8 text-center text-destructive">
        {((view.error ?? members.error) as Error).message}
      </main>
    );

  return (
    <ShopProvider shopId={shopId} me={membership} view={view.data} members={members.data.members}>
      <Frame />
    </ShopProvider>
  );
}

function Frame() {
  const { shopId, state, me } = useShop();
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-md focus:bg-card focus:p-2"
      >
        ข้ามไปเนื้อหา
      </a>
      <header className="sticky top-0 z-40 border-b bg-card">
        <div className="mx-auto flex h-14 max-w-[var(--content-width)] items-center gap-2 px-[var(--gutter)] sm:gap-4">
          <NavLink to={`/s/${shopId}`} className="shrink-0 text-lg font-bold tracking-wide">
            DALDAL<span className="text-primary">●</span>
          </NavLink>
          <span className="hidden min-w-0 truncate text-sm text-muted-foreground md:block">
            {me.shopName}
          </span>
          {state.demo && (
            <Badge variant="pending" className="shrink-0">
              ข้อมูลจำลอง
            </Badge>
          )}
          <nav
            aria-label="เมนูหลัก"
            className={cn(
              'fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t bg-card pb-[env(safe-area-inset-bottom)]',
              'sm:static sm:ml-4 sm:flex sm:flex-1 sm:gap-1 sm:border-t-0 sm:bg-transparent sm:pb-0',
            )}
          >
            {NAV.map((n) => (
              <NavLink
                key={n.label}
                to={n.to ? `/s/${shopId}/${n.to}` : `/s/${shopId}`}
                end={n.end}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-14 flex-col items-center justify-center gap-0.5 px-2 text-xs font-medium text-muted-foreground sm:min-h-0 sm:flex-row sm:gap-2 sm:rounded-md sm:py-2 sm:text-sm',
                    isActive && 'bg-primary-tint text-primary-text sm:bg-primary-tint',
                  )
                }
              >
                <n.icon className="size-5 sm:size-4" />
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto sm:ml-0">
            <UserMenu />
          </div>
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto max-w-[var(--content-width)] px-[var(--gutter)] pt-6 pb-24 sm:pb-10"
      >
        <Outlet />
      </main>
    </div>
  );
}

function ShopSwitcher() {
  const { shopId, me } = useShop();
  const memberships = useMemberships().data?.memberships ?? [];
  const navigate = useNavigate();
  if (memberships.length < 2) return <p className="text-sm text-muted-foreground">{me.shopName}</p>;
  return (
    <Select value={shopId} onValueChange={(id) => navigate(`/s/${id}`)}>
      <SelectTrigger aria-label="เลือกร้าน" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {memberships.map((m) => (
          <SelectItem key={m.shopId} value={m.shopId}>
            {m.shopName}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Secondary controls live in a sheet so the 390px header stays small. */
function UserMenu() {
  const { backend, identity, mode, setMode } = useBackend();
  const { me } = useShop();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const demo = backend as DemoBackend;
  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="เมนูผู้ใช้">
            <UserIcon />
          </Button>
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{me.displayName}</SheetTitle>
            <SheetDescription>{roleName(me.role)}</SheetDescription>
          </SheetHeader>
          <div className="grid gap-4 px-4">
            <ShopSwitcher />
            {mode === 'demo' ? (
              <>
                <Select
                  value={identity?.email}
                  onValueChange={(e) => demo.switchTo(e as DemoPerson)}
                >
                  <SelectTrigger aria-label="สลับผู้ใช้ตัวอย่าง" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DEMO_PEOPLE.map((p) => (
                      <SelectItem key={p.email} value={p.email}>
                        {roleName(p.role)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant="outline" onClick={() => setConfirmReset(true)}>
                  รีเซ็ตข้อมูลตัวอย่าง
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setOpen(false);
                    setMode('cloud');
                    navigate('/login');
                  }}
                >
                  ออกจากโหมดทดลอง
                </Button>
              </>
            ) : (
              <Button
                variant="outline"
                onClick={async () => {
                  await backend.signOut();
                  navigate('/login');
                }}
              >
                ออกจากระบบ
              </Button>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <Dialog open={confirmReset} onOpenChange={setConfirmReset}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>รีเซ็ตข้อมูลตัวอย่าง?</DialogTitle>
            <DialogDescription>
              ข้อมูลทดลองที่แก้ไขไว้ในเบราว์เซอร์นี้จะถูกลบและกลับเป็นข้อมูลตั้งต้น
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmReset(false)}>
              ยกเลิก
            </Button>
            <Button variant="destructive" onClick={() => void demo.reset()}>
              รีเซ็ต
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

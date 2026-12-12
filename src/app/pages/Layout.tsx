/** App shell: brand, nav (top on desktop, bottom bar on mobile), shop switcher, user menu. */
import { LayoutGridIcon, PackageIcon, Settings2Icon, UserIcon, WalletIcon } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { Navigate, NavLink, Outlet, useNavigate, useParams } from 'react-router';
import { Badge } from '@/app/components/ui/badge';
import { Button } from '@/app/components/ui/button';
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
import { ResetDialog } from './ResetDialog';

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  end?: boolean;
}

const NAV: NavItem[] = [
  { to: '', label: 'ภาพรวม', icon: LayoutGridIcon, end: true },
  { to: 'stock', label: 'เติมสต็อก', icon: PackageIcon },
  { to: 'money', label: 'เงินร้าน', icon: WalletIcon },
  { to: 'settings', label: 'ตั้งค่า', icon: Settings2Icon },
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
      {/* Blur only from sm: backdrop-filter would make the header the containing block of the fixed mobile nav. */}
      <header className="sticky top-0 z-40 bg-foreground text-header-text shadow-[inset_0_1px_0_rgba(255,255,255,.12)] sm:bg-header sm:backdrop-blur-[16px]">
        <div className="mx-auto flex h-16 max-w-[var(--content-width)] items-center gap-3 px-[var(--gutter)]">
          <NavLink
            to={`/s/${shopId}`}
            aria-label="Daldal · หน้าหลัก"
            className="flex shrink-0 items-center gap-2 rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-primary/60"
          >
            <span className="flex size-[30px] items-center justify-center rounded-[10px] bg-primary font-bold text-primary-foreground">
              D
            </span>
            <span className="text-[19px] font-[750] text-white">Daldal</span>
          </NavLink>
          <span className="hidden min-w-0 max-w-40 truncate text-sm md:block">{me.shopName}</span>
          <nav
            aria-label="เมนูหลัก"
            className={cn(
              'fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 gap-1 bg-header p-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur-[16px]',
              'sm:static sm:flex sm:flex-1 sm:justify-center sm:bg-transparent sm:p-0 sm:backdrop-blur-none',
            )}
          >
            {NAV.map((n) => (
              <NavLink
                key={n.label}
                to={n.to ? `/s/${shopId}/${n.to}` : `/s/${shopId}`}
                end={n.end}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-xs transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-primary/60',
                    'sm:h-11 sm:min-h-0 sm:flex-row sm:gap-2 sm:rounded-full sm:px-3.5 sm:text-sm',
                    isActive
                      ? 'bg-primary font-[650] text-primary-foreground'
                      : 'hover:bg-header-hover hover:text-background',
                  )
                }
              >
                <n.icon className="size-5 sm:size-4" />
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:ml-0">
            {state.demo && (
              <Badge className="border-transparent bg-background text-foreground">ข้อมูลจำลอง</Badge>
            )}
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
          <Button
            variant="ghost"
            size="icon"
            aria-label="เมนูผู้ใช้"
            className="text-header-text hover:bg-header-hover hover:text-background"
          >
            <UserIcon />
          </Button>
        </SheetTrigger>
        <SheetContent className="sm:max-w-sm">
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
      <ResetDialog open={confirmReset} onOpenChange={setConfirmReset} />
    </>
  );
}

/** Entry screens: gate (where to go), login (cloud), create shop. */
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { Button } from '@/app/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/app/components/ui/card';
import { Input } from '@/app/components/ui/input';
import { Label } from '@/app/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/app/components/ui/select';
import { ApiError, type ShopTemplate } from '../lib/api';
import { cloudConfigured } from '../lib/backend';
import { useBackend, useMemberships } from '../state';

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div>
        <p className="text-2xl font-bold tracking-wide">
          DALDAL<span className="text-primary">●</span>
        </p>
        <h1 className="mt-2 text-xl font-semibold">ระบบจัดการร้าน</h1>
        <p className="text-sm text-muted-foreground">เติมสต็อก · เงินร้าน · คำขอจ่ายเงิน</p>
      </div>
      {children}
    </main>
  );
}

export function Loading({ label = 'กำลังโหลด…' }: { label?: string }) {
  return <div className="p-8 text-center text-muted-foreground">{label}</div>;
}

function FormError({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

function Field({ label, hint, ...props }: React.ComponentProps<typeof Input> & { label: string; hint?: string }) {
  const id = `f-${props.name}`;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Decides where the user goes: login, create a shop, the only shop, or a shop picker. */
export function Gate() {
  const { identity, mode } = useBackend();
  const me = useMemberships();
  if (!identity) return mode === 'cloud' ? <Navigate to="/login" replace /> : <Loading />;
  if (me.isPending) return <Loading />;
  if (me.isError)
    return (
      <Shell>
        <FormError error={(me.error as Error).message} />
        <Button onClick={() => me.refetch()}>ลองใหม่</Button>
      </Shell>
    );
  const shops = me.data.memberships;
  if (shops.length === 1) return <Navigate to={`/s/${shops[0]!.shopId}`} replace />;
  if (!shops.length) return <Navigate to="/new-shop" replace />;
  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle>เลือกร้าน</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2">
          {shops.map((s) => (
            <Link
              key={s.shopId}
              to={`/s/${s.shopId}`}
              className="rounded-md border p-3 hover:bg-accent"
            >
              <b>{s.shopName}</b>
              <small className="block text-muted-foreground">{s.displayName}</small>
            </Link>
          ))}
          <Button asChild variant="link" className="justify-start px-0">
            <Link to="/new-shop">+ สร้างร้านใหม่</Link>
          </Button>
        </CardContent>
      </Card>
    </Shell>
  );
}

export function LoginPage() {
  const { identity, mode, setMode } = useBackend();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  if (identity && mode === 'cloud') return <Navigate to="/" replace />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email')).trim();
    const password = String(f.get('password') ?? '');
    setBusy(true);
    setError(null);
    const sb = (await import('../lib/cloud-backend')).supabaseClient();
    const r = password
      ? await sb.auth.signInWithPassword({ email, password })
      : await sb.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: location.origin, shouldCreateUser: true },
        });
    setBusy(false);
    if (r.error) return setError(r.error.message);
    if (password) navigate('/');
    else setSent(true);
  }

  return (
    <Shell>
      {cloudConfigured ? (
        <Card>
          <CardHeader>
            <CardTitle>เข้าสู่ระบบ</CardTitle>
          </CardHeader>
          <CardContent>
            {sent ? (
              <p>ส่งลิงก์เข้าสู่ระบบไปที่อีเมลแล้ว เปิดลิงก์จากเครื่องนี้เพื่อเข้าใช้งาน</p>
            ) : (
              <form onSubmit={submit} className="grid gap-4">
                <Field label="อีเมล" name="email" type="email" required autoComplete="email" />
                <Field
                  label="รหัสผ่าน"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  hint="เว้นว่างเพื่อรับลิงก์เข้าสู่ระบบทางอีเมล"
                />
                <FormError error={error} />
                <Button type="submit" disabled={busy}>
                  เข้าสู่ระบบ
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      ) : (
        <p className="text-sm text-muted-foreground">
          ยังไม่ได้เชื่อมต่อ Supabase (ตั้งค่า VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
          ใช้งานได้เฉพาะโหมดทดลอง
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>ทดลองใช้งาน</CardTitle>
          <CardDescription>
            ข้อมูลตัวอย่างเก็บในเบราว์เซอร์นี้เท่านั้น สลับดูมุมมองเจ้าของ / ผู้จัดการ / พนักงานได้
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant={cloudConfigured ? 'secondary' : 'default'}
            onClick={() => {
              setMode('demo');
              navigate('/');
            }}
          >
            เปิดโหมดทดลอง
          </Button>
        </CardContent>
      </Card>
    </Shell>
  );
}

export function NewShopPage() {
  const { api, identity, mode } = useBackend();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [template, setTemplate] = useState<ShopTemplate>('blank');
  if (!identity) return mode === 'cloud' ? <Navigate to="/login" replace /> : <Loading />;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const r = await api.createShop({
        name: String(f.get('name')),
        displayName: String(f.get('displayName')),
        template,
      });
      await qc.invalidateQueries({ queryKey: ['me'] });
      navigate(`/s/${r.shopId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'สร้างร้านไม่สำเร็จ');
      setBusy(false);
    }
  }

  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle>สร้างร้านใหม่</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4">
            <Field label="ชื่อร้าน / สาขา" name="name" required maxLength={100} />
            <Field
              label="ชื่อของคุณ (แสดงในประวัติและการอนุมัติ)"
              name="displayName"
              required
              maxLength={80}
            />
            <div className="grid gap-1.5">
              <Label htmlFor="f-template">เริ่มจาก</Label>
              <Select value={template} onValueChange={(v) => setTemplate(v as ShopTemplate)}>
                <SelectTrigger id="f-template" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="blank">ร้านว่าง</SelectItem>
                  <SelectItem value="demo">ข้อมูลตัวอย่างครบทุกขั้นตอน</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <FormError error={error} />
            <Button type="submit" disabled={busy}>
              สร้างร้าน
            </Button>
          </form>
        </CardContent>
      </Card>
    </Shell>
  );
}

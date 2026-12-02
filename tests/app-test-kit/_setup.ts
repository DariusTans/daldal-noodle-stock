// Global setup: fresh test accounts + shops in the LOCAL Supabase for this run.
//   shop A (template demo): owner, manager, staff  ·  shop B: outsider  ·  ops: makes throwaway shops per test
// Emails are atk-<role>-<run>@example.com, one random password per run kept only in process.env.
import crypto from 'node:crypto';
import { adminCreateUser, api, BASE, localEnv, signIn, writeCtx, type Ctx } from './_atk';

export default async function globalSetup() {
  localEnv(); // throws unless Supabase and the app are on localhost
  const health = await fetch(BASE + '/api/health').catch(() => null);
  if (!health?.ok) throw new Error(`แอปไม่ได้รันที่ ${BASE} (เปิด npm run dev ก่อน)`);

  process.env.ATK_PASSWORD ??= 'Atk-' + crypto.randomBytes(12).toString('base64url');
  const run = Date.now().toString(36);
  const mk = (role: string) => `atk-${role}-${run}@example.com`;
  const users: Ctx['users'] = {
    owner: { email: mk('owner'), name: 'เจ้าของ ATK' },
    manager: { email: mk('manager'), name: 'ผู้จัดการ ATK' },
    staff: { email: mk('staff'), name: 'พนักงาน ATK' },
    outsider: { email: mk('outsider'), name: 'คนนอก ATK' },
    ops: { email: mk('ops'), name: 'ผู้ทดสอบ ATK' },
  };
  for (const u of Object.values(users)) await adminCreateUser(u.email);

  const owner = await signIn(users.owner.email);
  const shopAName = `ATK ร้านทดสอบ ${run}`;
  const a = await api(owner, '/api/shops', {
    method: 'POST',
    body: { name: shopAName, displayName: users.owner.name, template: 'demo' },
  });
  if (a.status !== 201) throw new Error('สร้างร้าน A ไม่ได้: ' + JSON.stringify(a.body));
  const shopA = a.body.shopId as string;
  for (const role of ['manager', 'staff'] as const) {
    const r = await api(owner, '/api/members', {
      method: 'POST',
      body: { shopId: shopA, email: users[role].email, displayName: users[role].name, role },
    });
    if (r.status !== 201) throw new Error(`เพิ่ม ${role} ไม่ได้: ` + JSON.stringify(r.body));
  }

  const outsider = await signIn(users.outsider.email);
  const shopBName = `ATK ร้านคนนอก ${run}`;
  const b = await api(outsider, '/api/shops', {
    method: 'POST',
    body: { name: shopBName, displayName: users.outsider.name, template: 'blank' },
  });
  if (b.status !== 201) throw new Error('สร้างร้าน B ไม่ได้: ' + JSON.stringify(b.body));

  writeCtx({ run, shopA, shopAName, shopB: b.body.shopId as string, shopBName, users });
}

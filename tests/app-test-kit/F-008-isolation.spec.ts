import { expect, test } from '@playwright/test';
import { evidence } from './_evidence';
import { adminCreateUser, api, ctx, freshShop, localEnv, login, loginAs, nav, showApiResults, signIn } from './_atk';

test.describe('J-010 คนนอกเปิดร้านของคนอื่นไม่ได้ ทั้งหน้าเว็บและ API', () => {
  test('TC-040 | คนนอกเปิด URL ร้าน A ต้องไม่เห็นข้อมูลร้าน A', async ({ page }) => {
    const c = ctx();
    await loginAs(page, 'outsider');
    await expect(page.getByRole('banner')).toContainText(c.shopBName);
    for (const path of ['', '/money', '/settings']) {
      await page.goto(`/s/${c.shopA}${path}`);
      await page.waitForURL((u) => !u.pathname.includes(c.shopA));
      await expect(nav(page)).toBeVisible();
      await expect(page.locator('body')).not.toContainText(c.shopAName);
      await expect(page.locator('body')).not.toContainText(c.users.owner.name);
    }
    await expect(page.getByRole('banner')).toContainText(c.shopBName);
    await evidence(page, 'คนนอกเปิด URL ร้าน A (ภาพรวม/เงินร้าน/ตั้งค่า) ถูกพากลับร้าน B ของตัวเอง ไม่เห็นชื่อร้าน A');
  });

  test('TC-041 | คนนอกเรียก API state/action/members/evidence ของร้าน A ต้องได้ 403', async ({ page }) => {
    const c = ctx();
    const t = await signIn(c.users.outsider.email);
    const me = await api(t, '/api/me');
    expect(JSON.stringify(me.body)).not.toContain(c.shopA);
    const calls = [
      { call: `GET /api/state?shop=A`, ...(await api(t, `/api/state?shop=${c.shopA}`)) },
      { call: `GET /api/members?shop=A`, ...(await api(t, `/api/members?shop=${c.shopA}`)) },
      {
        call: 'POST /api/action addVendor ร้าน A',
        ...(await api(t, '/api/action', { method: 'POST', body: { shopId: c.shopA, type: 'addVendor', payload: { name: 'แอบเพิ่ม' }, baseRevision: 1, idempotencyKey: crypto.randomUUID() } })),
      },
      {
        call: 'POST /api/members เชิญตัวเองเข้าร้าน A',
        ...(await api(t, '/api/members', { method: 'POST', body: { shopId: c.shopA, email: c.users.outsider.email, displayName: 'แอบเข้า', role: 'owner' } })),
      },
      { call: 'GET /api/evidence?shop=A&id=…', ...(await api(t, `/api/evidence?shop=${c.shopA}&id=${crypto.randomUUID()}`)) },
      {
        call: 'POST /api/evidence ร้าน A',
        ...(await api(t, '/api/evidence', { method: 'POST', body: { shopId: c.shopA, name: 'x.png', type: 'image/png', size: 10, sha256: 'a'.repeat(64) } })),
      },
    ];
    for (const r of calls) expect(r.status, r.call).toBe(403);
    await showApiResults(page, 'คนนอก (เจ้าของร้าน B) เรียก API ของร้าน A', calls.map((r) => ({ ...r, who: 'คนนอก' })));
    await expect(page.locator('td.s4')).toHaveCount(calls.length);
    await evidence(page, 'ทุก API ของร้าน A ตอบ 403 เมื่อคนนอกเรียก และ /api/me ไม่มีร้าน A');
  });

  test('TC-042 | สมาชิกที่ถูกพักเข้าร้านไม่ได้อีก', async ({ page }) => {
    const c = ctx();
    const s = await freshShop('demo');
    const email = `atk-suspend-${c.run}-${Date.now().toString(36)}@example.com`;
    await adminCreateUser(email);
    const add = await api(s.token, '/api/members', { method: 'POST', body: { shopId: s.shopId, email, displayName: 'พนักงานถูกพัก', role: 'staff' } });
    expect(add.status).toBe(201);
    await login(page, email);
    await page.waitForURL(`**/s/${s.shopId}`);
    await expect(page.getByRole('banner')).toContainText(s.shopName);
    await evidence(page, 'ก่อนถูกพัก พนักงานเข้าร้านได้ เห็นชื่อร้าน');

    const off = await api(s.token, '/api/members', { method: 'PATCH', body: { shopId: s.shopId, userId: add.body.userId, active: false } });
    expect(off.status).toBe(200);
    await page.goto(`/s/${s.shopId}/money`);
    await page.waitForURL((u) => !u.pathname.startsWith(`/s/${s.shopId}`));
    await expect(page.locator('body')).not.toContainText(s.shopName);
    const st = await api(await signIn(email), `/api/state?shop=${s.shopId}`);
    expect(st.status).toBe(403);
    await evidence(page, 'หลังเจ้าของพักบัญชี พนักงานเปิดหน้าเงินร้านแล้วถูกพาออก ไม่เห็นชื่อร้าน (API state ตอบ 403)');
  });

  test('TC-043 | ไฟล์ JavaScript หน้าเว็บไม่มี service role key', async ({ page }) => {
    const { service } = localEnv();
    const scripts: { url: string; size: number; leak: boolean }[] = [];
    page.on('response', async (r) => {
      if (!(r.headers()['content-type'] ?? '').includes('javascript')) return;
      const body = await r.text().catch(() => '');
      scripts.push({ url: r.url().replace(/^https?:\/\/[^/]+/, ''), size: body.length, leak: body.includes(service) });
    });
    await loginAs(page, 'owner');
    await nav(page).getByRole('link', { name: 'เงินร้าน' }).click();
    await nav(page).getByRole('link', { name: 'ตั้งค่า' }).click();
    await expect(page.getByRole('tab', { name: 'ผู้ใช้' })).toBeVisible();
    await expect.poll(() => scripts.length).toBeGreaterThan(5);
    const leaks = scripts.filter((s) => s.leak);
    expect(leaks).toEqual([]);
    await showApiResults(
      page,
      `ตรวจ ${scripts.length} ไฟล์ JavaScript ที่เบราว์เซอร์โหลด หา service role key`,
      scripts.slice(0, 40).map((s) => ({ who: s.leak ? 'พบ key!' : 'ไม่พบ', call: s.url, status: s.leak ? 500 : 200, body: `${s.size} bytes` })),
    );
    await expect(page.locator('td.s5')).toHaveCount(0);
    await evidence(page, `โหลดหน้า login/ภาพรวม/เงินร้าน/ตั้งค่า ตรวจ ${scripts.length} ไฟล์ JS ไม่พบ service role key`);
  });
});

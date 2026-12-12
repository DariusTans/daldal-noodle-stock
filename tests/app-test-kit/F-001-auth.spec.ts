import { expect, test } from '@playwright/test';
import { evidence } from './_evidence';
import { alert, api, ctx, login, nav, password, showApiResults } from './_atk';

test.describe('J-001 เจ้าของร้าน login ด้วยอีเมลและรหัสผ่านแล้วเข้าหน้าภาพรวมของร้านตัวเอง', () => {
  test('TC-001 | เจ้าของ login แล้วเข้าหน้าภาพรวมของร้านตัวเอง ไม่มี error ในหน้า', async ({ page }) => {
    const c = ctx();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/login');
    await page.getByLabel('อีเมล', { exact: true }).fill(c.users.owner.email);
    await page.getByLabel('รหัสผ่าน').fill(password());
    await evidence(page, 'กรอกอีเมลเจ้าของร้านและรหัสผ่านแล้ว ก่อนกดเข้าสู่ระบบ');
    await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
    await page.waitForURL(`**/s/${c.shopA}`);
    await expect(nav(page).getByRole('link')).toHaveCount(4);
    await expect(page.getByRole('banner')).toContainText(c.shopAName);
    await expect(page.getByRole('heading', { name: 'กองเงินร้าน', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
    await evidence(page, 'เข้าหน้าภาพรวมร้าน A เห็นชื่อร้านที่หัวเว็บ เมนู 4 เมนู และการ์ดกองเงินร้าน');
  });

  test('TC-002 | รหัสผ่านผิดต้องเห็นข้อความแจ้งและยังอยู่หน้า login', async ({ page }) => {
    await login(page, ctx().users.owner.email, 'wrong-password-123');
    await expect(alert(page)).toContainText(/invalid|ไม่ถูกต้อง/i);
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: 'เข้าสู่ระบบ' })).toBeEnabled();
    await evidence(page, 'รหัสผ่านผิด เห็นข้อความแจ้งใต้ฟอร์ม และยังอยู่หน้า login');
  });

  test('TC-003 | อีเมลตัวพิมพ์ใหญ่และมีช่องว่างหน้าหลังยัง login ได้', async ({ page }) => {
    const c = ctx();
    await login(page, `  ${c.users.owner.email.toUpperCase()}  `);
    await page.waitForURL(`**/s/${c.shopA}`);
    await expect(page.getByRole('banner')).toContainText(c.shopAName);
    await evidence(page, 'login ด้วยอีเมลตัวพิมพ์ใหญ่ + ช่องว่างได้ เข้าร้าน A');
  });

  test('TC-004 | ยังไม่ login เปิดหน้าในร้านต้องถูกพาไปหน้า login', async ({ page }) => {
    const c = ctx();
    await page.goto(`/s/${c.shopA}/money`);
    await page.waitForURL('**/login');
    await expect(page.getByRole('button', { name: 'เข้าสู่ระบบ' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(c.shopAName);
    await evidence(page, 'ไม่ได้ login เปิดหน้าเงินร้านของร้าน A แล้วถูกพาไปหน้า login ไม่เห็นชื่อร้าน');
  });

  test('TC-005 | เน็ตหลุดตอนกดเข้าสู่ระบบต้องเห็นข้อความ และกดใหม่ได้', async ({ page, context }) => {
    const c = ctx();
    await page.goto('/login');
    await page.getByLabel('อีเมล', { exact: true }).fill(c.users.owner.email);
    await page.getByLabel('รหัสผ่าน').fill(password());
    await context.setOffline(true);
    await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
    await expect(alert(page)).toBeVisible();
    await expect(alert(page)).not.toBeEmpty();
    await expect(page.getByRole('button', { name: 'เข้าสู่ระบบ' })).toBeEnabled();
    await evidence(page, 'เน็ตหลุด เห็นข้อความ error ใต้ฟอร์ม และปุ่มเข้าสู่ระบบกดได้อีก');
    await context.setOffline(false);
    await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
    await page.waitForURL(`**/s/${c.shopA}`);
    await expect(nav(page)).toBeVisible();
    await evidence(page, 'เน็ตกลับมาแล้วกดใหม่ เข้าร้าน A ได้');
  });
});

test.describe('J-002 ออกจากระบบแล้วเปิด URL ร้านเดิมไม่ได้', () => {
  async function logout(page: import('@playwright/test').Page) {
    await page.getByRole('button', { name: 'เมนูผู้ใช้' }).click();
    await page.getByRole('button', { name: 'ออกจากระบบ' }).click();
    await page.waitForURL('**/login');
  }

  test('TC-006 | ออกจากระบบแล้วเปิด URL ร้านเดิมต้องกลับไปหน้า login', async ({ page }) => {
    const c = ctx();
    await login(page, c.users.owner.email);
    await page.waitForURL(`**/s/${c.shopA}`);
    await evidence(page, 'login แล้วอยู่ในร้าน A ก่อนออกจากระบบ');
    await logout(page);
    await page.goto(`/s/${c.shopA}`);
    await page.waitForURL('**/login');
    await expect(page.getByRole('button', { name: 'เข้าสู่ระบบ' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(c.shopAName);
    await evidence(page, 'ออกจากระบบแล้วเปิด URL ร้าน A ถูกพากลับหน้า login ไม่เห็นข้อมูลร้าน');
  });

  test('TC-007 | ออกจากระบบแล้วกด back ต้องไม่เห็นข้อมูลร้าน', async ({ page }) => {
    const c = ctx();
    await login(page, c.users.owner.email);
    await page.waitForURL(`**/s/${c.shopA}`);
    await nav(page).getByRole('link', { name: 'เงินร้าน' }).click();
    await page.waitForURL(`**/s/${c.shopA}/money`);
    await logout(page);
    await page.goBack();
    await page.waitForURL('**/login');
    await expect(page.locator('body')).not.toContainText(c.shopAName);
    await expect(nav(page)).toHaveCount(0);
    await evidence(page, 'ออกจากระบบแล้วกด back ยังอยู่หน้า login ไม่เห็นเมนูหรือข้อมูลร้าน');
  });

  test('TC-008 | เรียก API ร้านโดยไม่มี token ต้องได้ 401', async ({ page }) => {
    const c = ctx();
    const calls = [
      { call: 'GET /api/me', ...(await api(null, '/api/me')) },
      { call: `GET /api/state?shop=${c.shopA}`, ...(await api(null, `/api/state?shop=${c.shopA}`)) },
      { call: `GET /api/members?shop=${c.shopA}`, ...(await api(null, `/api/members?shop=${c.shopA}`)) },
      {
        call: 'POST /api/action (createRequest)',
        ...(await api(null, '/api/action', {
          method: 'POST',
          body: { shopId: c.shopA, type: 'addVendor', payload: { name: 'x' }, baseRevision: 0, idempotencyKey: crypto.randomUUID() },
        })),
      },
    ];
    for (const r of calls) expect(r.status, r.call).toBe(401);
    await showApiResults(page, 'ไม่มี token เรียก API ของร้าน A', calls.map((r) => ({ ...r, who: 'ไม่ได้ login' })));
    await expect(page.locator('td.s4')).toHaveCount(calls.length);
    await evidence(page, 'ทุก API ของร้าน A ตอบ 401 เมื่อไม่มี token');
  });
});

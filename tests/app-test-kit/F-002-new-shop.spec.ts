import { expect, test, type Page } from '@playwright/test';
import { evidence } from './_evidence';
import { adminCreateUser, alert, api, ctx, login, nav, signIn } from './_atk';

/** A brand-new account with no shop, logged in and parked on /new-shop. */
async function newUserOnNewShop(page: Page) {
  const email = `atk-new-${ctx().run}-${Date.now().toString(36)}@example.com`;
  await adminCreateUser(email);
  await login(page, email);
  await page.waitForURL('**/new-shop');
  await expect(page.getByRole('button', { name: 'สร้างร้าน' })).toBeVisible();
  return email;
}

const nameField = (page: Page) => page.getByLabel('ชื่อร้าน / สาขา');
const meField = (page: Page) => page.getByLabel(/^ชื่อของคุณ/);

test.describe('J-003 ผู้ใช้ใหม่ที่ยังไม่มีร้านสร้างร้านว่างแล้วเข้าร้านในบทบาทเจ้าของ', () => {
  test('TC-009 | ผู้ใช้ใหม่สร้างร้านว่างแล้วเข้าร้านในบทบาทเจ้าของ', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await newUserOnNewShop(page);
    const shop = `ATK ร้านใหม่ ${Date.now().toString(36)}`;
    await nameField(page).fill(shop);
    await meField(page).fill('สมชาย ทดสอบ');
    await evidence(page, 'ผู้ใช้ใหม่ถูกพามาหน้าสร้างร้าน กรอกชื่อร้านและชื่อตัวเองแล้ว');
    await page.getByRole('button', { name: 'สร้างร้าน' }).click();
    await page.waitForURL(/\/s\/[^/]+$/);
    await expect(page.getByRole('banner')).toContainText(shop);
    await page.getByRole('button', { name: 'เมนูผู้ใช้' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText('สมชาย ทดสอบ');
    await expect(sheet).toContainText('เจ้าของ');
    expect(errors).toEqual([]);
    await evidence(page, 'เข้าร้านใหม่แล้ว เมนูผู้ใช้แสดงชื่อ สมชาย ทดสอบ บทบาทเจ้าของ');
  });

  test('TC-010 | เว้นชื่อร้านว่างต้องสร้างร้านไม่ได้', async ({ page }) => {
    const email = await newUserOnNewShop(page);
    await meField(page).fill('ผู้ใช้ไม่กรอกชื่อร้าน');
    await page.getByRole('button', { name: 'สร้างร้าน' }).click();
    // browser "required" validation blocks submit
    expect(await nameField(page).evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
    await expect(page).toHaveURL(/\/new-shop$/);
    // whitespace-only name must also be rejected (by the server)
    await nameField(page).fill('   ');
    await page.getByRole('button', { name: 'สร้างร้าน' }).click();
    await expect(alert(page)).toBeVisible();
    await expect(page).toHaveURL(/\/new-shop$/);
    const me = await api(await signIn(email), '/api/me');
    expect(me.body.memberships).toEqual([]);
    await evidence(page, 'ชื่อร้านเป็นช่องว่าง เห็นข้อความแจ้ง ยังอยู่หน้าสร้างร้าน และไม่มีร้านถูกสร้าง');
  });

  test('TC-011 | ชื่อร้านภาษาไทยมีวรรณยุกต์ซ้อน + emoji แสดงถูกต้อง', async ({ page }) => {
    await newUserOnNewShop(page);
    const shop = `ร้านก๋วยเตี๋ยวเรือป้าน้ำผึ้ง 🍜🔥 กิ๊ฟฟ์ ${Date.now().toString(36)}`;
    await nameField(page).fill(shop);
    await meField(page).fill('ป้าน้ำผึ้ง 👩‍🍳');
    await page.getByRole('button', { name: 'สร้างร้าน' }).click();
    await page.waitForURL(/\/s\/[^/]+$/);
    await expect(page.getByRole('banner')).toContainText(shop);
    await page.getByRole('button', { name: 'เมนูผู้ใช้' }).click();
    await expect(page.getByRole('dialog')).toContainText('ป้าน้ำผึ้ง 👩‍🍳');
    await evidence(page, 'ชื่อร้านภาษาไทย+วรรณยุกต์+emoji และชื่อผู้ใช้ emoji แสดงครบที่หัวเว็บและเมนูผู้ใช้');
  });

  test('TC-012 | API สร้างร้านตอบ 500 ต้องเห็นข้อความและกดใหม่ได้', async ({ page }) => {
    await newUserOnNewShop(page);
    await page.route('**/api/shops', (r) =>
      r.request().method() === 'POST'
        ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'internal', message: 'ระบบขัดข้อง กรุณาลองใหม่' }) })
        : r.continue(),
    );
    const shop = `ATK ร้าน 500 ${Date.now().toString(36)}`;
    await nameField(page).fill(shop);
    await meField(page).fill('ผู้ทดสอบ 500');
    await page.getByRole('button', { name: 'สร้างร้าน' }).click();
    await expect(alert(page)).toContainText('ระบบขัดข้อง');
    await expect(page.getByRole('button', { name: 'สร้างร้าน' })).toBeEnabled();
    await evidence(page, 'API ตอบ 500 เห็นข้อความ ระบบขัดข้อง และปุ่มสร้างร้านกดได้อีก');
    await page.unroute('**/api/shops');
    await page.getByRole('button', { name: 'สร้างร้าน' }).click();
    await page.waitForURL(/\/s\/[^/]+$/);
    await expect(page.getByRole('banner')).toContainText(shop);
    await expect(nav(page)).toBeVisible();
    await evidence(page, 'ระบบกลับมาแล้วกดสร้างร้านอีกครั้ง เข้าร้านใหม่ได้');
  });

  test('TC-013 | ยังไม่ login เปิด /new-shop ต้องถูกพาไปหน้า login', async ({ page }) => {
    await page.goto('/new-shop');
    await page.waitForURL('**/login');
    await expect(page.getByRole('button', { name: 'สร้างร้าน' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'เข้าสู่ระบบ' })).toBeVisible();
    await evidence(page, 'ไม่ได้ login เปิด /new-shop ถูกพาไปหน้า login ไม่เห็นฟอร์มสร้างร้าน');
  });
});

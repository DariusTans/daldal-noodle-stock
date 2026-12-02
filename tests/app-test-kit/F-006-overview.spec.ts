import { expect, test } from '@playwright/test';
import { evidence } from './_evidence';
import { freshShop, loginAs, nav } from './_atk';

const CARDS = ['รอบเติมสต็อก', 'คำขอรออนุมัติ', 'ถึงกำหนดจ่าย', 'กองเงินร้าน'];

test.describe('J-007 ดูภาพรวมแล้วกดไปตรวจคำขอที่รออนุมัติ', () => {
  test('TC-028 | ภาพรวมแสดงการ์ด 4 ใบและกราฟ กดตรวจคำขอแล้วกรองรออนุมัติ', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const { shopId } = await freshShop('demo');
    await loginAs(page, 'ops', shopId);
    for (const t of CARDS) await expect(page.getByRole('heading', { name: t, exact: true })).toBeVisible();
    for (const id of ['chart-weekly', 'chart-stockout', 'chart-plan', 'chart-status'])
      await expect(page.getByTestId(id).getByTestId('bar').first()).toBeVisible();
    await evidence(page, 'หน้าภาพรวมร้านข้อมูลตัวอย่าง เห็นการ์ด 4 ใบและกราฟ 4 กราฟมีแท่งข้อมูล');
    await page.getByRole('link', { name: 'ตรวจคำขอ' }).click();
    await expect(page).toHaveURL(/\/money\?status=review/);
    await expect(page.getByRole('button', { name: 'รออนุมัติ' })).toHaveAttribute('aria-pressed', 'true');
    const rows = page.getByRole('row').filter({ has: page.getByRole('cell') });
    await expect(rows.first()).toBeVisible();
    for (const t of await rows.allInnerTexts()) expect(t).toContain('รออนุมัติ');
    expect(errors).toEqual([]);
    await evidence(page, 'กดตรวจคำขอแล้วมาหน้าคำขอจ่าย ตัวกรอง รออนุมัติ ถูกเลือก ทุกแถวเป็นสถานะรออนุมัติ');
  });

  test('TC-029 | ร้านว่างไม่มีข้อมูล หน้าภาพรวมยังแสดงได้ไม่พัง', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const { shopId, shopName } = await freshShop('blank');
    await loginAs(page, 'ops', shopId);
    await expect(page.getByRole('banner')).toContainText(shopName);
    for (const t of CARDS) await expect(page.getByRole('heading', { name: t, exact: true })).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/NaN|undefined|Infinity/);
    expect(errors).toEqual([]);
    await evidence(page, 'ร้านว่างเปิดหน้าภาพรวมได้ เห็นการ์ด 4 ใบ ไม่มี NaN/undefined และไม่มี error');
  });

  test('TC-030 | เปิด URL ร้านที่ไม่มีอยู่ต้องไม่ค้างและไม่แสดงข้อมูลร้านอื่น', async ({ page }) => {
    const { shopId } = await freshShop('demo');
    await loginAs(page, 'ops', shopId);
    const fake = '00000000-0000-4000-8000-000000000000';
    await page.goto(`/s/${fake}`);
    await page.waitForURL((u) => !u.pathname.includes(fake));
    await expect(page.getByText('เลือกร้าน').or(nav(page))).toBeVisible();
    await expect(page.locator('body')).not.toContainText('กำลังโหลด…');
    await evidence(page, 'เปิด URL ร้านที่ไม่มีอยู่ ถูกพาออกไปหน้าเลือกร้าน ไม่ค้างที่หน้าโหลด');
    await page.goto(`/s/not-a-uuid/money`);
    await page.waitForURL((u) => !u.pathname.includes('not-a-uuid'));
    await expect(page.getByText('เลือกร้าน').or(nav(page))).toBeVisible();
    await evidence(page, 'เปิด URL ร้านรูปแบบผิด /s/not-a-uuid/money ก็ถูกพาออกเช่นกัน');
  });
});

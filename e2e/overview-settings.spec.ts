import { expect, test } from '@playwright/test';

const nav = (page: import('@playwright/test').Page) =>
  page.getByRole('navigation', { name: 'เมนูหลัก' });

test('overview: 4 cards, charts with bars, review link filters', async ({ page }) => {
  await page.goto('/');
  for (const t of ['รอบเติมสต็อก', 'คำขอรออนุมัติ', 'ถึงกำหนดจ่าย', 'กองเงินร้าน'])
    await expect(page.getByRole('heading', { name: t, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /สร้างรอบวันนี้|เปิดรอบวันนี้/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'สต็อกและค่าใช้จ่าย' })).toBeVisible();
  for (const id of ['chart-weekly', 'chart-stockout', 'chart-plan', 'chart-status']) {
    await expect(page.getByTestId(id).getByTestId('bar').first()).toBeVisible();
  }
  for (const h of ['ยอดตามบิลซื้อ', 'สินค้าหมดบ่อยตอนปิดร้าน', 'แผนซื้อเทียบจำนวนซื้อจริง', 'จำนวนคำขอจ่ายแยกตามสถานะ'])
    await expect(page.getByRole('heading', { name: h })).toBeVisible();
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

  await page.getByRole('link', { name: 'ตรวจคำขอ' }).click();
  await expect(page).toHaveURL(/\/money\?status=review/);
  await expect(page.getByRole('button', { name: 'รออนุมัติ' })).toHaveAttribute('aria-pressed', 'true');
});

test('settings: edit goal → new round uses it; add vendor; reset demo', async ({ page }) => {
  await page.goto('/');
  await nav(page).getByRole('link', { name: 'ตั้งค่า' }).click();
  await expect(page.getByRole('tab', { name: 'สินค้าและหน่วย' })).toBeVisible();
  const row = page.getByRole('row').nth(1);
  const name = (await row.getByRole('cell').first().innerText()).trim();
  await row.getByRole('button', { name: 'แก้ไข' }).click();
  await page.getByLabel('เป้าหมายสต็อก').fill('77');
  await page.getByRole('button', { name: 'บันทึกการตั้งค่า' }).click();
  await expect(page.getByRole('row').filter({ hasText: name }).first()).toContainText('77');

  await page.getByRole('tab', { name: 'ร้านค้า' }).click();
  await page.getByRole('button', { name: 'เพิ่มร้าน' }).click();
  await page.getByLabel('ชื่อร้าน').fill('ร้านทดสอบใหม่');
  await page.getByRole('button', { name: 'บันทึกร้าน' }).click();
  await expect(page.getByText('ร้านทดสอบใหม่')).toBeVisible();

  await page.getByRole('tab', { name: 'ผู้ใช้' }).click();
  await expect(page.getByRole('button', { name: 'เชิญสมาชิก' })).toBeVisible();

  await nav(page).getByRole('link', { name: 'เติมสต็อก' }).click();
  await page.getByRole('button', { name: 'สร้างรอบเติมสต็อก' }).click();
  await page.getByLabel('วันที่เปิดร้าน').fill('2026-12-06');
  await page.getByRole('button', { name: 'สร้างรอบ', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles('docs/export_items.csv');
  await page.getByRole('button', { name: 'ยืนยันรับยอด' }).click();
  await expect(page.getByRole('row').filter({ hasText: name }).first()).toContainText('77');
  await page.getByRole('button', { name: /^ไปบันทึกของซื้อ/ }).click();
  await page.getByRole('button', { name: 'เพิ่มบิล' }).click();
  await expect(page.getByRole('dialog', { name: 'เพิ่มบิล' }).getByLabel('ร้านที่ซื้อ').locator('option', { hasText: 'ร้านทดสอบใหม่' })).toHaveCount(1);
  await page.keyboard.press('Escape');

  await nav(page).getByRole('link', { name: 'เงินร้าน' }).click();
  await expect(page.getByRole('row').nth(1)).toBeVisible();
  const count = await page.getByRole('row').count();
  await nav(page).getByRole('link', { name: 'ตั้งค่า' }).click();
  await page.getByRole('button', { name: 'คืนค่าตัวอย่าง' }).click();
  await page.getByRole('button', { name: 'คืนค่า', exact: true }).click();
  await nav(page).getByRole('link', { name: 'ตั้งค่า' }).click();
  await page.getByRole('tab', { name: 'ร้านค้า' }).click();
  await expect(page.getByText('ร้านทดสอบใหม่')).toHaveCount(0);
  await nav(page).getByRole('link', { name: 'เงินร้าน' }).click();
  await expect(page.getByRole('row')).toHaveCount(count);
});

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('restock round: create → POS → plan → purchase → opening → export', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'เมนูหลัก' });
  await nav.getByRole('link', { name: 'เติมสต็อก' }).click();
  await page.getByRole('button', { name: 'สร้างรอบเติมสต็อก' }).click();
  await page.getByLabel('วันที่เปิดร้าน').fill('2026-12-05');
  await page.getByRole('button', { name: 'สร้างรอบ', exact: true }).click();

  await expect(page.getByText('รับยอดคงเหลือหลังปิดร้าน')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles('docs/export_items.csv');
  await expect(page.getByRole('button', { name: 'ยืนยันรับยอด' })).toBeVisible();
  await page.getByRole('button', { name: 'ยืนยันรับยอด' }).click();

  await page.getByRole('button', { name: /^ซื้อ \d/ }).first().click();
  await page.getByLabel('จำนวนที่จะซื้อ').fill('5');
  await page.getByRole('button', { name: 'ใช้แผนนี้' }).click();
  await page.getByRole('button', { name: 'บันทึกแผน' }).click();
  await page.getByRole('button', { name: 'ลำดับร้านแนะนำ' }).click();
  await page.keyboard.press('Escape');

  const check = page.getByRole('checkbox').first();
  await check.click();
  await expect(check).toBeChecked();
  await page.reload();
  await page.getByRole('tab', { name: '1 แผนซื้อ' }).click();
  await expect(page.getByRole('checkbox').first()).toBeChecked();

  await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
  await expect(page.getByRole('button', { name: 'ตรวจยอดเปิดร้าน' })).toBeDisabled();
  await page.getByRole('button', { name: 'เพิ่มบิล' }).click();
  const form = page.getByRole('dialog', { name: 'เพิ่มบิล' });
  await expect(form.getByRole('button', { name: 'ยืนยันข้อมูลบิล' })).toBeDisabled();
  await form.getByLabel(/^จำนวน/).fill('3');
  await form.getByLabel('ยอดเงิน (บาท)').fill('150');
  await form.getByLabel('แนบหลักฐาน').setInputFiles('e2e/fixtures/bill.png');
  await form.getByRole('button', { name: 'ยืนยันข้อมูลบิล' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('heading', { name: 'บิลทั้งหมด (1)' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'รายการในบิล' }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'กระทบยอดรายสินค้า' })).toBeVisible();

  await page.getByRole('button', { name: 'ตรวจยอดเปิดร้าน' }).click();
  await page.getByRole('button', { name: 'ปรับยอด' }).first().click();
  await page.getByLabel('ยอดที่ตรวจแล้ว').fill('7');
  await page.getByLabel('เหตุผล').fill('นับของจริงแล้ว');
  await page.getByRole('button', { name: 'บันทึกยอด' }).click();
  await page.getByRole('button', { name: 'บันทึกยอดเปิดร้าน' }).click();

  const row = page.getByRole('row').filter({ hasText: 'พร้อมส่งออก' }).first();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'ส่งออก CSV' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'ดาวน์โหลด CSV' }).click(),
  ]);
  expect(dl.suggestedFilename()).toBe('daldal-opening-stock-2026-12-05.csv');
  const bytes = readFileSync((await dl.path())!);
  expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
  const text = bytes.toString('utf8');
  const header = readFileSync('docs/import_items_template.csv', 'utf8').split(/\r?\n/)[0];
  const lines = text.split('\r\n');
  expect(lines[0]).toBe(header);
  expect(lines.length).toBeGreaterThan(2);
  expect(lines.some((l) => l.includes('\n'))).toBe(false);
  await expect(page.getByRole('row').filter({ hasText: 'ส่งออกแล้ว' }).first()).toBeVisible();
});

import { expect, test } from '@playwright/test';
import { demoWorking } from './helpers';

test('payment request: create → return → edit → resubmit → approve → pay; negative warning', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'เมนูหลัก' });
  await nav.getByRole('link', { name: 'เงินร้าน' }).click();
  await page.getByRole('tab', { name: 'กองเงิน' }).click();
  const card = page.getByTestId('fund-working');
  await expect(card).toContainText(demoWorking());
  await page.getByRole('tab', { name: 'คำขอจ่าย' }).click();

  const create = async (title: string, amount: string) => {
    await page.getByRole('button', { name: 'สร้างคำขอจ่าย' }).click();
    await page.getByLabel('รายการที่จะจ่าย').fill(title);
    await page.getByLabel('ผู้รับเงิน / ร้านค้า').fill('ร้านทดสอบ');
    await page.getByLabel('จำนวนเงิน (บาท)').fill(amount);
    await page.getByLabel('กำหนดจ่าย').fill('2026-12-10');
    await page.getByRole('button', { name: 'ส่งพิจารณา' }).click();
  };
  await create('ค่าน้ำแข็งทดสอบ', '100');
  const row = page.getByRole('row').filter({ hasText: 'ค่าน้ำแข็งทดสอบ' });
  await expect(row).toContainText('รออนุมัติ');
  await row.getByRole('button', { name: 'เปิดรายการ' }).click();
  await expect(page.getByText('ผู้ทำต่อ')).toBeVisible();
  await expect(page.getByText('ผู้อนุมัติพิจารณาคำขอ')).toBeVisible();

  await page.getByRole('button', { name: 'ส่งกลับแก้ไข' }).click();
  await page.getByLabel('เหตุผล').fill('ยอดไม่ตรงบิล');
  await page.getByRole('button', { name: 'ส่งกลับ', exact: true }).click();
  await expect(page.getByText('ผู้ขอจ่ายแก้ไขแล้วส่งพิจารณาใหม่')).toBeVisible();
  await page.getByRole('button', { name: 'แก้ไขคำขอ' }).click();
  await page.getByLabel('จำนวนเงิน (บาท)').fill('120');
  await page.getByRole('button', { name: 'ส่งพิจารณา' }).click();
  await expect(page.getByText('ผู้อนุมัติพิจารณาคำขอ')).toBeVisible();

  await page.getByRole('button', { name: 'อนุมัติคำขอ' }).click();
  await page.getByRole('button', { name: 'ยืนยันอนุมัติ' }).click();
  await expect(page.getByText('ผู้จ่ายเงินบันทึกจ่ายและแนบหลักฐาน')).toBeVisible();
  await page.getByRole('button', { name: 'บันทึกจ่าย' }).click();
  await page.getByLabel('จ่ายจากกอง').selectOption("working");
  await page.getByLabel('แนบหลักฐานจ่าย').setInputFiles('e2e/fixtures/bill.png');
  await page.getByRole('button', { name: 'ยืนยันบันทึกจ่าย' }).click();
  await expect(page.getByText('เสร็จสิ้น')).toBeVisible();
  await expect(page.getByText('ประวัติรายการ')).toBeVisible();

  await page.getByRole('link', { name: 'เงินร้าน' }).first().click();
  await page.getByRole('tab', { name: 'กองเงิน' }).click();
  await expect(page.getByTestId('fund-working')).toContainText(demoWorking(120));
  await expect(page.getByText('ประวัติเงินเข้าออก')).toBeVisible();

  await page.getByRole('tab', { name: 'คำขอจ่าย' }).click();
  await create('ของแพงทดสอบ', '99999');
  await page.getByRole('row').filter({ hasText: 'ของแพงทดสอบ' }).getByRole('button', { name: 'เปิดรายการ' }).click();
  await page.getByRole('button', { name: 'อนุมัติคำขอ' }).click();
  await page.getByRole('button', { name: 'ยืนยันอนุมัติ' }).click();
  await page.getByRole('button', { name: 'บันทึกจ่าย' }).click();
  await expect(page.getByText('ยอดกองเงินจะติดลบ')).toBeVisible();

  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
});

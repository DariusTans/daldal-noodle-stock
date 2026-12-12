import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { createRoundWithPos, expectNoOverflow, nav } from './helpers';

const DATE = '2026-12-07';

test('full journey: overview → round → purchase → export → request → pay → settings', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /สร้างรอบวันนี้|เปิดรอบวันนี้/ })).toBeVisible();

  await createRoundWithPos(page, DATE);
  await page.getByRole('button', { name: /^ซื้อ \d/ }).first().click();
  await page.getByLabel('จำนวนที่จะซื้อ').fill('4');
  await page.getByRole('button', { name: 'ใช้แผนนี้' }).click();
  await page.getByRole('button', { name: 'บันทึกแผน' }).click();
  const check = page.getByRole('checkbox').first();
  await check.click();
  await expect(check).toBeChecked();

  await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
  await page.getByRole('button', { name: 'เพิ่มบิล' }).click();
  const form = page.getByRole('dialog', { name: 'เพิ่มบิล' });
  await form.getByLabel(/^จำนวน/).fill('3');
  await form.getByLabel('ยอดเงิน (บาท)').fill('150');
  // this journey pays the bill through a payment request, not from a fund at save time
  await form.getByLabel('จ่ายจากกองเงิน').selectOption('');
  await form.getByLabel('แนบหลักฐาน').setInputFiles('e2e/fixtures/bill.png');
  await form.getByRole('button', { name: 'ยืนยันข้อมูลบิล' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('heading', { name: 'บิลทั้งหมด (1)' })).toBeVisible();

  await page.getByRole('button', { name: 'ตรวจยอดเปิดร้าน' }).click();
  await page.getByRole('button', { name: 'บันทึกยอดเปิดร้าน' }).click();
  const row = page.getByRole('row').filter({ hasText: 'พร้อมส่งออก' }).first();
  await row.getByRole('button', { name: 'ส่งออก CSV' }).click();
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'ดาวน์โหลด CSV' }).click(),
  ]);
  expect(dl.suggestedFilename()).toBe(`daldal-opening-stock-${DATE}.csv`);
  const bytes = readFileSync((await dl.path())!);
  expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);

  // request from the bill
  await page.getByRole('row').filter({ hasText: 'ส่งออกแล้ว' }).first().getByRole('button', { name: 'ดูรายละเอียด' }).click();
  await page.getByRole('tab', { name: '2 บันทึกของซื้อ' }).click();
  // the first bill is selected already; its request covers the whole bill
  await page.getByRole('button', { name: 'สร้างคำขอจ่าย' }).click();
  const baht = Number(await page.getByLabel('จำนวนเงิน (บาท)').inputValue());
  const title = await page.getByLabel('รายการที่จะจ่าย').inputValue();
  expect(baht).toBeGreaterThan(0);
  if (!(await page.getByLabel('กำหนดจ่าย').inputValue())) await page.getByLabel('กำหนดจ่าย').fill(DATE);
  await page.getByRole('button', { name: 'ส่งพิจารณา' }).click();

  await nav(page).getByRole('link', { name: 'เงินร้าน' }).click();
  await page.getByRole('tab', { name: 'กองเงิน' }).click();
  await expect(page.getByTestId('fund-working')).toContainText('2,450.00');
  await page.getByRole('tab', { name: 'คำขอจ่าย' }).click();
  await page.getByRole('row').filter({ hasText: title }).filter({ hasText: 'รออนุมัติ' }).first().getByRole('button', { name: 'เปิดรายการ' }).click();
  await page.getByRole('button', { name: 'อนุมัติคำขอ' }).click();
  await page.getByRole('button', { name: 'ยืนยันอนุมัติ' }).click();
  await page.getByRole('button', { name: 'บันทึกจ่าย' }).click();
  await page.getByLabel('จ่ายจากกอง').selectOption('working');
  await page.getByLabel('แนบหลักฐานจ่าย').setInputFiles('e2e/fixtures/bill.png');
  await page.getByRole('button', { name: 'ยืนยันบันทึกจ่าย' }).click();
  await expect(page.getByText('เสร็จสิ้น')).toBeVisible();

  await nav(page).getByRole('link', { name: 'เงินร้าน' }).click();
  await page.getByRole('tab', { name: 'กองเงิน' }).click();
  await expect(page.getByTestId('fund-working')).toContainText((2450 - baht).toLocaleString('en-US', { minimumFractionDigits: 2 }));
  await nav(page).getByRole('link', { name: 'ภาพรวม' }).click();
  await expect(page.getByRole('heading', { name: 'กองเงินร้าน', exact: true })).toBeVisible();
  await expectNoOverflow(page);

  await nav(page).getByRole('link', { name: 'ตั้งค่า' }).click();
  await page.getByRole('row').nth(1).getByRole('button', { name: 'แก้ไข' }).click();
  await page.getByLabel('เป้าหมายสต็อก').fill('55');
  await page.getByRole('button', { name: 'บันทึกการตั้งค่า' }).click();
  await expect(page.getByRole('row').nth(1)).toContainText('55');
});

test('two tabs: second payment gets a conflict, fund deducted once', async ({ context }) => {
  const a = await context.newPage();
  await a.goto('/');
  await nav(a).getByRole('link', { name: 'เงินร้าน' }).click();
  await a.getByRole('tab', { name: 'คำขอจ่าย' }).click();
  await a.getByRole('button', { name: 'สร้างคำขอจ่าย' }).click();
  await a.getByLabel('รายการที่จะจ่าย').fill('ค่าสองแท็บ');
  await a.getByLabel('ผู้รับเงิน / ร้านค้า').fill('ร้านทดสอบ');
  await a.getByLabel('จำนวนเงิน (บาท)').fill('100');
  await a.getByLabel('กำหนดจ่าย').fill('2026-12-10');
  await a.getByRole('button', { name: 'ส่งพิจารณา' }).click();
  await a.getByRole('row').filter({ hasText: 'ค่าสองแท็บ' }).getByRole('button', { name: 'เปิดรายการ' }).click();
  await a.getByRole('button', { name: 'อนุมัติคำขอ' }).click();
  await a.getByRole('button', { name: 'ยืนยันอนุมัติ' }).click();
  await expect(a.getByRole('button', { name: 'บันทึกจ่าย' })).toBeVisible();

  const b = await context.newPage();
  await b.goto(a.url());
  await expect(b.getByRole('button', { name: 'บันทึกจ่าย' })).toBeVisible();

  const pay = async (p: typeof a) => {
    await p.getByRole('button', { name: 'บันทึกจ่าย' }).click();
    await p.getByLabel('แนบหลักฐานจ่าย').setInputFiles('e2e/fixtures/bill.png');
    await p.getByRole('button', { name: 'ยืนยันบันทึกจ่าย' }).click();
  };
  await pay(a);
  await expect(a.getByText('เสร็จสิ้น')).toBeVisible();
  await pay(b);
  await expect(b.getByText(/ข้อมูลเปลี่ยน/).first()).toBeVisible();
  await b.reload();
  await expect(b.getByText('เสร็จสิ้น')).toBeVisible();
  await nav(b).getByRole('link', { name: 'เงินร้าน' }).click();
  await b.getByRole('tab', { name: 'กองเงิน' }).click();
  await expect(b.getByTestId('fund-working')).toContainText('2,350.00');
});

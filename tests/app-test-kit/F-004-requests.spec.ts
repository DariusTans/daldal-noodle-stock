import { expect, test, type Page } from '@playwright/test';
import { evidence } from './_evidence';
import { alert, BILL, freshShop, loginAs, nav, toast } from './_atk';
import { demoShop } from '../../src/domain/demo';

/** Demo working-fund balance in baht minus `spent`, as the funds card shows it. */
const demoWorking = (spent = 0) =>
  (demoShop().funds.find((f) => f.id === 'working')!.balance / 100 - spent).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function openMoney(page: Page) {
  const { shopId } = await freshShop('demo');
  await loginAs(page, 'ops', shopId);
  await nav(page).getByRole('link', { name: 'เงินร้าน' }).click();
  await expect(page.getByRole('button', { name: 'สร้างคำขอจ่าย' })).toBeVisible();
  return shopId;
}

async function fillRequest(page: Page, f: { title?: string; payee?: string; amount?: string; due?: string }) {
  await page.getByRole('button', { name: 'สร้างคำขอจ่าย' }).click();
  if (f.title !== undefined) await page.getByLabel('รายการที่จะจ่าย').fill(f.title);
  if (f.payee !== undefined) await page.getByLabel('ผู้รับเงิน / ร้านค้า').fill(f.payee);
  if (f.amount !== undefined) await page.getByLabel('จำนวนเงิน (บาท)').fill(f.amount);
  await page.getByLabel('กำหนดจ่าย').fill(f.due ?? '2026-12-20');
}

const rowOf = (page: Page, title: string) => page.getByRole('row').filter({ hasText: title });

test.describe('J-005 สร้างคำขอจ่าย → อนุมัติ → บันทึกจ่ายพร้อมหลักฐาน แล้วกองเงินลดลงตรงยอด', () => {
  test('TC-019 | สร้างคำขอ อนุมัติ บันทึกจ่าย แล้วกองเงินหมุนลดลงตรงยอด', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openMoney(page);
    await page.getByRole('tab', { name: 'กองเงิน' }).click();
    await expect(page.getByTestId('fund-working')).toContainText(demoWorking());
    await page.getByRole('tab', { name: 'คำขอจ่าย' }).click();

    const title = `ค่าน้ำแข็ง ATK ${Date.now().toString(36)}`;
    await fillRequest(page, { title, payee: 'ร้านน้ำแข็งเจ๊หมวย', amount: '123.45' });
    await page.getByRole('button', { name: 'ส่งพิจารณา' }).click();
    await toast(page, 'ส่งคำขอให้พิจารณาแล้ว');
    await expect(rowOf(page, title)).toContainText('รออนุมัติ');
    await evidence(page, `สร้างคำขอ "${title}" 123.45 บาท แล้วเห็นในตารางสถานะ รออนุมัติ`);

    await rowOf(page, title).getByRole('button', { name: 'เปิดรายการ' }).click();
    await page.getByRole('button', { name: 'อนุมัติคำขอ' }).click();
    await page.getByRole('button', { name: 'ยืนยันอนุมัติ' }).click();
    await expect(page.getByRole('button', { name: 'บันทึกจ่าย' })).toBeVisible();
    await page.getByRole('button', { name: 'บันทึกจ่าย' }).click();
    await page.getByLabel('จ่ายจากกอง').selectOption('working');
    await page.getByLabel('แนบหลักฐานจ่าย').setInputFiles(BILL);
    await page.getByRole('button', { name: 'ยืนยันบันทึกจ่าย' }).click();
    await expect(page.getByText('จ่ายแล้ว', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('เสร็จสิ้น')).toBeVisible();
    await expect(page.getByText('bill.png')).toBeVisible();
    await evidence(page, 'บันทึกจ่ายแล้ว คำขอสถานะ จ่ายแล้ว ผู้ทำต่อ เสร็จสิ้น เห็นหลักฐาน bill.png');
    await page.getByRole('button', { name: 'ปิด', exact: true }).click();

    await nav(page).getByRole('link', { name: 'เงินร้าน' }).click();
    await page.getByRole('tab', { name: 'กองเงิน' }).click();
    await expect(page.getByTestId('fund-working')).toContainText(demoWorking(123.45));
    expect(errors).toEqual([]);
    await evidence(page, `กองเงินหมุนลดจาก ${demoWorking()} เหลือ ${demoWorking(123.45)} บาท (ลดลง 123.45 ตรงยอดจ่าย)`);
  });

  test('TC-020 | ยอดเงิน 0 หรือไม่กรอกชื่อรายการต้องเห็นข้อความเตือน', async ({ page }) => {
    await openMoney(page);
    await fillRequest(page, { payee: 'ร้านทดสอบ', amount: '50' });
    await page.getByRole('button', { name: 'ส่งพิจารณา' }).click();
    await expect(alert(page)).toContainText('ต้องระบุชื่อรายการ');
    await evidence(page, 'ไม่กรอกชื่อรายการ เห็นข้อความ ต้องระบุชื่อรายการ');
    const title = `ยอดศูนย์ ATK ${Date.now().toString(36)}`;
    await page.getByLabel('รายการที่จะจ่าย').fill(title);
    await page.getByLabel('จำนวนเงิน (บาท)').fill('0');
    await page.getByRole('button', { name: 'ส่งพิจารณา' }).click();
    await expect(alert(page)).toContainText('ยอดเงินต้องมากกว่า 0');
    await page.getByLabel('จำนวนเงิน (บาท)').fill('-20');
    await page.getByRole('button', { name: 'ส่งพิจารณา' }).click();
    await expect(alert(page)).toContainText('ยอดเงินต้องมากกว่า 0');
    await evidence(page, 'ยอดเงิน -20 เห็นข้อความ ยอดเงินต้องมากกว่า 0 ในฟอร์ม');
    await page.keyboard.press('Escape');
    await expect(rowOf(page, title)).toHaveCount(0);
    await evidence(page, 'ปิดฟอร์มแล้ว ไม่มีคำขอที่ไม่ถูกต้องเพิ่มเข้าตาราง');
  });

  test('TC-021 | กดส่งพิจารณา 2 ครั้งเร็วๆ ต้องได้คำขอเดียว', async ({ page }) => {
    await openMoney(page);
    const title = `กดซ้ำ ATK ${Date.now().toString(36)}`;
    await fillRequest(page, { title, payee: 'ร้านทดสอบ', amount: '10' });
    await page.getByRole('button', { name: 'ส่งพิจารณา' }).dblclick();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rowOf(page, title).first()).toBeVisible();
    await page.reload();
    await expect(rowOf(page, title).first()).toBeVisible();
    await expect(rowOf(page, title)).toHaveCount(1);
    await evidence(page, `ดับเบิลคลิกส่งพิจารณา หลังรีเฟรชมีคำขอ "${title}" แถวเดียว`);
  });

  test('TC-022 | ใส่ <script> ในชื่อรายการต้องแสดงเป็นข้อความ ไม่รันโค้ด', async ({ page }) => {
    await openMoney(page);
    const tag = Date.now().toString(36);
    const title = `<img src=x onerror="window.__atk_xss=1"><script>window.__atk_xss=2</script> ${tag}`;
    await fillRequest(page, { title, payee: '<b>ร้าน</b>', amount: '5' });
    await page.getByRole('button', { name: 'ส่งพิจารณา' }).click();
    await expect(rowOf(page, tag)).toContainText('<script>window.__atk_xss=2</script>');
    await rowOf(page, tag).getByRole('button', { name: 'เปิดรายการ' }).click();
    await expect(page.getByRole('dialog').getByText('<b>ร้าน</b>')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __atk_xss?: number }).__atk_xss)).toBeUndefined();
    expect(await page.locator('main img[src="x"], main script').count()).toBe(0);
    await evidence(page, 'ชื่อรายการที่มี <img onerror> และ <script> แสดงเป็นตัวอักษรในหน้ารายละเอียด ไม่รันโค้ด');
  });

  test('TC-023 | API ตอบ 500 ตอนอนุมัติต้องเห็นข้อความและสถานะยังรออนุมัติ', async ({ page }) => {
    await openMoney(page);
    const title = `อนุมัติ500 ATK ${Date.now().toString(36)}`;
    await fillRequest(page, { title, payee: 'ร้านทดสอบ', amount: '20' });
    await page.getByRole('button', { name: 'ส่งพิจารณา' }).click();
    await rowOf(page, title).getByRole('button', { name: 'เปิดรายการ' }).click();
    await page.route('**/api/action', (r) =>
      r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'internal', message: 'ระบบขัดข้อง กรุณาลองใหม่' }) }),
    );
    await page.getByRole('button', { name: 'อนุมัติคำขอ' }).click();
    await page.getByRole('button', { name: 'ยืนยันอนุมัติ' }).click();
    await expect(alert(page)).toContainText('ระบบขัดข้อง');
    await expect(page.getByRole('button', { name: 'ยืนยันอนุมัติ' })).toBeEnabled();
    await evidence(page, 'API ตอบ 500 ตอนยืนยันอนุมัติ เห็นข้อความ ระบบขัดข้อง และปุ่มยังกดได้');
    await page.unroute('**/api/action');
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByRole('dialog').getByText('รออนุมัติ', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'อนุมัติคำขอ' })).toBeVisible();
    await evidence(page, 'รีเฟรชแล้วคำขอยังสถานะ รออนุมัติ ไม่ถูกเปลี่ยนครึ่งๆ กลางๆ');
  });
});

import { expect, test, type Page } from '@playwright/test';
import { evidence } from './_evidence';
import { alert, freshShop, loginAs, toast } from './_atk';

async function openFunds(page: Page, shopId?: string) {
  const id = shopId ?? (await freshShop('demo')).shopId;
  if (!shopId) await loginAs(page, 'ops', id);
  await page.goto(`/s/${id}/money/funds`);
  await expect(page.getByTestId('fund-working')).toBeVisible();
  return id;
}

async function adjust(page: Page, balance: string, reason: string) {
  await page.getByTestId('fund-working').getByRole('button', { name: 'เพิ่มรายการ' }).click();
  await page.getByRole('button', { name: 'ปรับยอดจากการนับเงินจริง' }).click();
  await page.getByLabel('ยอดคงเหลือใหม่ (บาท)').fill(balance);
  await page.getByLabel('เหตุผลที่ปรับ').fill(reason);
}

/** Working fund balance as shown, e.g. "2,450.00" (demo balances move with the sample data). */
async function workingBalance(page: Page) {
  const text = (await page.getByTestId('fund-working').textContent()) ?? '';
  return text.match(/-?[\d,]+\.\d{2}/)![0];
}
const bahtValue = (s: string) => Number(s.replace(/,/g, ''));
const bahtText = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const history = (page: Page) =>
  page.getByRole('row').filter({ has: page.getByRole('cell') });

test.describe('J-006 ปรับยอดกองเงินพร้อมเหตุผลแล้วเห็นในประวัติ', () => {
  test('TC-024 | ปรับยอดกองเงินหมุนพร้อมเหตุผลแล้วเห็นในประวัติ', async ({ page }) => {
    await openFunds(page);
    const before = await workingBalance(page);
    const reason = `นับเงินสดจริงตอนปิดร้าน ${Date.now().toString(36)}`;
    await adjust(page, '2500.50', reason);
    await evidence(page, 'เปิดหน้าต่างปรับยอดกองเงินหมุน กรอกยอดใหม่ 2500.50 และเหตุผลแล้ว');
    await page.getByRole('button', { name: 'บันทึกยอด' }).click();
    await toast(page, 'บันทึกยอดกองเงินแล้ว');
    await expect(page.getByTestId('fund-working')).toContainText('2,500.50');
    const row = history(page).filter({ hasText: reason });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(before);
    await expect(row).toContainText('2,500.50');
    await expect(row).toContainText('ผู้ทดสอบ ATK');
    await evidence(page, `การ์ดกองเงินหมุนเป็น 2,500.50 และประวัติแสดง ${before} → 2,500.50 พร้อมเหตุผลและชื่อผู้ทำ`);
  });

  test('TC-025 | ไม่ใส่เหตุผลต้องปรับยอดไม่ได้', async ({ page }) => {
    await openFunds(page);
    const before = await workingBalance(page);
    await adjust(page, '9999', '   ');
    await page.getByRole('button', { name: 'บันทึกยอด' }).click();
    await expect(alert(page)).toContainText('ต้องระบุเหตุผลที่ปรับยอด');
    await evidence(page, 'เหตุผลเป็นช่องว่าง เห็นข้อความ ต้องระบุเหตุผลที่ปรับยอด');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('fund-working')).toContainText(before);
    await expect(history(page).filter({ hasText: '9,999.00' })).toHaveCount(0);
    await evidence(page, `ปิดหน้าต่างแล้ว ยอดกองเงินหมุนยังเป็น ${before} ไม่มีประวัติ 9,999.00`);
  });

  test('TC-026 | ยอดเปลี่ยนจากอีกแท็บระหว่างปรับยอดต้องเห็นข้อความให้เปิดใหม่', async ({ page, context }) => {
    const id = await openFunds(page);
    await adjust(page, '2600', 'แท็บ A ปรับยอด');
    const b = await context.newPage();
    await openFunds(b, id);
    await adjust(b, '3000', 'แท็บ B ปรับยอดก่อน');
    await b.getByRole('button', { name: 'บันทึกยอด' }).click();
    await expect(b.getByTestId('fund-working')).toContainText('3,000.00');
    await page.getByRole('button', { name: 'บันทึกยอด' }).click();
    await expect(alert(page)).toContainText(/ข้อมูลเปลี่ยน|ยอดกองเงินเปลี่ยนไปแล้ว/);
    await evidence(page, 'แท็บ A กดบันทึกหลังแท็บ B ปรับยอดไปแล้ว เห็นข้อความว่าข้อมูลเปลี่ยน');
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByTestId('fund-working')).toContainText('3,000.00');
    await expect(history(page).filter({ hasText: 'แท็บ A ปรับยอด' })).toHaveCount(0);
    await evidence(page, 'รีเฟรชแล้วยอดเป็น 3,000.00 ของแท็บ B ยอด 2,600 ของแท็บ A ไม่ทับ');
  });

  test('TC-027 | เน็ตหลุดตอนบันทึกยอดต้องเห็นข้อความและยอดไม่เปลี่ยน', async ({ page, context }) => {
    await openFunds(page);
    const before = await workingBalance(page);
    await adjust(page, '1000', 'ทดสอบเน็ตหลุด');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'บันทึกยอด' }).click();
    await expect(alert(page)).toContainText('เชื่อมต่อระบบไม่ได้');
    await evidence(page, 'เน็ตหลุดตอนกดบันทึกยอด เห็นข้อความ เชื่อมต่อระบบไม่ได้ หน้าต่างยังเปิดอยู่');
    await context.setOffline(false);
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByTestId('fund-working')).toContainText(before);
    await expect(history(page).filter({ hasText: 'ทดสอบเน็ตหลุด' })).toHaveCount(0);
    await evidence(page, `เน็ตกลับมาแล้วรีเฟรช ยอดกองเงินหมุนยังเป็น ${before} ไม่มีประวัติจากการกดตอนเน็ตหลุด`);
  });
});

test.describe('J-006b เพิ่มรายการเงินเข้าออกพร้อมประเภท', () => {
  test('TC-077 | เพิ่มรายการรับเงินหน้าร้านแล้วยอดกองเพิ่มและประวัติขึ้นแท็ก', async ({ page }) => {
    await openFunds(page);
    const before = bahtValue(await workingBalance(page));
    const note = `ยอดขายเย็นนี้ ${Date.now().toString(36)}`;
    await page.getByTestId('fund-working').getByRole('button', { name: 'เพิ่มรายการ' }).click();
    await page.getByRole('radiogroup', { name: 'ประเภท' }).getByRole('radio', { name: 'รับเงินหน้าร้าน' }).click();
    await page.getByLabel('จำนวนเงิน (บาท)').fill('1600');
    await page.getByLabel('หมายเหตุ').fill(note);
    await expect(page.getByText(`ยอดหลังบันทึก ${bahtText(before + 1600)} บาท`)).toBeVisible();
    await evidence(page, 'หน้าต่างเพิ่มรายการ เลือกรับเงินหน้าร้าน 1,600 บาท เห็นยอดหลังบันทึก');
    await page.getByRole('button', { name: 'บันทึกรายการ' }).click();
    await toast(page, 'บันทึกรายการแล้ว');
    await expect(page.getByTestId('fund-working')).toContainText(bahtText(before + 1600));
    const row = history(page).filter({ hasText: note });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('รับเงินหน้าร้าน');
    await evidence(page, 'ยอดกองเงินหมุนเพิ่ม 1,600 และประวัติแถวใหม่มีแท็ก รับเงินหน้าร้าน');
  });

  test('TC-077b | จำนวนเงินเป็น 0 บันทึกไม่ได้', async ({ page }) => {
    await openFunds(page);
    const before = await workingBalance(page);
    await page.getByTestId('fund-working').getByRole('button', { name: 'เพิ่มรายการ' }).click();
    await page.getByLabel('จำนวนเงิน (บาท)').fill('0');
    await page.getByRole('button', { name: 'บันทึกรายการ' }).click();
    await expect(alert(page)).toContainText('กรอกจำนวนเงินมากกว่า 0');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('fund-working')).toContainText(before);
  });
});

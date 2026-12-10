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
  await page.getByTestId('fund-working').getByRole('button', { name: 'ดูและปรับยอด' }).click();
  await page.getByLabel('ยอดคงเหลือใหม่ (บาท)').fill(balance);
  await page.getByLabel('เหตุผลที่ปรับ').fill(reason);
}

const history = (page: Page) =>
  page.getByRole('row').filter({ has: page.getByRole('cell') });

test.describe('J-006 ปรับยอดกองเงินพร้อมเหตุผลแล้วเห็นในประวัติ', () => {
  test('TC-024 | ปรับยอดกองเงินหมุนพร้อมเหตุผลแล้วเห็นในประวัติ', async ({ page }) => {
    await openFunds(page);
    await expect(page.getByTestId('fund-working')).toContainText('2,450.00');
    const reason = `นับเงินสดจริงตอนปิดร้าน ${Date.now().toString(36)}`;
    await adjust(page, '2500.50', reason);
    await evidence(page, 'เปิดหน้าต่างปรับยอดกองเงินหมุน กรอกยอดใหม่ 2500.50 และเหตุผลแล้ว');
    await page.getByRole('button', { name: 'บันทึกยอด' }).click();
    await toast(page, 'บันทึกยอดกองเงินแล้ว');
    await expect(page.getByTestId('fund-working')).toContainText('2,500.50');
    const row = history(page).filter({ hasText: reason });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('2,450.00');
    await expect(row).toContainText('2,500.50');
    await expect(row).toContainText('ผู้ทดสอบ ATK');
    await evidence(page, 'การ์ดกองเงินหมุนเป็น 2,500.50 และประวัติแสดง 2,450.00 → 2,500.50 พร้อมเหตุผลและชื่อผู้ทำ');
  });

  test('TC-025 | ไม่ใส่เหตุผลต้องปรับยอดไม่ได้', async ({ page }) => {
    await openFunds(page);
    await adjust(page, '9999', '   ');
    await page.getByRole('button', { name: 'บันทึกยอด' }).click();
    await expect(alert(page)).toContainText('ต้องระบุเหตุผลที่ปรับยอด');
    await evidence(page, 'เหตุผลเป็นช่องว่าง เห็นข้อความ ต้องระบุเหตุผลที่ปรับยอด');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('fund-working')).toContainText('2,450.00');
    await expect(history(page).filter({ hasText: '9,999.00' })).toHaveCount(0);
    await evidence(page, 'ปิดหน้าต่างแล้ว ยอดกองเงินหมุนยังเป็น 2,450.00 ไม่มีประวัติ 9,999.00');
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
    await adjust(page, '1000', 'ทดสอบเน็ตหลุด');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'บันทึกยอด' }).click();
    await expect(alert(page)).toContainText('เชื่อมต่อระบบไม่ได้');
    await evidence(page, 'เน็ตหลุดตอนกดบันทึกยอด เห็นข้อความ เชื่อมต่อระบบไม่ได้ หน้าต่างยังเปิดอยู่');
    await context.setOffline(false);
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByTestId('fund-working')).toContainText('2,450.00');
    await expect(history(page).filter({ hasText: 'ทดสอบเน็ตหลุด' })).toHaveCount(0);
    await evidence(page, 'เน็ตกลับมาแล้วรีเฟรช ยอดกองเงินหมุนยังเป็น 2,450.00 ไม่มีประวัติจากการกดตอนเน็ตหลุด');
  });
});

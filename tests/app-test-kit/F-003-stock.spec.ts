import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { evidence } from './_evidence';
import { alert, BILL, freshShop, loginAs, nav, POS_FILE, toast, uniqueDate } from './_atk';

async function openStock(page: Page) {
  const { shopId } = await freshShop('demo');
  await loginAs(page, 'ops', shopId);
  await nav(page).getByRole('link', { name: 'เติมสต็อก' }).click();
  await expect(page.getByRole('heading', { name: 'เติมสต็อก' })).toBeVisible();
  return shopId;
}

async function createRound(page: Page, date: string) {
  await page.getByRole('button', { name: 'สร้างรอบเติมสต็อก' }).click();
  await page.getByLabel('วันที่เปิดร้าน').fill(date);
  await page.getByRole('button', { name: 'สร้างรอบ', exact: true }).click();
  await expect(page.getByText('รับยอดคงเหลือหลังปิดร้าน')).toBeVisible();
}

async function importPos(page: Page, file = POS_FILE) {
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByRole('button', { name: 'ยืนยันรับยอด' })).toBeVisible();
  await page.getByRole('button', { name: 'ยืนยันรับยอด' }).click();
  await expect(page.getByRole('button', { name: /^ซื้อ \d/ }).first()).toBeVisible();
}

test.describe('J-004 ทำรอบเติมสต็อกครบ: รับยอด POS → แผนซื้อ → บันทึกบิล → ยอดเปิดร้าน → ดาวน์โหลด CSV', () => {
  test('TC-014 | ทำรอบครบตั้งแต่รับยอด POS จนดาวน์โหลด CSV ยอดเปิดร้าน', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const date = uniqueDate();
    await openStock(page);
    await createRound(page, date);
    await importPos(page);
    await evidence(page, 'รับยอด POS แล้ว เห็นตารางแผนซื้อพร้อมปุ่ม ซื้อ N ต่อสินค้า');

    await page.getByRole('button', { name: /^ซื้อ \d/ }).first().click();
    await page.getByLabel(/^จำนวนที่วางแผนจะซื้อ/).fill('5');
    await page.getByRole('button', { name: 'บันทึกแผน' }).click();
    await toast(page, 'บันทึกจำนวนในแผนแล้ว');
    const check = page.getByRole('checkbox').first();
    await check.click();
    await expect(check).toBeChecked();

    await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
    await toast(page, 'ยืนยันแผนซื้อแล้ว');
    await page.getByRole('button', { name: 'กรอกของที่ซื้อ' }).click();
    await page.getByLabel(/^จำนวนซื้อจริง/).fill('3');
    await page.getByLabel('ยอดเงินในบิล (บาท)').fill('150');
    await page.getByLabel('แนบหลักฐาน').setInputFiles(BILL);
    await evidence(page, 'กรอกของที่ซื้อจริง 3 หน่วย ยอดบิล 150 บาท แนบรูปบิลแล้ว ก่อนยืนยัน');
    await page.getByRole('button', { name: 'ยืนยันข้อมูลบิล' }).click();
    await expect(page.getByText('ของที่ซื้อจริง')).toBeVisible();
    await expect(page.getByRole('button', { name: 'เปิดบิล' })).toHaveCount(1);

    await page.getByRole('button', { name: 'ตรวจยอดเปิดร้าน' }).click();
    await page.getByRole('button', { name: 'บันทึกยอดเปิดร้าน' }).click();
    const row = page.getByRole('row').filter({ hasText: 'พร้อมส่งออก' }).first();
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'ส่งออก CSV' }).click();
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'ดาวน์โหลด CSV' }).click(),
    ]);
    expect(dl.suggestedFilename()).toBe(`daldal-opening-stock-${date}.csv`);
    const bytes = fs.readFileSync((await dl.path())!);
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    const lines = bytes.toString('utf8').split('\r\n');
    const header = fs.readFileSync('docs/import_items_template.csv', 'utf8').split(/\r?\n/)[0];
    expect(lines[0]).toBe(header);
    expect(lines.filter(Boolean).length).toBeGreaterThan(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('row').filter({ hasText: 'ส่งออกแล้ว' }).first()).toBeVisible();
    expect(errors).toEqual([]);
    await evidence(page, `ดาวน์โหลด daldal-opening-stock-${date}.csv ได้ (ไม่มี BOM หัวคอลัมน์ตรงแม่แบบ) และรอบขึ้นสถานะ ส่งออกแล้ว`);
  });

  test('TC-015 | ไฟล์ POS ของสาขาอื่นต้องถูกปฏิเสธพร้อมข้อความ', async ({ page }, info) => {
    const other = info.outputPath('export_other_branch.csv');
    fs.writeFileSync(other, fs.readFileSync(POS_FILE, 'utf8').replaceAll('[DALDAL.NOODLEHOUSE]', '[OTHER.BRANCH]'));
    await openStock(page);
    await createRound(page, uniqueDate());
    await page.locator('input[type=file]').setInputFiles(other);
    await expect(page.getByRole('dialog')).toContainText('OTHER.BRANCH');
    await page.getByRole('button', { name: 'ยืนยันรับยอด' }).click();
    await expect(alert(page)).toContainText('ไม่ตรงกับร้าน');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /^ซื้อ \d/ })).toHaveCount(0);
    await page.locator('input[type=file]').setInputFiles(other);
    await page.getByRole('button', { name: 'ยืนยันรับยอด' }).click();
    await expect(alert(page)).toContainText('ไฟล์นี้เป็นของสาขา OTHER.BRANCH ไม่ตรงกับร้าน DALDAL.NOODLEHOUSE');
    await evidence(page, 'ไฟล์ POS สาขา OTHER.BRANCH ถูกปฏิเสธ เห็นข้อความ ไม่ตรงกับร้าน DALDAL.NOODLEHOUSE');
  });

  test('TC-016 | สร้างรอบวันที่ซ้ำต้องเห็นข้อความว่ามีรอบนี้แล้ว', async ({ page }) => {
    const date = uniqueDate();
    await openStock(page);
    await createRound(page, date);
    await nav(page).getByRole('link', { name: 'เติมสต็อก' }).click();
    const rows = page.getByRole('row');
    await expect(rows.nth(1)).toBeVisible();
    const before = await rows.count();
    await page.getByRole('button', { name: 'สร้างรอบเติมสต็อก' }).click();
    await page.getByLabel('วันที่เปิดร้าน').fill(date);
    await page.getByRole('button', { name: 'สร้างรอบ', exact: true }).click();
    await expect(alert(page)).toContainText('มีรอบของวันที่นี้แล้ว');
    await evidence(page, `สร้างรอบ ${date} ซ้ำ เห็นข้อความ มีรอบของวันที่นี้แล้ว ในหน้าต่างสร้างรอบ`);
    await page.keyboard.press('Escape');
    await expect(rows).toHaveCount(before);
    await evidence(page, `ปิดหน้าต่างแล้ว รายการรอบยังมี ${before - 1} รอบเท่าเดิม ไม่มีรอบซ้ำเพิ่ม`);
  });

  test('TC-017 | จำนวนแผนซื้อติดลบต้องเห็นข้อความเตือนและไม่บันทึก', async ({ page }) => {
    await openStock(page);
    await createRound(page, uniqueDate());
    await importPos(page);
    const first = page.getByRole('button', { name: /^ซื้อ \d/ }).first();
    const before = (await first.innerText()).trim();
    await first.click();
    await page.getByLabel(/^จำนวนที่วางแผนจะซื้อ/).fill('-3');
    await page.getByRole('button', { name: 'บันทึกแผน' }).click();
    await expect(alert(page)).toContainText('จำนวนต้องไม่ติดลบ');
    await evidence(page, 'กรอกจำนวนแผนซื้อ -3 เห็นข้อความ จำนวนต้องไม่ติดลบ');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /^ซื้อ \d/ }).first()).toHaveText(before);
    await expect(page.getByRole('button', { name: /^ซื้อ -/ })).toHaveCount(0);
    await evidence(page, `ปิดหน้าต่างแล้ว แผนซื้อแถวแรกยังเป็น "${before}" ไม่ถูกเปลี่ยนเป็นค่าติดลบ`);
  });

  test('TC-018 | เน็ตหลุดตอนยืนยันแผน (ไปบันทึกของซื้อ) ต้องเห็นข้อความ แล้วกดใหม่ได้', async ({ page, context }) => {
    await openStock(page);
    await createRound(page, uniqueDate());
    await importPos(page);
    await context.setOffline(true);
    await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
    await expect(alert(page)).toContainText('เชื่อมต่อระบบไม่ได้');
    await expect(page.getByRole('button', { name: 'ไปบันทึกของซื้อ' })).toBeEnabled();
    await evidence(page, 'เน็ตหลุดตอนยืนยันแผน เห็นข้อความ เชื่อมต่อระบบไม่ได้ และปุ่มไปบันทึกของซื้อกดได้อีก');
    await context.setOffline(false);
    await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
    await toast(page, 'ยืนยันแผนซื้อแล้ว');
    await expect(alert(page)).toHaveCount(0);
    await evidence(page, 'เน็ตกลับมาแล้วกดไปบันทึกของซื้ออีกครั้ง เห็นข้อความ ยืนยันแผนซื้อแล้ว');
  });
});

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

/** Pick the first bill photo, then press อ่านบิล in "ภาพบิล". */
async function scanPhoto(page: Page, file: Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0] = BILL) {
  await page.getByLabel('รูปบิล').setInputFiles(file);
  await page.getByRole('dialog', { name: 'ภาพบิล' }).getByRole('button', { name: /^อ่านบิล/ }).click();
}

/** Lines of the bill shown on the right of "บิลในรอบนี้". */
const billLines = (page: Page) => page.getByRole('list', { name: 'รายการในบิล' }).getByRole('listitem');

/** Select a bill in the bill list by its printed number. */
async function openBill(page: Page, no: string) {
  await page.getByRole('list', { name: 'บิลทั้งหมด' }).getByRole('button', { name: new RegExp(`^${no}`) }).click();
  await expect(page.getByRole('region', { name: `บิล ${no}` })).toBeVisible();
}

/** Product names in the "เพิ่มบิล" picker (plan products first). */
async function productNames(page: Page): Promise<string[]> {
  await page.getByRole('button', { name: 'เพิ่มบิล' }).click();
  const form = page.getByRole('dialog', { name: 'เพิ่มบิล' });
  const names = (await form.getByLabel('สินค้า #1').locator('option').allTextContents()).map((t) => t.split(' · ')[0]!.trim());
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  return names;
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
    await page.getByRole('button', { name: 'เพิ่มบิล' }).click();
    const form = page.getByRole('dialog', { name: 'เพิ่มบิล' });
    await form.getByLabel(/^จำนวน/).fill('3');
    await form.getByLabel('ยอดเงิน (บาท)').fill('150');
    await form.getByLabel('แนบหลักฐาน').setInputFiles(BILL);
    await evidence(page, 'กรอกบิล 1 รายการ 3 หน่วย ยอด 150 บาท แนบรูปบิลแล้ว ก่อนยืนยัน');
    await form.getByRole('button', { name: 'ยืนยันข้อมูลบิล' }).click();
    await expect(form).toBeHidden();
    await expect(page.getByRole('heading', { name: 'บิลทั้งหมด (1)' })).toBeVisible();
    await expect(billLines(page)).toHaveCount(1);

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

  test('TC-044 | สแกนบิลแล้วส่วนลดถูกหักจากรายการที่เลือก แล้วบันทึกได้', async ({ page }) => {
    await openStock(page);
    await createRound(page, uniqueDate());
    await importPos(page);
    await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
    await toast(page, 'ยืนยันแผนซื้อแล้ว');
    const names = await productNames(page);
    const [n1, n2] = names;
    const bill = { vendorName: 'ร้านเส้นตัวอย่าง', receiptNo: '0001', total: 107, lines: [
      { name: n1, qty: 2, amount: 90 }, { name: n2, qty: 1, amount: 47 }, { name: 'ส่วนลด X', qty: 1, amount: -30 },
    ] };
    await page.route('**/api/bill-scan', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bill, pages: 1 }) }));
    const rows = billLines(page);

    await scanPhoto(page);
    const dlg = page.getByRole('dialog', { name: 'ตรวจข้อมูลที่อ่านจากบิล' });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByLabel(/^หักจากรายการ/).locator('option:checked')).toHaveText(/^2\./);
    await expect(dlg).toContainText('107.00 บาท');
    await dlg.getByLabel('ร้านที่ซื้อ').selectOption({ label: 'ร้านเส้นตัวอย่าง' });
    await evidence(page, 'สแกนบิลแล้วเห็นรายการ 2 อย่างและส่วนลด หักจากรายการที่ 2 ยอดรวม 107.00 บาท');
    await dlg.getByRole('button', { name: /^ยืนยันบิลนี้/ }).click();
    await expect(dlg).toBeHidden();
    await openBill(page, '0001');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: '90.00' })).toHaveCount(1);
    await expect(rows.filter({ hasText: '17.00' })).toHaveCount(1);

    await scanPhoto(page);
    await expect(dlg).toBeVisible();
    await dlg.getByLabel('ร้านที่ซื้อ').selectOption({ label: 'ร้านเส้นตัวอย่าง' });
    await dlg.getByRole('button', { name: /^ยืนยันบิลนี้/ }).click();
    await expect(dlg).toContainText('บิลนี้บันทึกในรอบนี้ไปแล้ว');
    await page.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(page.getByRole('heading', { name: 'บิลทั้งหมด (1)' })).toBeVisible();
    await expect(rows).toHaveCount(2);
    await evidence(page, 'สแกนบิลใบเดิมซ้ำ เห็นข้อความ บิลนี้บันทึกในรอบนี้ไปแล้ว และจำนวนรายการไม่เพิ่ม');
  });

  test('TC-045 | อ่านบิลไม่ได้ต้องเห็นข้อความและเพิ่มรายการเองได้', async ({ page }) => {
    await openStock(page);
    await createRound(page, uniqueDate());
    await importPos(page);
    await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
    await toast(page, 'ยืนยันแผนซื้อแล้ว');
    let calls = 0;
    let mode: 'down' | 'empty' = 'down';
    await page.route('**/api/bill-scan', (r) => {
      calls++;
      return mode === 'down'
        ? r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'not_configured', message: 'ยังไม่ได้ตั้งค่า IAPP_API_KEY' }) })
        : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bill: { vendorName: '', receiptNo: '', total: 0, lines: [] }, pages: 1 }) });
    });
    await scanPhoto(page);
    const photos = page.getByRole('dialog', { name: 'ภาพบิล' });
    await expect(photos).toContainText('ยังไม่ได้ตั้งค่า IAPP_API_KEY');
    expect(calls).toBe(1);
    await photos.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByLabel('รูปบิล').setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(2 * 1024 * 1024, 7) });
    await expect(page.getByText('อ่านรูปนี้ไม่ได้ ลองถ่ายใหม่เป็น JPG')).toBeVisible();
    expect(calls).toBe(1);

    mode = 'empty';
    await scanPhoto(page);
    const dlg = page.getByRole('dialog', { name: 'ตรวจข้อมูลที่อ่านจากบิล' });
    await expect(dlg.getByText('ยังไม่มีรายการ', { exact: true })).toBeVisible();
    await dlg.getByRole('button', { name: 'เพิ่มรายการเอง' }).click();
    await expect(dlg.getByLabel('สินค้า รายการ 1')).toBeVisible();
    await evidence(page, 'อ่านบิลไม่ได้เห็นข้อความ และบิลว่างเพิ่มรายการเองได้');
  });

  test('TC-052 | สแกนบิลสองภาพ: รายการแบ่งตามภาพ ลบรายการซ้ำ ส่วนลดข้ามภาพ แล้วบันทึกเป็นบิลเดียว', async ({ page }) => {
    await openStock(page);
    await createRound(page, uniqueDate());
    await importPos(page);
    await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
    await toast(page, 'ยืนยันแผนซื้อแล้ว');
    const names = await productNames(page);
    const [n1, n2] = names;
    // top: no printed total (total = its own sum); bottom: repeats n2 at the seam and prints the bill total
    const top = { vendorName: 'ร้านเส้นตัวอย่าง', receiptNo: '0002', total: 137, lines: [{ name: n1, qty: 2, amount: 90 }, { name: n2, qty: 1, amount: 47 }] };
    const bottom = { vendorName: '', receiptNo: '', total: 107, lines: [{ name: n2, qty: 1, amount: 47 }, { name: 'ส่วนลด X', qty: 1, amount: -30 }] };
    await page.route('**/api/bill-scan', (r) => {
      const isTop = r.request().postDataBuffer()!.toString('latin1').includes('top.png');
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bill: isTop ? top : bottom, pages: 1 }) });
    });
    const png = (name: string) => ({ name, mimeType: 'image/png', buffer: fs.readFileSync(BILL) });
    const rows = billLines(page);

    await page.getByLabel('รูปบิล').setInputFiles(png('top.png'));
    const photos = page.getByRole('dialog', { name: 'ภาพบิล' });
    for (const n of ['bottom.png', 'extra3.png', 'extra4.png']) {
      await photos.getByLabel('เพิ่มภาพบิล').setInputFiles(png(n));
    }
    await expect(photos.getByRole('img', { name: 'ภาพ 4' })).toBeVisible();
    await expect(photos.getByRole('button', { name: 'ถ่ายต่อ' })).toHaveCount(0);
    await photos.getByRole('button', { name: 'ลบภาพ 4' }).click();
    await photos.getByRole('button', { name: 'ลบภาพ 3' }).click();
    await evidence(page, 'ถ่ายบิลสองภาพ (บน/ล่าง) ก่อนกดอ่านบิล');
    await photos.getByRole('button', { name: 'อ่านบิล (2 ภาพ)' }).click();

    const dlg = page.getByRole('dialog', { name: 'ตรวจข้อมูลที่อ่านจากบิล' });
    await expect(dlg.getByText('ภาพ 1 · 2 รายการ')).toBeVisible();
    await expect(dlg.getByText('ภาพ 2 · 2 รายการ')).toBeVisible();
    await expect(dlg.getByLabel('ยอดบิล (บาท)')).toHaveValue('107');
    await expect(dlg.getByLabel(/^หักจากรายการ/).locator('option:checked')).toHaveText(/^ภาพ 2 · 3\./);
    await evidence(page, 'รายการแบ่งกลุ่มภาพ 1 / ภาพ 2 ส่วนลดในภาพ 2 หักจากรายการที่ 3');
    await dlg.getByRole('button', { name: 'ลบรายการ 2' }).click();
    await expect(dlg).toContainText('107.00 บาท');
    await expect(dlg).not.toContainText('ไม่ตรงกับยอดบิล');
    await expect(dlg.getByLabel(/^หักจากรายการ/).locator('option:checked')).toHaveText(/^ภาพ 2 · 2\./);
    await dlg.getByLabel('ร้านที่ซื้อ').selectOption({ label: 'ร้านเส้นตัวอย่าง' });

    const upload = page.waitForRequest((r) => r.url().includes('/api/evidence') && r.method() === 'POST');
    await dlg.getByRole('button', { name: /^ยืนยันบิลนี้/ }).click();
    const body = (await upload).postDataJSON();
    expect([body.type, body.name]).toEqual(['image/jpeg', 'bill-2-photos.jpg']);
    await expect(dlg).toBeHidden();
    await openBill(page, '0002');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: '90.00' })).toHaveCount(1);
    await expect(rows.filter({ hasText: '17.00' })).toHaveCount(1);
    await evidence(page, 'บันทึกบิลสองภาพเป็น 2 รายการ (90.00 และ 17.00 บาท) หลักฐานเป็นภาพรวมภาพเดียว');
  });

  test('TC-053 | ภาพหนึ่งอ่านไม่ผ่าน: เห็นข้อความที่ภาพนั้น อ่านใหม่เฉพาะภาพที่ล้ม', async ({ page }) => {
    await openStock(page);
    await createRound(page, uniqueDate());
    await importPos(page);
    await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
    await toast(page, 'ยืนยันแผนซื้อแล้ว');
    const calls = { top: 0, bottom: 0 };
    await page.route('**/api/bill-scan', (r) => {
      const isTop = r.request().postDataBuffer()!.toString('latin1').includes('top.png');
      const n = ++calls[isTop ? 'top' : 'bottom'];
      if (!isTop && n === 1)
        return r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'busy', message: 'ระบบ OCR ไม่ว่าง ลองใหม่อีกครั้ง' }) });
      const bill = { vendorName: '', receiptNo: '', total: 10, lines: [{ name: isTop ? 'บน' : 'ล่าง', qty: 1, amount: 5 }] };
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bill, pages: 1 }) });
    });
    const png = (name: string) => ({ name, mimeType: 'image/png', buffer: fs.readFileSync(BILL) });
    await page.getByLabel('รูปบิล').setInputFiles(png('top.png'));
    const photos = page.getByRole('dialog', { name: 'ภาพบิล' });
    await photos.getByLabel('เพิ่มภาพบิล').setInputFiles(png('bottom.png'));
    await photos.getByRole('button', { name: /^อ่านบิล/ }).click();
    await expect(photos.getByText('ระบบ OCR ไม่ว่าง ลองใหม่อีกครั้ง')).toBeVisible();
    await expect(photos.getByRole('button', { name: 'ถ่ายภาพ 2 ใหม่' })).toBeVisible();
    await expect(photos.getByRole('button', { name: 'ถ่ายภาพ 1 ใหม่' })).toHaveCount(0);
    await evidence(page, 'ภาพ 2 อ่านไม่ผ่าน เห็นข้อความที่ภาพนั้นและปุ่มถ่ายใหม่');

    await photos.getByRole('button', { name: /^อ่านบิล/ }).click();
    const dlg = page.getByRole('dialog', { name: 'ตรวจข้อมูลที่อ่านจากบิล' });
    await expect(dlg.getByText('ภาพ 2 · 1 รายการ')).toBeVisible();
    await expect(dlg.getByText('ภาพ 1 · 1 รายการ')).toBeVisible();
    expect(calls).toEqual({ top: 1, bottom: 2 });
    await evidence(page, 'กดอ่านอีกครั้ง ส่งเฉพาะภาพ 2 แล้วเปิดหน้าตรวจสองกลุ่ม');
  });

  test('TC-055 | ภาพที่อ่านไม่เจอรายการ (เช่นท้ายบิลมีแต่ยอดรวม) ยังมีหัวกลุ่มและเปิดดูรูปได้', async ({ page }) => {
    await openStock(page);
    await createRound(page, uniqueDate());
    await importPos(page);
    await page.getByRole('button', { name: 'ไปบันทึกของซื้อ' }).click();
    await toast(page, 'ยืนยันแผนซื้อแล้ว');
    await page.route('**/api/bill-scan', (r) => {
      const isTop = r.request().postDataBuffer()!.toString('latin1').includes('top.png');
      const bill = isTop
        ? { vendorName: '', receiptNo: '', total: 50, lines: [{ name: 'บน', qty: 1, amount: 50 }] }
        : { vendorName: '', receiptNo: '', total: 80, lines: [] };
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bill, pages: 1 }) });
    });
    const png = (name: string) => ({ name, mimeType: 'image/png', buffer: fs.readFileSync(BILL) });
    await page.getByLabel('รูปบิล').setInputFiles(png('top.png'));
    const photos = page.getByRole('dialog', { name: 'ภาพบิล' });
    await photos.getByLabel('เพิ่มภาพบิล').setInputFiles(png('bottom.png'));
    await photos.getByRole('button', { name: 'อ่านบิล (2 ภาพ)' }).click();

    const dlg = page.getByRole('dialog', { name: 'ตรวจข้อมูลที่อ่านจากบิล' });
    await expect(dlg.getByLabel('ยอดบิล (บาท)')).toHaveValue('80');
    await expect(dlg.getByText('ภาพ 1 · 1 รายการ')).toBeVisible();
    await dlg.getByText('ภาพ 2 · 0 รายการ').click();
    await expect(dlg.getByRole('img', { name: 'รูปบิล ภาพ 2' })).toBeVisible();
    await evidence(page, 'ภาพ 2 ไม่มีรายการ แต่ยังเห็นหัวกลุ่ม ภาพ 2 · 0 รายการ และเปิดดูรูปที่มียอดรวมได้');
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

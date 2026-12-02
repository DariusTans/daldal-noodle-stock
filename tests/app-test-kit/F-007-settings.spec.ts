import { expect, test, type Page } from '@playwright/test';
import { evidence } from './_evidence';
import { alert, api, ctx, freshShop, loginAs, nav, showApiResults, signIn, toast } from './_atk';

async function openSettings(page: Page, tab?: string) {
  const s = await freshShop('demo');
  await loginAs(page, 'ops', s.shopId);
  await nav(page).getByRole('link', { name: 'ตั้งค่า' }).click();
  await expect(page.getByRole('tab', { name: 'สินค้าและหน่วย' })).toBeVisible();
  if (tab) await page.getByRole('tab', { name: tab }).click();
  return s;
}

const dataRows = (page: Page) => page.getByRole('row').filter({ has: page.getByRole('cell') });
const ok500 = { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'internal', message: 'ระบบขัดข้อง กรุณาลองใหม่' }) };

test.describe('J-008 แก้เป้าหมายสต็อกสินค้าและเพิ่มร้านค้าใหม่', () => {
  test('TC-031 | แก้เป้าหมายสต็อกและเพิ่มร้านค้าใหม่แล้วเห็นในตาราง', async ({ page }) => {
    await openSettings(page);
    const row = dataRows(page).first();
    const name = (await row.getByRole('cell').first().innerText()).trim();
    await row.getByRole('button', { name: 'แก้ไข' }).click();
    await page.getByLabel('เป้าหมายสต็อก').fill('77');
    await page.getByRole('button', { name: 'บันทึกการตั้งค่า' }).click();
    await expect(dataRows(page).filter({ hasText: name }).first()).toContainText('77');
    await evidence(page, `แก้เป้าหมายสต็อกของ ${name} เป็น 77 แล้วตารางแสดง 77`);
    await page.reload();
    await expect(dataRows(page).filter({ hasText: name }).first()).toContainText('77');

    await page.getByRole('tab', { name: 'ร้านค้า' }).click();
    const vendor = `ตลาดไทย ATK ${Date.now().toString(36)}`;
    await page.getByRole('button', { name: 'เพิ่มร้าน' }).click();
    await page.getByLabel('ชื่อร้าน').fill(vendor);
    await page.getByRole('button', { name: 'บันทึกร้าน' }).click();
    await toast(page, 'เพิ่มร้านแล้ว');
    await expect(page.getByText(vendor)).toBeVisible();
    await evidence(page, `เพิ่มร้านค้า "${vendor}" แล้วเห็นในแท็บร้านค้า`);
  });

  test('TC-032 | เป้าหมายสต็อกติดลบต้องเห็นข้อความเตือน', async ({ page }) => {
    await openSettings(page);
    const row = dataRows(page).first();
    const before = (await row.textContent())!;
    await row.getByRole('button', { name: 'แก้ไข' }).click();
    await page.getByLabel('เป้าหมายสต็อก').fill('-5');
    await page.getByRole('button', { name: 'บันทึกการตั้งค่า' }).click();
    await expect(alert(page)).toContainText('เป้าสต็อกต้องไม่ติดลบ');
    await evidence(page, 'กรอกเป้าหมายสต็อก -5 เห็นข้อความ เป้าสต็อกต้องไม่ติดลบ');
    await page.keyboard.press('Escape');
    await expect(dataRows(page).first()).toHaveText(before);
    await evidence(page, 'ปิดหน้าต่างแล้ว แถวสินค้ายังเป็นค่าเดิม');
  });

  test('TC-033 | เพิ่มร้านค้าชื่อซ้ำ (ต่างตัวพิมพ์) ต้องถูกปฏิเสธ', async ({ page }) => {
    await openSettings(page, 'ร้านค้า');
    const base = `Makro ATK ${Date.now().toString(36)}`;
    await page.getByRole('button', { name: 'เพิ่มร้าน' }).click();
    await page.getByLabel('ชื่อร้าน').fill(base);
    await page.getByRole('button', { name: 'บันทึกร้าน' }).click();
    await expect(page.getByText(base)).toBeVisible();
    await page.getByRole('button', { name: 'เพิ่มร้าน' }).click();
    await page.getByLabel('ชื่อร้าน').fill(`  ${base.toUpperCase()} `);
    await page.getByRole('button', { name: 'บันทึกร้าน' }).click();
    await expect(alert(page)).toContainText('มีผู้ขายชื่อนี้แล้ว');
    await evidence(page, 'เพิ่มชื่อร้านเดิมเป็นตัวพิมพ์ใหญ่+ช่องว่าง เห็นข้อความ มีผู้ขายชื่อนี้แล้ว');
    await page.keyboard.press('Escape');
    await expect(page.getByText(base.toUpperCase(), { exact: true })).toHaveCount(0);
    await evidence(page, 'ปิดหน้าต่างแล้ว ไม่มีร้านค้าชื่อซ้ำเพิ่มในรายการ');
  });

  test('TC-034 | API ตอบ 500 ตอนเพิ่มร้านค้าต้องเห็นข้อความ', async ({ page }) => {
    await openSettings(page, 'ร้านค้า');
    await page.route('**/api/action', (r) => r.fulfill(ok500));
    const vendor = `ร้าน500 ATK ${Date.now().toString(36)}`;
    await page.getByRole('button', { name: 'เพิ่มร้าน' }).click();
    await page.getByLabel('ชื่อร้าน').fill(vendor);
    await page.getByRole('button', { name: 'บันทึกร้าน' }).click();
    await expect(alert(page)).toContainText('ระบบขัดข้อง');
    await expect(page.getByRole('button', { name: 'บันทึกร้าน' })).toBeEnabled();
    await evidence(page, 'API ตอบ 500 ตอนเพิ่มร้านค้า เห็นข้อความ ระบบขัดข้อง หน้าต่างยังเปิดให้กดใหม่');
    await page.unroute('**/api/action');
    await page.getByRole('button', { name: 'บันทึกร้าน' }).click();
    await toast(page, 'เพิ่มร้านแล้ว');
    await expect(page.getByText(vendor)).toBeVisible();
    await evidence(page, 'ระบบกลับมาแล้วกดบันทึกร้านอีกครั้ง เพิ่มร้านค้าสำเร็จ');
  });
});

test.describe('J-009 เจ้าของเชิญสมาชิกได้ แต่พนักงานจัดการสมาชิกไม่ได้', () => {
  async function inviteForm(page: Page, email: string, name: string, role = 'staff') {
    await page.getByRole('button', { name: 'เชิญสมาชิก' }).click();
    await page.getByLabel('อีเมล').fill(email);
    await page.getByLabel('ชื่อที่แสดง').fill(name);
    await page.getByLabel('บทบาท', { exact: true }).selectOption(role);
  }

  test('TC-035 | เจ้าของเชิญสมาชิกใหม่แล้วเห็นในตารางผู้ใช้', async ({ page }) => {
    await openSettings(page, 'ผู้ใช้');
    const name = `ผู้จัดการใหม่ ${Date.now().toString(36)}`;
    await inviteForm(page, `atk-invite-${ctx().run}-${Date.now().toString(36)}@example.com`, name, 'manager');
    await evidence(page, 'เจ้าของกรอกฟอร์มเชิญสมาชิก (อีเมล @example.com) บทบาทผู้จัดการ');
    await page.getByRole('button', { name: 'เพิ่มสมาชิก' }).click();
    await toast(page, 'เพิ่มสมาชิกแล้ว');
    const row = dataRows(page).filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row.getByLabel(`บทบาทของ ${name}`)).toHaveValue('manager');
    await expect(row).toContainText('ใช้งาน');
    await evidence(page, `สมาชิก "${name}" อยู่ในตารางผู้ใช้ บทบาทผู้จัดการ สถานะใช้งาน`);
  });

  test('TC-036 | เชิญด้วยอีเมลผิดรูปแบบต้องไม่สำเร็จ', async ({ page }) => {
    const s = await openSettings(page, 'ผู้ใช้');
    const name = `อีเมลผิด ${Date.now().toString(36)}`;
    await inviteForm(page, 'not-an-email', name);
    await page.getByRole('button', { name: 'เพิ่มสมาชิก' }).click();
    expect(await page.getByLabel('อีเมล').evaluate((el: HTMLInputElement) => el.validity.typeMismatch)).toBe(true);
    await expect(page.getByRole('dialog')).toBeVisible();
    await evidence(page, 'กรอกอีเมล not-an-email แล้วกดเพิ่มสมาชิก ฟอร์มไม่ส่ง หน้าต่างยังเปิด');
    // duplicate display name of an existing member is also rejected with a message
    await page.getByLabel('อีเมล').fill(`atk-dup-${Date.now().toString(36)}@example.com`);
    await page.getByLabel('ชื่อที่แสดง').fill(ctx().users.ops.name);
    await page.getByRole('button', { name: 'เพิ่มสมาชิก' }).click();
    await expect(alert(page)).toContainText('ชื่อที่แสดงนี้มีในร้านแล้ว');
    const r = await api(s.token, '/api/members', {
      method: 'POST',
      body: { shopId: s.shopId, email: 'not-an-email', displayName: name, role: 'staff' },
    });
    expect(r.status).toBe(400);
    await evidence(page, 'ชื่อที่แสดงซ้ำ เห็นข้อความ ชื่อที่แสดงนี้มีในร้านแล้ว (และ API อีเมลผิดรูปแบบตอบ 400)');
    await page.keyboard.press('Escape');
    await expect(dataRows(page).filter({ hasText: name })).toHaveCount(0);
  });

  test('TC-037 | เจ้าของเปลี่ยนบทบาทหรือพักบัญชีตัวเองไม่ได้', async ({ page }) => {
    const s = await openSettings(page, 'ผู้ใช้');
    const me = ctx().users.ops.name;
    const self = dataRows(page).filter({ hasText: 'บัญชีของคุณ' });
    await expect(self).toContainText(me);
    await expect(self.getByRole('combobox')).toHaveCount(0);
    await expect(self.getByRole('button')).toHaveCount(0);
    const members = await api(s.token, `/api/members?shop=${s.shopId}`);
    const myId = (members.body.members as Array<{ userId: string; displayName: string }>).find((m) => m.displayName === me)!.userId;
    const r1 = await api(s.token, '/api/members', { method: 'PATCH', body: { shopId: s.shopId, userId: myId, role: 'staff' } });
    const r2 = await api(s.token, '/api/members', { method: 'PATCH', body: { shopId: s.shopId, userId: myId, active: false } });
    expect(r1.status).toBe(422);
    expect(r2.status).toBe(422);
    await evidence(page, 'แถวบัญชีของคุณ (เจ้าของคนเดียว) ไม่มีตัวเลือกบทบาทหรือปุ่มพัก');
    await showApiResults(page, 'เจ้าของคนเดียวพยายามลดบทบาท/พักตัวเองผ่าน API', [
      { who: 'เจ้าของ (ops)', call: 'PATCH /api/members role=staff (ตัวเอง)', ...r1 },
      { who: 'เจ้าของ (ops)', call: 'PATCH /api/members active=false (ตัวเอง)', ...r2 },
    ]);
    await expect(page.locator('td.s4')).toHaveCount(2);
    await evidence(page, 'API ปฏิเสธทั้งสองคำขอด้วย 422 ร้านต้องมีเจ้าของที่ใช้งานอย่างน้อยหนึ่งคน');
  });

  test('TC-038 | พนักงานไม่เห็นปุ่มเชิญ และ API เชิญ/แก้สมาชิกตอบ 403', async ({ page }) => {
    const c = ctx();
    await loginAs(page, 'staff', c.shopA);
    await nav(page).getByRole('link', { name: 'ตั้งค่า' }).click();
    await page.getByRole('tab', { name: 'ผู้ใช้' }).click();
    await expect(dataRows(page).filter({ hasText: c.users.owner.name })).toBeVisible();
    await expect(page.getByRole('button', { name: 'เชิญสมาชิก' })).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: /^บทบาทของ/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^พัก / })).toHaveCount(0);
    await evidence(page, 'พนักงานเปิดแท็บผู้ใช้ร้าน A เห็นรายชื่อแต่ไม่มีปุ่มเชิญ ไม่มีตัวเลือกบทบาท ไม่มีปุ่มพัก');

    const staff = await signIn(c.users.staff.email);
    const owner = await signIn(c.users.owner.email);
    const list = await api(owner, `/api/members?shop=${c.shopA}`);
    const ownerId = (list.body.members as Array<{ userId: string; role: string }>).find((m) => m.role === 'owner')!.userId;
    const calls = [
      { call: 'POST /api/members (เชิญ)', ...(await api(staff, '/api/members', { method: 'POST', body: { shopId: c.shopA, email: `atk-x-${c.run}@example.com`, displayName: 'แอบเชิญ', role: 'owner' } })) },
      { call: 'PATCH /api/members (พักเจ้าของ)', ...(await api(staff, '/api/members', { method: 'PATCH', body: { shopId: c.shopA, userId: ownerId, active: false } })) },
    ];
    for (const r of calls) expect(r.status, r.call).toBe(403);
    await showApiResults(page, 'พนักงานเรียก API จัดการสมาชิกร้าน A', calls.map((r) => ({ ...r, who: 'พนักงาน' })));
    await expect(page.locator('td.s4')).toHaveCount(2);
    await evidence(page, 'API เชิญและพักสมาชิกตอบ 403 เมื่อผู้เรียกเป็นพนักงาน');
  });

  test('TC-039 | API ตอบ 500 ตอนเชิญต้องเห็นข้อความและยังอยู่ในฟอร์ม', async ({ page }) => {
    await openSettings(page, 'ผู้ใช้');
    await page.route('**/api/members', (r) => (r.request().method() === 'POST' ? r.fulfill(ok500) : r.continue()));
    await inviteForm(page, `atk-500-${Date.now().toString(36)}@example.com`, 'เชิญตอน 500');
    await page.getByRole('button', { name: 'เพิ่มสมาชิก' }).click();
    await expect(alert(page)).toContainText('ระบบขัดข้อง');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByLabel('ชื่อที่แสดง')).toHaveValue('เชิญตอน 500');
    await expect(page.getByRole('button', { name: 'เพิ่มสมาชิก' })).toBeEnabled();
    await evidence(page, 'API ตอบ 500 ตอนเชิญ เห็นข้อความ ระบบขัดข้อง ฟอร์มยังเปิดพร้อมข้อมูลเดิม');
  });
});

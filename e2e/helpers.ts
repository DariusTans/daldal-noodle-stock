import { demoShop } from '../src/domain/demo';
import { expect, type Page } from '@playwright/test';

export const nav = (page: Page) => page.getByRole('navigation', { name: 'เมนูหลัก' });

export async function expectNoOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

/** Create a restock round for `date` and import the sample POS file. */
export async function createRoundWithPos(page: Page, date: string) {
  await nav(page).getByRole('link', { name: 'เติมสต็อก' }).click();
  await page.getByRole('button', { name: 'สร้างรอบเติมสต็อก' }).click();
  await page.getByLabel('วันที่เปิดร้าน').fill(date);
  await page.getByRole('button', { name: 'สร้างรอบ', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles('docs/export_items.csv');
  await page.getByRole('button', { name: 'ยืนยันรับยอด' }).click();
}

/** Demo shop's working-fund balance in baht minus `spent`, as the funds card shows it ("2,450.00"). */
export const demoWorking = (spent = 0) =>
  (demoShop().funds.find((f) => f.id === 'working')!.balance / 100 - spent).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

import { expect, test } from '@playwright/test';

test('demo login shows the shell: 4 nav links, demo badge, no overflow', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'เมนูหลัก' });
  await expect(nav).toBeVisible();
  for (const label of ['ภาพรวม', 'เติมสต็อก', 'เงินร้าน', 'ตั้งค่า'])
    await expect(nav.getByRole('link', { name: label })).toBeVisible();
  await expect(nav.getByRole('link')).toHaveCount(4);
  await expect(page.getByText('ข้อมูลจำลอง').first()).toBeVisible();

  await nav.getByRole('link', { name: 'เงินร้าน' }).click();
  await expect(page).toHaveURL(/\/money$/);
  await page.screenshot({ path: `test-output/e2e/shell-${info.project.name}.png` });

  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  expect(errors).toEqual([]);
});

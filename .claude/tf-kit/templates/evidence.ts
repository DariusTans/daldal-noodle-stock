// tf-kit evidence helpers. Copy to tests/tf/browser/_evidence.ts
//
// Every browser test MUST leave visual evidence after its final expect(), so a person can see
// with their own eyes that the result is real. A pass without evidence is recorded as
// "ผ่านแต่ไม่มีหลักฐาน" and does not count as passed.
//
// Journey tests: wrap each journey step in step(). It names the step "ขั้น N: ..." and takes a
// screenshot when the step finishes. The dashboard turns these into the play-through log.
//
//   await step(page, 1, 'เปิดหน้าแรก', async () => {
//     await page.goto('/');
//     await expect(page.getByRole('heading', { name: 'ร้านขนม' })).toBeVisible();
//   });
//
// Single checks: call evidence() after the last expect().
//   await expect(page).toHaveURL(/dashboard/);
//   await evidence(page, 'เข้าแดชบอร์ดแล้ว เห็นอีเมลตัวเอง');
import { test, type Page } from '@playwright/test';

const pad2 = (n: number) => String(n).padStart(2, '0');

async function shot(page: Page, name: string, file: string): Promise<void> {
  const info = test.info();
  const out = info.outputPath(file);
  await page.screenshot({ path: out, fullPage: true });
  await info.attach(`${name} @@ ${page.url()}`, { path: out, contentType: 'image/png' });
}

export async function evidence(page: Page, label: string): Promise<void> {
  const n = test.info().attachments.filter(a => a.name.startsWith('evidence:')).length + 1;
  // Name format parsed by parsers/playwright.mjs: "evidence:<n> <label> @@ <url>"
  await shot(page, `evidence:${pad2(n)} ${label}`, `evidence-${pad2(n)}.png`);
}

export async function step(page: Page, n: number, title: string, body: () => Promise<void>): Promise<void> {
  await test.step(`ขั้น ${n}: ${title}`, async () => {
    await body();
    // Name format parsed by parsers/playwright.mjs: "step:<NN> <title> @@ <url>"
    await shot(page, `step:${pad2(n)} ${title}`, `step-${pad2(n)}.png`);
  });
}

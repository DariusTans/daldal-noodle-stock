// App Test Kit evidence helper. Copy to tests/app-test-kit/_evidence.ts
//
// Every test MUST call evidence() at least once, after its final expect(),
// so a human can see with their own eyes that the result is real.
// A test that passes without evidence is recorded as "ผ่านแต่ไม่มีหลักฐาน" and does not count as passed.
//
//   await expect(page).toHaveURL(/dashboard/);
//   await evidence(page, 'เข้าแดชบอร์ดแล้ว เห็นอีเมลตัวเอง');
import { test, type Page } from '@playwright/test';

export async function evidence(page: Page, label: string): Promise<void> {
  const info = test.info();
  const n = info.attachments.filter(a => a.name.startsWith('evidence:')).length + 1;
  const file = info.outputPath(`evidence-${String(n).padStart(2, '0')}.png`);
  await page.screenshot({ path: file, fullPage: true });
  // Name format parsed by record-results.mjs: "evidence:<n> <label> @@ <url>"
  await info.attach(`evidence:${String(n).padStart(2, '0')} ${label} @@ ${page.url()}`, { path: file, contentType: 'image/png' });
}

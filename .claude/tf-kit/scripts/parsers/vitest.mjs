// Vitest JSON report -> tf-kit results (logic layer).
// Logic tests have no screenshots: the evidence is the test runner's own output,
// saved as a text file a person can open.
import fs from 'node:fs';
import path from 'node:path';
import { firstLines } from './playwright.mjs';

const STATUS = { passed: 'passed', failed: 'failed', skipped: 'skipped', pending: 'skipped', todo: 'skipped' };

export function parseVitest(report, { artifactsDir, runId, tcById = new Map() }) {
  const results = [];
  for (const file of report.testResults || []) {
    for (const a of file.assertionResults || []) {
      const name = a.fullName || a.title || '';
      const m = /TC-\d+/.exec(name);
      const tcId = m && tcById.has(m[0]) ? m[0] : null;
      let status = STATUS[a.status] || 'failed';
      const failures = (a.failureMessages || []).join('\n');
      const evidence = [];
      if (status !== 'skipped') {
        try {
          fs.mkdirSync(artifactsDir, { recursive: true });
          const out = `${tcId || 'test-' + (results.length + 1)}-runner.txt`;
          const body = [`ชื่อเทสต์: ${name}`, `ไฟล์: ${file.name || ''}`, `ผล: ${a.status}`, `เวลา: ${a.duration ?? 0} ms`, failures ? `\n${failures}` : ''].join('\n');
          fs.writeFileSync(path.join(artifactsDir, out), body);
          evidence.push({ path: `${runId}/${out}`, label: 'ผลจากตัวรันเทสต์', url: '', kind: 'runner' });
        } catch { /* no evidence written: the pass is not trusted below */ }
      }
      if (status === 'passed' && !evidence.length) status = 'unverified';
      results.push({
        testCaseId: tcId,
        title: a.title || name,
        file: file.name || '',
        project: 'logic',
        status,
        retries: 0,
        durationMs: a.duration || 0,
        error: status === 'failed' ? firstLines(failures) : '',
        evidence,
        steps: undefined,
        layer: 'logic',
      });
    }
  }
  return results;
}

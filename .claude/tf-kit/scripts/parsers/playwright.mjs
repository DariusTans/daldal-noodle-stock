// Playwright JSON report -> tf-kit results (browser layer).
// Tests map to test cases by the id in their title, e.g. "TC-012 | สมัครด้วยอีเมลซ้ำ".
// Journey steps come from test.step titles "ขั้น N: ..." written by the step() helper in evidence.ts.
import fs from 'node:fs';
import path from 'node:path';

const stripAnsi = s => String(s || '').replace(/\u001b\[[0-9;]*m/g, '');
export const firstLines = (s, n = 6) => stripAnsi(s).split('\n').slice(0, n).join('\n').trim();
const STEP_RE = /^ขั้น\s*(\d+)\s*:\s*(.*)$/;

function mapStatus(test) {
  const last = test.results?.[test.results.length - 1];
  if (test.status === 'skipped' || last?.status === 'skipped') return 'skipped';
  if (test.status === 'flaky') return 'flaky';
  if (test.status === 'unexpected') return 'failed';
  return 'passed';
}

function journeySteps(result, journey) {
  const ran = new Map();
  for (const s of result.steps || []) {
    const m = STEP_RE.exec(s.title || '');
    if (m) ran.set(Number(m[1]), { title: m[2].trim(), error: s.error?.message || '' });
  }
  if (!ran.size) return undefined;
  const planned = journey?.steps || [];
  const total = Math.max(planned.length, ...ran.keys());
  const out = [];
  for (let n = 1; n <= total; n++) {
    const r = ran.get(n);
    const isLast = planned.length && n === planned.length;
    const expected = isLast && journey?.expected ? journey.expected : (planned[n - 1] || '');
    out.push({
      n,
      title: r?.title || planned[n - 1] || '',
      status: !r ? 'notrun' : r.error ? 'failed' : 'passed',
      expected,
      actual: r?.error ? firstLines(r.error, 1) : '',
      evidence: [],
    });
  }
  return out;
}

export function parsePlaywright(report, { artifactsDir, runId, tcById = new Map(), journeysById = new Map() }) {
  const results = [];
  const walk = (suite, filePath) => {
    const file = suite.file || filePath;
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        const m = /TC-\d+/.exec(spec.title);
        const tcId = m && tcById.has(m[0]) ? m[0] : null;
        const tc = tcId ? tcById.get(tcId) : null;
        const journey = tc ? journeysById.get(tc.journeyId) : null;
        const last = test.results?.[test.results.length - 1] || {};
        let status = mapStatus(test);
        const steps = journeySteps(last, journey);
        // Evidence comes only from the final attempt, so a retry's screenshots match its result.
        const evidence = [];
        for (const a of last.attachments || []) {
          const isImg = /^image\//.test(a.contentType || ''), isVideo = /^video\//.test(a.contentType || '');
          if (!a.path || !(isImg || isVideo) || !fs.existsSync(path.resolve(a.path))) continue;
          fs.mkdirSync(artifactsDir, { recursive: true });
          const name = `${tcId || 'test'}-${String(evidence.length + 1).padStart(2, '0')}${path.extname(a.path) || (isVideo ? '.webm' : '.png')}`;
          fs.copyFileSync(path.resolve(a.path), path.join(artifactsDir, name));
          const ev = { path: `${runId}/${name}`, label: a.name || '', url: '', kind: 'step' };
          const em = /^(evidence|step):(\d+)\s+(.*?)(?:\s+@@\s+(\S+))?$/.exec(a.name || '');
          if (em) {
            ev.label = em[3]; ev.url = em[4] || '';
            if (em[1] === 'step' && steps) steps.find(s => s.n === Number(em[2]))?.evidence.push(ev);
          } else if (isVideo) { ev.kind = 'video'; ev.label = 'วิดีโอทั้ง journey'; }
          else if (a.name === 'screenshot') { ev.kind = 'failure'; ev.label = 'หน้าจอตอนที่ไม่ผ่าน'; }
          else continue;
          evidence.push(ev);
        }
        const failShot = evidence.find(e => e.kind === 'failure');
        if (failShot && steps) steps.find(s => s.status === 'failed')?.evidence.push(failShot);
        // Evidence-first rule: a pass without a step screenshot is not trusted as a pass.
        if (status === 'passed' && !evidence.some(e => e.kind === 'step')) status = 'unverified';
        const err = last.error?.message || (last.errors || []).map(e => e.message).join('\n');
        results.push({
          testCaseId: tcId,
          title: spec.title,
          file,
          project: test.projectName || '',
          status,
          retries: Math.max(0, (test.results?.length || 1) - 1),
          durationMs: (test.results || []).reduce((s, r) => s + (r.duration || 0), 0),
          error: status === 'failed' || status === 'flaky' ? firstLines(err) : '',
          evidence,
          steps,
          layer: 'browser',
        });
      }
    }
    for (const child of suite.suites || []) walk(child, file);
  };
  for (const s of report.suites || []) walk(s, s.file);
  return results;
}

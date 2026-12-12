#!/usr/bin/env node
// Turn test runner reports into one tf-kit run.
//
//   node record-results.mjs --kind verify|smoke|full|security
//        [--playwright .tf-kit/report-playwright.json] [--vitest .tf-kit/report-vitest.json]
//        [--note "..."] [--pair-of R-xxx] [--data .tf-kit/data.json]
//
// With no report flags, whichever default report files exist are used.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, dataPath, readData, readJson, writeData, nextId } from './lib.mjs';
import { readSession, writeSession, sessionPath } from './session.mjs';
import { parsePlaywright } from './parsers/playwright.mjs';
import { parseVitest } from './parsers/vitest.mjs';
import { buildRun } from './run-builder.mjs';

const KINDS = ['verify', 'smoke', 'full', 'security'];
const args = parseArgs();
const DATA = dataPath(args);
const TF_DIR = path.dirname(DATA);
const ROOT = path.dirname(TF_DIR);
const kind = typeof args.kind === 'string' ? args.kind : 'verify';
if (!KINDS.includes(kind)) { console.error(`--kind ต้องเป็น ${KINDS.join(' | ')}`); process.exit(1); }

const pick = (flag, def) => {
  if (typeof args[flag] === 'string') return path.resolve(args[flag]);
  const p = path.join(TF_DIR, def);
  return !args.playwright && !args.vitest && fs.existsSync(p) ? p : null;
};
const pwFile = pick('playwright', 'report-playwright.json');
const vtFile = pick('vitest', 'report-vitest.json');
for (const f of [pwFile, vtFile]) if (f && !fs.existsSync(f)) { console.error(`ไม่พบผลการรัน: ${f}`); process.exit(1); }
if (!pwFile && !vtFile) { console.error('ไม่พบผลการรันเทสต์ ให้รันเทสต์ก่อน (Playwright หรือ Vitest) แล้วค่อยบันทึก'); process.exit(1); }

const data = readData(DATA);
const sFile = sessionPath(DATA);
const session = readSession(sFile);
const runId = nextId(data.runs, 'R');
const artifactsDir = path.join(TF_DIR, 'artifacts', runId);
const tcById = new Map(data.testCases.map(t => [t.id, t]));
const journeysById = new Map(data.journeys.map(j => [j.id, j]));
const pwReport = pwFile ? readJson(pwFile) : null;
const vtReport = vtFile ? readJson(vtFile) : null;
const pw = pwReport ? parsePlaywright(pwReport, { artifactsDir, runId, tcById, journeysById }) : [];
const vt = vtReport ? parseVitest(vtReport, { artifactsDir, runId, tcById }) : [];
const now = new Date().toISOString();
const readFile = rel => { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch { return null; } };
const pwDur = pwReport?.stats?.duration;

const run = buildRun(data, session, {
  id: runId, kind, now, readFile,
  note: typeof args.note === 'string' ? args.note : '',
  pairOf: typeof args['pair-of'] === 'string' ? args['pair-of'] : null,
  pw, vt,
  startedAt: pwReport?.stats?.startTime || (vtReport?.startTime ? new Date(vtReport.startTime).toISOString() : now),
  durationMs: pwDur !== undefined ? Math.round(pwDur + vt.reduce((s, r) => s + r.durationMs, 0)) : undefined,
  baseUrl: typeof args['base-url'] === 'string' ? args['base-url'] : undefined,
});
data.runs.push(run);
const tested = new Set(run.results.map(r => r.testCaseId && tcById.get(r.testCaseId)?.journeyId).filter(Boolean));
for (const j of data.journeys) if (tested.has(j.id)) { j.status = 'tested'; j.lastRunId = runId; }
const saved = writeData(DATA, data);

const next = { ...session, lastCostAt: now };
if (kind === 'verify') Object.assign(next, { changedFiles: [], stopBlocks: 0, pendingWarnings: [] });
else next.pendingWarnings = [];
writeSession(sFile, next);

const s = run.summary;
console.log(`บันทึก ${runId} (${kind}): ผ่าน ${s.passed}/${s.total}, ไม่ผ่าน ${s.failed}, ผลไม่นิ่ง ${s.flaky}, ข้าม ${s.skipped}, ผ่านแต่ไม่มีหลักฐาน ${s.unverified}, ภาพ ${s.screenshots}, ผลจากตัวรัน ${s.runner}`
  + (run.warnings.length ? `, คำเตือน ${run.warnings.length}` : '')
  + `, ใช้ ${run.cost.tokens ?? 'ไม่ทราบ'} token (rev ${saved.rev})`);

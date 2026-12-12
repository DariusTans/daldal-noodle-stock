#!/usr/bin/env node
// The only way the AI changes the tf-kit database.
//
//   node data.mjs init [--name "My app"] [--base-url http://localhost:3000]
//   node data.mjs upsert --file changes.json       features / journeys / testCases / project (no runs)
//   node data.mjs lock TC-004 --run R-007          lock a test after it was seen failing in R-007
//   node data.mjs review --of R-007 --file w.json  record tf-review warnings: [{ "code", "text", "testCaseId"? }]
//   node data.mjs reason Q-001 --text "..."        explain a request to change an expected result
//   node data.mjs ack FB-001                       mark feedback from the owner as handled
//   node data.mjs migrate [--from .app-test-kit/data.json]
//   node data.mjs status | next
//
// All commands accept --data <path> (default .tf-kit/data.json).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, dataPath, readData, readJson, writeData, migrateV1 } from './lib.mjs';
import { applyAiUpsert, lockTestCase, addReview, setRequestReason, ackFeedback, PermissionError } from './permissions.mjs';

const args = parseArgs();
const DATA = dataPath(args);
const cmd = args._[0];
const now = () => new Date().toISOString();
const fail = msg => { console.error(msg); process.exit(1); };

function save(d) { const s = writeData(DATA, d); return s.rev; }

function copyDir(src, dst) {
  if (!fs.existsSync(src)) return 0;
  let n = 0;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), t = path.join(dst, e.name);
    if (e.isDirectory()) n += copyDir(s, t);
    else if (!fs.existsSync(t)) { fs.copyFileSync(s, t); n++; }
  }
  return n;
}

async function main() {
  if (cmd === 'init') {
    const d = readData(DATA);
    if (typeof args.name === 'string') d.project.name = args.name;
    if (typeof args['base-url'] === 'string') d.project.baseUrl = args['base-url'];
    console.log(`พร้อมใช้: ${DATA} (rev ${save(d)})`);
  } else if (cmd === 'upsert') {
    if (!args.file) fail('ต้องใส่ --file');
    const { data, report } = applyAiUpsert(readData(DATA), readJson(path.resolve(args.file)), now());
    console.log(JSON.stringify({ rev: save(data), ...report }, null, 2));
  } else if (cmd === 'lock') {
    const tcId = args._[1];
    if (!tcId || typeof args.run !== 'string') fail('ใช้: data.mjs lock TC-xxx --run R-xxx');
    const d = readData(DATA);
    const tc = d.testCases.find(t => t.id === tcId);
    if (!tc) fail(`ไม่พบ ${tcId}`);
    const file = path.resolve(path.dirname(DATA), '..', tc.file);
    if (!tc.file || !fs.existsSync(file)) fail(`ไม่พบไฟล์เทสต์ของ ${tcId}: ${tc.file || '(ว่าง)'}`);
    const out = lockTestCase(d, tcId, args.run, fs.readFileSync(file, 'utf8'), now());
    console.log(`ล็อก ${tcId} แล้ว (rev ${save(out)})`);
  } else if (cmd === 'review') {
    if (typeof args.of !== 'string') fail('ใช้: data.mjs review --of R-xxx --file warnings.json');
    const warnings = args.file ? readJson(path.resolve(args.file)) : [];
    const { data, runId } = addReview(readData(DATA), args.of, Array.isArray(warnings) ? warnings : [], now());
    console.log(`บันทึกผลตรวจ ${runId} ของ ${args.of}: คำเตือน ${warnings.length || 0} ข้อ (rev ${save(data)})`);
  } else if (cmd === 'reason') {
    if (!args._[1] || typeof args.text !== 'string') fail('ใช้: data.mjs reason Q-xxx --text "เหตุผล"');
    console.log(`บันทึกเหตุผลของ ${args._[1]} แล้ว (rev ${save(setRequestReason(readData(DATA), args._[1], args.text))})`);
  } else if (cmd === 'ack') {
    if (!args._[1]) fail('ใช้: data.mjs ack FB-xxx');
    console.log(`รับทราบ ${args._[1]} แล้ว (rev ${save(ackFeedback(readData(DATA), args._[1]))})`);
  } else if (cmd === 'migrate') {
    const from = path.resolve(typeof args.from === 'string' ? args.from : '.app-test-kit/data.json');
    if (!fs.existsSync(from)) fail(`ไม่พบข้อมูลเดิมที่ ${from}`);
    if (fs.existsSync(DATA) && readData(DATA).journeys.length) fail(`มีข้อมูล tf-kit อยู่แล้วที่ ${DATA} ไม่ย้ายทับ`);
    const d = migrateV1(readJson(from));
    d.rev = 0;
    const n = copyDir(path.join(path.dirname(from), 'artifacts'), path.join(path.dirname(DATA), 'artifacts'));
    console.log(`ย้ายข้อมูลจาก ${from} แล้ว: ${d.journeys.length} journey (ต้องกดยืนยันใหม่ใน dashboard), ${d.runs.length} รอบ, ภาพ ${n} ไฟล์ (rev ${save(d)}) ข้อมูลเดิมยังอยู่ ไม่ได้ลบ`);
  } else if (cmd === 'status') {
    const d = readData(DATA);
    console.log(`โปรเจกต์: ${d.project.name || '-'}  baseUrl: ${d.project.baseUrl || '-'}  ระดับ: ${d.project.level}  rev: ${d.rev}`);
    for (const f of d.features) {
      console.log(`\n[${f.id}] ${f.name}${f.risk !== 'none' ? `  ความเสี่ยง: ${f.risk}${f.riskConfirmed ? ' (ยืนยันแล้ว)' : ' (รอยืนยัน)'}` : ''}`);
      for (const j of d.journeys.filter(x => x.featureId === f.id)) {
        const tcs = d.testCases.filter(t => t.journeyId === j.id);
        console.log(`  - ${j.id} ${j.approved ? 'ยืนยันแล้ว' : 'รอยืนยัน'} (${j.status}, ${j.priority}, by ${j.createdBy}) ${j.title}  test cases: ${tcs.length}${tcs.some(t => t.locked) ? ' (มีล็อก)' : ''}`);
      }
    }
    const needTests = d.journeys.filter(j => j.approved && !d.testCases.some(t => t.journeyId === j.id));
    console.log(`\nJourney ที่ยืนยันแล้วแต่ยังไม่มี test case: ${needTests.length ? needTests.map(j => j.id).join(', ') : 'ไม่มี'}`);
    console.log(`จำนวนรอบที่รันแล้ว: ${d.runs.length}`);
  } else if (cmd === 'next') {
    const { printNext } = await import('./next.mjs');
    printNext(readData(DATA), DATA);
  } else {
    console.log('คำสั่ง: init | upsert | lock | review | reason | ack | migrate | status | next   (เพิ่ม --data path ได้)');
    process.exit(cmd ? 1 : 0);
  }
}

main().catch(e => fail(e instanceof PermissionError ? e.message : `ผิดพลาด: ${e.message}`));

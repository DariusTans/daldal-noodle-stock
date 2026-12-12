// What the AI may change in data.json. Every AI write goes through these functions
// (via data.mjs). People change protected fields through the dashboard (actions.mjs).
import { normalize, nextId, effectiveLevel, hashExpectLines } from './lib.mjs';

export class PermissionError extends Error {}

const PROTECTED_JOURNEY = ['title', 'expected', 'priority', 'steps', 'approved'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function upsertList(list, items, prefix, defaults, now, { forceOnNew = {}, guard } = {}) {
  const added = [], updated = [];
  for (const raw of items || []) {
    const item = { ...raw };
    const existing = item.id && list.find(x => x.id === item.id);
    if (existing) {
      guard?.(existing, item);
      Object.assign(existing, item, { updatedAt: now });
      updated.push(existing.id);
    } else {
      item.id ||= nextId(list, prefix);
      list.push({ ...defaults, ...item, ...forceOnNew, createdAt: item.createdAt || now });
      added.push(item.id);
    }
  }
  return { added, updated };
}

export function applyAiUpsert(input, changes = {}, now = new Date().toISOString()) {
  const data = normalize(input);
  if (changes.runs) throw new PermissionError('AI บันทึกผลการทดสอบเองไม่ได้ ผลต้องมาจาก record-results.mjs เท่านั้น');
  if (changes.requests || changes.feedback) throw new PermissionError('คำขอและคำติชมแก้ผ่านคำสั่ง reason / ack เท่านั้น');
  for (const f of changes.features || []) {
    if ('riskConfirmed' in f && f.riskConfirmed !== false) throw new PermissionError(`AI ยืนยันความเสี่ยงของ ${f.id || f.name} เองไม่ได้ ต้องให้เจ้าของแอปกดยืนยันใน dashboard`);
  }
  for (const t of changes.testCases || []) {
    if ('locked' in t || 'lockHash' in t || 'redRunId' in t || 'lockedAt' in t) {
      const cur = t.id && data.testCases.find(x => x.id === t.id);
      if (t.locked === false || (cur?.locked && ('lockHash' in t || 'locked' in t))) throw new PermissionError(`ปลดล็อกหรือแก้การล็อกของ ${t.id} ผ่าน upsert ไม่ได้ ถ้าต้องเปลี่ยนผลที่ควรได้ ให้ส่งคำขอให้เจ้าของแอปตัดสิน`);
      if (t.locked === true) throw new PermissionError('ล็อกเทสต์ด้วยคำสั่ง data.mjs lock เท่านั้น');
    }
  }
  if (changes.project) {
    const { level, signoffs, ...rest } = changes.project;
    if (signoffs) throw new PermissionError('การรับงานทำได้จาก dashboard เท่านั้น');
    if (level !== undefined && level !== data.project.level) {
      // tf-setup records the owner's answer once, right after init. After that only the dashboard changes it.
      if (data.rev > 1) throw new PermissionError('เปลี่ยนระดับความเข้มงวดได้จาก dashboard เท่านั้น');
      if (!['fast', 'standard', 'strict'].includes(level)) throw new PermissionError('ระดับต้องเป็น fast, standard หรือ strict');
      data.project.level = level;
    }
    Object.assign(data.project, rest);
  }
  const report = {};
  report.features = upsertList(data.features, (changes.features || []).map(f => { const { riskConfirmed, ...r } = f; return r; }), 'F',
    { source: 'ai', description: '', routes: [], code: [], risk: 'none', riskConfirmed: false }, now);
  const featureIds = new Set(data.features.map(f => f.id));
  for (const j of changes.journeys || []) if (j.featureId && !featureIds.has(j.featureId)) throw new PermissionError(`journey อ้าง feature ที่ไม่มี: ${j.featureId}`);
  report.journeys = upsertList(data.journeys, changes.journeys, 'J',
    { status: 'ready', priority: 'medium', steps: [], expected: '', persona: '' }, now, {
      forceOnNew: { approved: false, approvedAt: null, approvedBy: null, createdBy: 'ai' },
      guard(existing, item) {
        if ('approved' in item && item.approved !== existing.approved) throw new PermissionError(`AI ยืนยัน journey ${existing.id} เองไม่ได้ ต้องให้เจ้าของแอปกดยืนยันใน dashboard`);
        if (existing.approved) {
          for (const k of PROTECTED_JOURNEY) if (k in item && !same(item[k], existing[k])) {
            throw new PermissionError(`journey ${existing.id} ถูกยืนยันแล้ว AI แก้ "${k}" ไม่ได้ ถ้าต้องเปลี่ยน ให้บอกเจ้าของแอปให้แก้ใน dashboard`);
          }
        }
        for (const k of ['approvedAt', 'approvedBy', 'createdBy']) delete item[k];
      },
    });
  const journeyIds = new Set(data.journeys.map(j => j.id));
  for (const t of changes.testCases || []) if (t.journeyId && !journeyIds.has(t.journeyId)) throw new PermissionError(`test case อ้าง journey ที่ไม่มี: ${t.journeyId}`);
  report.testCases = upsertList(data.testCases, changes.testCases, 'TC',
    { type: 'happy', layer: 'browser', file: '', fixHint: '' }, now,
    { forceOnNew: { locked: false, lockedAt: null, lockHash: null, redRunId: null } });
  for (const t of data.testCases) {
    const j = data.journeys.find(x => x.id === t.journeyId);
    if (j && j.status === 'draft') j.status = 'ready';
    if (!t.featureId && j) t.featureId = j.featureId;
  }
  return { data, report };
}

export function lockTestCase(input, tcId, runId, fileSource, now = new Date().toISOString()) {
  const data = normalize(input);
  const tc = data.testCases.find(t => t.id === tcId);
  if (!tc) throw new PermissionError(`ไม่พบ ${tcId}`);
  const run = data.runs.find(r => r.id === runId);
  const result = run?.results?.find(r => r.testCaseId === tcId);
  if (!result || result.status !== 'failed') throw new PermissionError(`ล็อก ${tcId} ไม่ได้ เพราะยังไม่มีหลักฐานว่าเทสต์นี้ FAIL ก่อนใน ${runId}`);
  const journey = data.journeys.find(j => j.id === tc.journeyId);
  if (effectiveLevel(data, journey) === 'fast') throw new PermissionError('ระดับเร็วไม่ล็อกเทสต์');
  const clash = data.testCases.find(t => t.id !== tcId && t.file === tc.file && t.locked && t.redRunId !== runId);
  if (clash) throw new PermissionError(`ไฟล์ ${tc.file} มีเทสต์ที่ล็อกไว้แล้ว (${clash.id}) ให้เขียนเทสต์ใหม่ในไฟล์ใหม่`);
  Object.assign(tc, { locked: true, lockedAt: now, redRunId: runId, lockHash: hashExpectLines(fileSource) });
  return data;
}

export function addReview(input, ofRunId, warnings = [], now = new Date().toISOString()) {
  const data = normalize(input);
  if (!data.runs.some(r => r.id === ofRunId)) throw new PermissionError(`ไม่พบ ${ofRunId}`);
  const runId = nextId(data.runs, 'R');
  data.runs.push({
    id: runId, kind: 'review', reviewOf: ofRunId, startedAt: now, finishedAt: now,
    level: data.project.level, warnings: warnings.map(w => ({ code: String(w.code || 'review'), text: String(w.text || ''), ...(w.testCaseId ? { testCaseId: w.testCaseId } : {}) })),
    results: [], summary: { total: 0 },
  });
  return { data, runId };
}

export function setRequestReason(input, qId, text) {
  const data = normalize(input);
  const q = data.requests.find(r => r.id === qId);
  if (!q) throw new PermissionError(`ไม่พบ ${qId}`);
  q.reason = String(text || '');
  return data;
}

export function ackFeedback(input, fbId) {
  const data = normalize(input);
  const fb = data.feedback.find(f => f.id === fbId);
  if (!fb) throw new PermissionError(`ไม่พบ ${fbId}`);
  fb.consumed = true;
  return data;
}

// Pure hook decisions. The hook CLIs read stdin, load data/session, call these, and apply effects.
// Hooks are guard rails, not security: when something is off (no data, unreadable data), allow.
import { toRel, expectLines, hashExpectLines, effectiveLevel } from '../lib.mjs';
import { isAppCode } from '../session.mjs';
import { WARNING_TH } from '../../dashboard/logic.mjs';

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const PROTECTED = [/^\.tf-kit\/data\.json/, /^\.tf-kit\/session\.json/, /^\.tf-kit\/artifacts\//];
const WRITE_OPS = /(>|\bsed\s+-i|\bmv\b|\brm\b|\btee\b|\bcp\b|\bperl\s+-p?i|Set-Content|Out-File|Remove-Item|Move-Item|Copy-Item)/;

export const MSG = {
  fullE2e: 'กำลังทดสอบเต็มรอบ ห้ามแก้ไฟล์ระหว่างรัน ถ้าเจอปัญหา ให้หยุดแล้วรายงานตามจริง',
  protected: 'ไฟล์นี้แก้ได้ผ่านสคริปต์ของ tf-kit เท่านั้น ใช้ node .claude/tf-kit/scripts/data.mjs',
  actions: 'ปุ่มใน dashboard มีไว้ให้คนกดเท่านั้น AI ห้ามเรียกแทน ให้บอกเจ้าของแอปให้กดเอง',
  bashLocked: 'คำสั่งนี้จะแก้ไฟล์เทสต์ที่ล็อกไว้ หรือไฟล์ข้อมูลของ tf-kit ซึ่งห้ามแก้ด้วยคำสั่ง shell ถ้าต้องแก้ selector ให้ใช้เครื่องมือแก้ไฟล์ตามปกติ',
  expect: q => `เทสต์นี้ล็อกไว้ การแก้นี้เปลี่ยนผลที่ควรได้ ระบบส่งคำขอ ${q} ไปให้เจ้าของแอปตัดสินแล้ว บอกเหตุผลด้วย node .claude/tf-kit/scripts/data.mjs reason ${q} --text "..." แล้วรอคำตัดสิน ระหว่างนี้ให้แก้โค้ดของแอปแทนการแก้เทสต์`,
};

const sortedEq = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

function editsOf(input) {
  const ti = input.tool_input || {};
  if (input.tool_name === 'Edit') return [{ old: ti.old_string || '', new: ti.new_string || '' }];
  if (input.tool_name === 'MultiEdit') return (ti.edits || []).map(e => ({ old: e.old_string || '', new: e.new_string || '' }));
  return null;
}

function touchesExpect(input, currentSource) {
  const edits = editsOf(input);
  if (edits) return { touches: edits.some(e => !sortedEq(expectLines(e.old), expectLines(e.new))), diff: { old: edits.map(e => e.old).join('\n'), new: edits.map(e => e.new).join('\n') } };
  const next = input.tool_input?.content ?? '';
  return { touches: hashExpectLines(currentSource || '') !== hashExpectLines(next), diff: { old: currentSource || '', new: next } };
}

export function decidePreTool(input, ctx) {
  const { projectDir, data, session = {}, readFile = () => null } = ctx;
  if (!data) return { allow: true };
  const tool = input.tool_name;
  if (FILE_TOOLS.has(tool)) {
    if (session.mode === 'full-e2e') return { allow: false, message: MSG.fullE2e };
    const rel = toRel(projectDir, input.tool_input?.file_path || input.tool_input?.notebook_path || '');
    if (PROTECTED.some(re => re.test(rel))) return { allow: false, message: MSG.protected };
    const locked = data.testCases.filter(t => t.locked && t.file === rel);
    if (locked.length && tool !== 'NotebookEdit') {
      const { touches, diff } = touchesExpect(input, readFile(rel));
      if (!touches) return { allow: true };
      const approved = data.requests.find(q => q.type === 'expect-change' && q.file === rel && q.status === 'approved' && !q.consumed);
      if (approved) return { allow: true, effects: { consumeRequestId: approved.id } };
      const open = data.requests.find(q => q.type === 'expect-change' && q.file === rel && q.status === 'open' && q.diff?.old === diff.old && q.diff?.new === diff.new);
      if (open) return { allow: false, message: MSG.expect(open.id) };
      const tc = locked[0];
      return {
        allow: false,
        message: MSG.expect('Q-xxx'),
        effects: { newRequest: { type: 'expect-change', testCaseId: tc.id, journeyId: tc.journeyId, file: rel, diff, reason: '', status: 'open' } },
      };
    }
    return { allow: true };
  }
  if (tool === 'Bash') {
    const cmd = String(input.tool_input?.command || '');
    const norm = cmd.replace(/\\/g, '/');
    if (/\/api\/actions/.test(norm)) return { allow: false, message: MSG.actions };
    if (!/\.claude\/tf-kit\/scripts\//.test(norm) && WRITE_OPS.test(norm)) {
      const lockedFiles = [...new Set(data.testCases.filter(t => t.locked && t.file).map(t => t.file))];
      const mentionsProtected = /\.tf-kit\/(data\.json|session\.json|artifacts)/.test(norm);
      if (mentionsProtected || lockedFiles.some(f => norm.includes(f))) return { allow: false, message: MSG.bashLocked };
    }
    return { allow: true, effects: { bashSnapshot: true } };
  }
  return { allow: true };
}

const porcelainPaths = text => new Map(String(text || '').split(/\r?\n/).filter(Boolean).map(l => {
  const p = l.slice(3).split(' -> ').pop().replace(/^"|"$/g, '');
  return [l, p];
}));

export function postToolEffects(input, ctx) {
  const { projectDir, data, session = {}, porcelainNow = null } = ctx;
  const out = { changed: [], transcriptPath: input.transcript_path || null };
  if (FILE_TOOLS.has(input.tool_name)) {
    const p = input.tool_input?.file_path || input.tool_input?.notebook_path;
    if (p) out.changed.push(toRel(projectDir, p));
  } else if (input.tool_name === 'Bash' && porcelainNow !== null && session.bashSnapshot !== null && session.bashSnapshot !== undefined) {
    const before = porcelainPaths(session.bashSnapshot);
    for (const [line, p] of porcelainPaths(porcelainNow)) if (!before.has(line)) out.changed.push(p);
  }
  if (session.consumeRequestId && data) {
    const q = data.requests.find(r => r.id === session.consumeRequestId);
    if (q) { out.recomputeLockFor = q.file; out.consumeRequestId = q.id; }
  }
  return out;
}

const STOP = {
  verify: 'ยังไม่ได้ verify งานที่แก้ ให้รัน tf-verify ก่อนจบ (ต้องมีการรันเทสต์หลังแก้โค้ดล่าสุด ผลไม่ผ่านก็บันทึกได้ แต่ต้องรายงานตามจริง)',
  review: 'งานนี้แตะ journey สำคัญ ให้รัน tf-review ก่อนจบ',
};

function needsReview(data, j) {
  const lvl = effectiveLevel(data, j);
  return lvl === 'strict' || (lvl === 'standard' && j.priority === 'high');
}

export function decideStop(input, data, session = {}) {
  if (!data) return { block: false, sessionPatch: {} };
  const t = s => new Date(s || 0).getTime();
  const lastVerify = data.runs.filter(r => r.kind === 'verify').sort((a, b) => t(a.startedAt) - t(b.startedAt)).pop();
  const needVerify = !!session.lastCodeChangeAt && (!lastVerify || t(session.lastCodeChangeAt) > t(lastVerify.startedAt));
  const affected = new Set(lastVerify?.affectedFeatures || []);
  const needReview = !needVerify && !!lastVerify && !data.runs.some(r => r.reviewOf === lastVerify.id)
    && data.journeys.some(j => j.approved && affected.has(j.featureId) && needsReview(data, j));
  if (!needVerify && !needReview) return { block: false, sessionPatch: { stopBlocks: 0 } };
  const blocks = session.stopBlocks || 0;
  if (blocks < 2) return { block: true, message: needVerify ? STOP.verify : STOP.review, sessionPatch: { stopBlocks: blocks + 1 } };
  const code = 'ended-without-verify';
  return {
    block: false,
    sessionPatch: { stopBlocks: 0, pendingWarnings: [...(session.pendingWarnings || []), { code, text: needVerify ? WARNING_TH[code] : 'AI จบงานโดยยังไม่ได้ให้ตรวจการโกงเทสต์' }] },
  };
}

// Fallback for agents without Claude Code hooks: the same two rules, checked at commit time.
export const COMMIT_MSG = {
  locked: f => `ไฟล์ ${f} มีเทสต์ที่ล็อกไว้ และการแก้นี้เปลี่ยนผลที่ควรได้ (บรรทัด expect) ต้องให้เจ้าของแอปอนุมัติคำขอใน dashboard ก่อน`,
  verify: 'ยังไม่ได้ verify งานที่แก้ รัน tf-verify แล้วค่อย commit',
};

export function decideCommit(data, staged, lastVerifyAt, mtimes = {}) {
  if (!data) return { block: false };
  const t = s => (s ? new Date(s).getTime() : 0);
  for (const f of staged || []) {
    const rel = toRel('', f.path);
    const locked = data.testCases.some(tc => tc.locked && tc.file === rel);
    if (locked && f.oldSource != null && hashExpectLines(f.oldSource) !== hashExpectLines(f.newSource || '')) {
      const ok = data.requests.some(q => q.type === 'expect-change' && q.file === rel && q.status === 'approved');
      if (!ok) return { block: true, message: COMMIT_MSG.locked(rel) };
    }
  }
  const stale = (staged || []).some(f => isAppCode(toRel('', f.path)) && (!lastVerifyAt || t(mtimes[f.path]) > t(lastVerifyAt)));
  return stale ? { block: true, message: COMMIT_MSG.verify } : { block: false };
}

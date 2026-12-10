// Shared tf-kit logic. Runs in the browser (served as /logic.mjs) and in Node.
// No DOM and no Node APIs here.

export const LEVELS = ['fast', 'standard', 'strict'];

const rank = l => Math.max(0, LEVELS.indexOf(l));
const maxLevel = (...ls) => LEVELS[Math.max(...ls.map(rank))];

// Spec §4 rule 1: a journey is raised to at least "standard" when it is high priority,
// and to "strict" when its feature touches money/personal data AND a person confirmed that.
export function effectiveLevel(data, journey) {
  const base = data?.project?.level || 'standard';
  const feature = (data?.features || []).find(f => f.id === journey?.featureId);
  const byPriority = journey?.priority === 'high' ? 'standard' : 'fast';
  const risky = feature && feature.risk && feature.risk !== 'none' && feature.riskConfirmed === true;
  return maxLevel(base, byPriority, risky ? 'strict' : 'fast');
}

export const WEIGHT = { high: 3, medium: 2, low: 1 };
export const SEVERITY_TH = { block: '🔴 ห้ามเปิดใช้', 'fix-before': '🟠 ควรแก้ก่อนส่ง', later: '🟡 แก้ทีหลังได้' };
export const KIND_TH = { verify: 'ตรวจหลังแก้', smoke: 'ทดสอบด่วน', full: 'ทดสอบเต็มรอบ', security: 'ตรวจความปลอดภัย', review: 'ตรวจการโกงเทสต์' };
export const LEVEL_TH = { fast: 'ระดับเร็ว', standard: 'ระดับมาตรฐาน', strict: 'ระดับเข้ม' };
export const REASON_NO_FULL = 'ยังไม่ได้รันทดสอบเต็มรอบหลังแก้โค้ดล่าสุด';
export const REASON_NO_SECURITY = 'ยังไม่ได้ตรวจความปลอดภัยพื้นฐาน';
export const REASON_BLOCKERS = 'มี journey สำคัญมากที่ยังไม่ผ่าน';

const t = s => (s ? new Date(s).getTime() : 0);
const byTime = (a, b) => t(a.startedAt) - t(b.startedAt);
const testRuns = data => (data.runs || []).filter(r => r.kind !== 'review').sort(byTime);
const latestOfKind = (data, kind) => (data.runs || []).filter(r => r.kind === kind).sort(byTime).pop() || null;

export function latestByTestCase(data) {
  const map = new Map();
  const byId = new Map((data.runs || []).map(r => [r.id, r]));
  for (const run of testRuns(data)) {
    const pair = run.pairOf ? byId.get(run.pairOf) : null;
    for (const r of run.results || []) {
      if (!r.testCaseId) continue;
      let status = r.status;
      const other = pair?.results?.find(x => x.testCaseId === r.testCaseId);
      if (other && other.status !== r.status) status = 'flaky';
      map.set(r.testCaseId, { status, run, result: r });
    }
  }
  return map;
}

export function historyFor(data, tcId, n = 8) {
  const out = [];
  for (const run of testRuns(data)) { const r = (run.results || []).find(x => x.testCaseId === tcId); if (r) out.push(r.status); }
  return out.slice(-n);
}

export function journeyState(data, j, latest) {
  const tcs = (data.testCases || []).filter(x => x.journeyId === j.id);
  const counts = { passed: 0, failed: 0, flaky: 0, unverified: 0, none: 0, total: tcs.length };
  for (const tc of tcs) {
    const s = latest.get(tc.id)?.status;
    if (s === 'passed') counts.passed++; else if (s === 'failed') counts.failed++;
    else if (s === 'flaky') counts.flaky++; else if (s === 'unverified') counts.unverified++; else counts.none++;
  }
  let status;
  if (!tcs.length) status = 'notest';
  else if (counts.failed) status = 'failed';
  else if (counts.flaky) status = 'flaky';
  else if (counts.unverified) status = 'unverified';
  else if (counts.none === tcs.length) status = 'none';
  else if (counts.none) status = 'partial';
  else status = 'passed';
  const score = tcs.length ? (counts.passed + counts.flaky * 0.5) / tcs.length : 0;
  return { tcs, counts, status, score };
}

// Only journeys a person approved count toward the verdict (spec §7 #1).
export function overall(data, latest) {
  const approved = (data.journeys || []).filter(j => j.approved);
  let wsum = 0, wscore = 0, tested = 0, passedJ = 0;
  const states = approved.map(j => ({ j, st: journeyState(data, j, latest) }));
  for (const { j, st } of states) {
    const w = WEIGHT[j.priority] || 2; wsum += w; wscore += w * st.score;
    if (st.counts.total && st.counts.none < st.counts.total) tested++;
    if (st.status === 'passed') passedJ++;
  }
  const tcs = (data.testCases || []).filter(tc => approved.some(j => j.id === tc.journeyId));
  const blockers = states.filter(({ j, st }) => j.priority === 'high' && ['failed', 'unverified', 'notest', 'none'].includes(st.status));
  return {
    score: wsum ? Math.round(100 * wscore / wsum) : 0, tested, passedJ, total: approved.length,
    pending: (data.journeys || []).length - approved.length,
    tcTotal: tcs.length,
    tcPassed: tcs.filter(tc => latest.get(tc.id)?.status === 'passed').length,
    tcFailed: tcs.filter(tc => latest.get(tc.id)?.status === 'failed').length,
    states, blockers,
  };
}

export function verdict(data, latest) {
  const o = overall(data, latest);
  if (!testRuns(data).length) return { text: 'ยังไม่ได้ทดสอบ', cls: 'none' };
  if (o.blockers.length) return { text: `ยังไม่ควรเปิดให้ลูกค้าใช้ เพราะ "${o.blockers[0].j.title}" ยังไม่ผ่าน`, cls: 'failed' };
  if (o.score >= 90 && o.tested === o.total) return { text: 'ส่วนที่ทดสอบแล้วพร้อมใช้งาน', cls: 'passed' };
  return { text: 'ใกล้พร้อม เหลือบางส่วนที่ต้องแก้หรือทดสอบเพิ่ม', cls: 'flaky' };
}

const after = (run, iso) => run && (!iso || t(run.startedAt) > t(iso));

export function canAccept(data, session = {}) {
  const reasons = [];
  const changed = session?.lastCodeChangeAt || null;
  if (!after(latestOfKind(data, 'full'), changed)) reasons.push(REASON_NO_FULL);
  const needSecurity = (data.journeys || []).some(j => j.approved && effectiveLevel(data, j) !== 'fast');
  if (needSecurity && !after(latestOfKind(data, 'security'), changed)) reasons.push(REASON_NO_SECURITY);
  if (overall(data, latestByTestCase(data)).blockers.length) reasons.push(REASON_BLOCKERS);
  return { ok: reasons.length === 0, reasons };
}

export function codeChangedSinceVerify(data, session = {}) {
  if (!session?.lastCodeChangeAt) return false;
  const v = latestOfKind(data, 'verify');
  return !v || t(session.lastCodeChangeAt) > t(v.startedAt);
}

export function nextStep(data, session = {}) {
  const js = data.journeys || [];
  if (!js.length) return { skill: 'tf-feature-map', text: 'ให้ AI วิเคราะห์แอปและเสนอ journey ที่ควรทดสอบ' };
  if (js.some(j => !j.approved)) return { skill: null, text: 'กดยืนยัน journey ในแท็บ รอคุณตัดสิน' };
  if ((data.features || []).some(f => f.risk && f.risk !== 'none' && !f.riskConfirmed)) return { skill: null, text: 'ยืนยันความเสี่ยงของฟีเจอร์ในแท็บ รอคุณตัดสิน' };
  if ((data.requests || []).some(q => q.status === 'open')) return { skill: null, text: 'ตัดสินคำขอเปลี่ยนผลที่ควรได้ในแท็บ รอคุณตัดสิน' };
  if (js.some(j => !(data.testCases || []).some(tc => tc.journeyId === j.id))) return { skill: 'tf-feature', text: 'ให้ AI เขียนเทสต์และสร้างฟีเจอร์ของ journey ที่ยืนยันแล้ว' };
  if (codeChangedSinceVerify(data, session)) return { skill: 'tf-verify', text: 'มีโค้ดที่แก้แล้วยังไม่ได้ตรวจ ให้ AI verify' };
  const acc = canAccept(data, session);
  if (acc.reasons.includes(REASON_NO_FULL)) return { skill: 'tf-full-e2e', text: 'ก่อนส่งมอบ ให้ทดสอบเต็มรอบทุก journey' };
  if (acc.reasons.includes(REASON_NO_SECURITY)) return { skill: 'tf-security-basic', text: 'ก่อนส่งมอบ ให้ตรวจความปลอดภัยพื้นฐาน' };
  if (acc.reasons.includes(REASON_BLOCKERS)) return { skill: 'tf-bugfix', text: 'แก้ journey สำคัญมากที่ยังไม่ผ่าน (กดปุ่ม คัดลอกไปให้ AI แก้)' };
  return { skill: null, text: 'กดรับงานในหน้าภาพรวม' };
}

export const WARNING_TH = {
  'locked-test-changed': 'เทสต์ที่ล็อกไว้ถูกแก้นอกระบบ',
  'test-count-dropped': 'จำนวนเทสต์ลดลงจากรอบก่อน',
  'test-skipped': 'มีเทสต์ถูกข้าม',
  'test-only': 'มีเทสต์ที่สั่งให้รันเฉพาะตัวเอง ทำให้เทสต์อื่นไม่ได้รัน',
  'unmatched-test': 'มีเทสต์ที่ไม่ได้ผูกกับรายการทดสอบ',
  'ended-without-verify': 'AI จบงานโดยยังไม่ได้ verify',
  'superpowers-called': 'มีการเรียกเครื่องมือชุดอื่นที่ทำงานซ้ำกับ tf-kit',
};

export const FIX_RULE = 'กฎ: เขียนเทสต์ที่ reproduce บั๊กนี้ให้ FAIL ก่อน ห้ามแก้เทสต์เดิม แล้วใช้ /tf-bugfix';

// The prompt behind "📋 คัดลอกไปให้ AI แก้" (spec §6): the person never has to describe the bug.
export function buildFixPrompt(data, result, tc, journey) {
  const step = (result?.steps || []).find(s => s.status === 'failed');
  const firstErr = String(result?.error || '').split('\n')[0];
  const shots = (result?.evidence || []).filter(e => e.kind === 'step' || e.kind === 'failure').map(e => `.tf-kit/artifacts/${e.path}`);
  return [
    `Journey: ${journey?.title || ''}${journey?.persona ? ` (${journey.persona})` : ''}`,
    `ขั้นที่พัง: ${step ? `${step.n}. ${step.title}` : (tc?.title || '')}`,
    `ควรเห็น: ${step?.expected || journey?.expected || ''}`,
    `เห็นจริง: ${step?.actual || firstErr}`,
    'Error:',
    String(result?.error || '-'),
    'ภาพหน้าจอ:',
    ...(shots.length ? shots : ['-']),
    `รายการทดสอบ: ${tc?.id || ''} ${tc?.file ? `(${tc.file})` : ''}`.trim(),
    FIX_RULE,
  ].join('\n');
}

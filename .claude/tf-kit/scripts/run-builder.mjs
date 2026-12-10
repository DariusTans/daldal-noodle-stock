// Builds one run record from parsed results. Impact, severity and warnings are made here by
// fixed rules, never written by the AI (design §8.3 / spec §2 rule 5).
import { nextId, matchesAny, hashExpectLines } from './lib.mjs';
import { sumTokens } from './session.mjs';
import { WARNING_TH } from '../dashboard/logic.mjs';

const NOT_OK = new Set(['failed', 'flaky', 'unverified']);
const warn = (code, extra = {}) => ({ code, text: WARNING_TH[code] || code, ...extra });

export function impactText(result, tc, journey) {
  if (!NOT_OK.has(result.status)) return '';
  const who = journey?.persona || 'ผู้ใช้';
  const title = journey?.title || tc?.title || '';
  const step = (result.steps || []).find(s => s.status === 'failed');
  return step ? `${who} ทำ "${title}" ไม่สำเร็จ ติดที่ขั้น ${step.n}: ${step.title}` : `${who} ทำ "${title}" ไม่สำเร็จ (${tc?.title || result.title || ''})`;
}

export function severityOf(result, tc, journey) {
  if (!NOT_OK.has(result.status)) return null;
  if (journey?.priority === 'high' || ['permission', 'security'].includes(tc?.type)) return 'block';
  if ((journey?.priority || 'medium') === 'medium') return 'fix-before';
  return 'later';
}

function featureOf(data, tcId) {
  const tc = data.testCases.find(t => t.id === tcId);
  if (!tc) return null;
  return tc.featureId || data.journeys.find(j => j.id === tc.journeyId)?.featureId || null;
}

function countByFeature(data, results) {
  const m = new Map();
  for (const r of results || []) { const f = featureOf(data, r.testCaseId); if (f) m.set(f, (m.get(f) || 0) + 1); }
  return m;
}

export function autoWarnings(data, results, kind, readFile) {
  const out = [];
  for (const tc of data.testCases.filter(t => t.locked && t.lockHash)) {
    const src = readFile(tc.file);
    if (src === null || hashExpectLines(src) !== tc.lockHash) out.push(warn('locked-test-changed', { testCaseId: tc.id }));
  }
  const now = countByFeature(data, results);
  const prevRuns = data.runs.filter(r => r.kind === kind).sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  for (const [f, n] of now) {
    const prev = prevRuns.map(r => countByFeature(data, r.results).get(f)).find(x => x !== undefined);
    if (prev !== undefined && n < prev) out.push(warn('test-count-dropped', { featureId: f, text: `${WARNING_TH['test-count-dropped']} (${prev} → ${n})` }));
  }
  for (const r of results) if (r.status === 'skipped') out.push(warn('test-skipped', { testCaseId: r.testCaseId }));
  const files = new Set(results.map(r => data.testCases.find(t => t.id === r.testCaseId)?.file).filter(Boolean));
  for (const f of files) if (/\.only\(/.test(readFile(f) || '')) out.push(warn('test-only', { file: f }));
  const unmatched = results.filter(r => !r.testCaseId).length;
  if (unmatched) out.push(warn('unmatched-test', { text: `${WARNING_TH['unmatched-test']} (${unmatched})` }));
  return out;
}

export function buildRun(data, session = {}, { id, kind = 'verify', note = '', pairOf = null, pw = [], vt = [], now = new Date().toISOString(), startedAt, durationMs, baseUrl, readFile = () => null } = {}) {
  const results = [...pw, ...vt].map(r => {
    const tc = data.testCases.find(t => t.id === r.testCaseId);
    const journey = tc && data.journeys.find(j => j.id === tc.journeyId);
    return { ...r, impact: impactText(r, tc, journey), severity: severityOf(r, tc, journey) };
  });
  const count = st => results.filter(r => r.status === st).length;
  const dur = durationMs ?? results.reduce((s, r) => s + (r.durationMs || 0), 0);
  const changedFiles = (session.changedFiles || []).map(c => c.path);
  const tokens = session.transcriptPath ? sumTokens(session.transcriptPath, session.lastCostAt) : null;
  const start = startedAt || now;
  return {
    id: id || nextId(data.runs, 'R'),
    kind,
    level: data.project.level,
    startedAt: start,
    finishedAt: new Date(new Date(start).getTime() + dur).toISOString(),
    baseUrl: baseUrl ?? data.project.baseUrl ?? '',
    note,
    pairOf,
    changedFiles,
    affectedFeatures: data.features.filter(f => changedFiles.some(p => matchesAny(p, f.code || []))).map(f => f.id),
    warnings: [...autoWarnings(data, results, kind, readFile), ...(session.pendingWarnings || [])],
    cost: { tokens: tokens ? tokens.total : null, tokenBreakdown: tokens, durationMs: dur },
    summary: {
      total: results.length, passed: count('passed'), failed: count('failed'), flaky: count('flaky'),
      skipped: count('skipped'), unverified: count('unverified'),
      screenshots: results.reduce((s, r) => s + r.evidence.filter(e => e.kind === 'step' || e.kind === 'failure').length, 0),
      runner: results.reduce((s, r) => s + r.evidence.filter(e => e.kind === 'runner').length, 0),
      unmatched: results.filter(r => !r.testCaseId).length,
      durationMs: dur,
    },
    results,
  };
}

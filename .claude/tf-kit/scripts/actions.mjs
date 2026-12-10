// What a person can do from the dashboard. One function per button; the server checks rev and headers.
import { normalize, nextId, LEVELS } from './lib.mjs';
import { canAccept } from '../dashboard/logic.mjs';

export class ActionError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const need = (cond, msg, status = 400) => { if (!cond) throw new ActionError(msg, status); };
const findJ = (d, id) => { const j = d.journeys.find(x => x.id === id); need(j, `ไม่พบ journey ${id}`, 404); return j; };
const EDITABLE = ['featureId', 'title', 'steps', 'expected', 'priority', 'persona', 'notes'];
const pickEdits = body => Object.fromEntries(EDITABLE.filter(k => body[k] !== undefined).map(k => [k, k === 'steps' ? (body.steps || []).map(String).filter(Boolean) : body[k]]));

function featureFor(d, body, now) {
  if (body.featureId) { need(d.features.some(f => f.id === body.featureId), `ไม่พบ feature ${body.featureId}`, 404); return body.featureId; }
  const name = String(body.featureName || '').trim();
  need(name, 'เลือก feature หรือพิมพ์ชื่อ feature ใหม่');
  const existing = d.features.find(f => f.name.trim().toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const id = nextId(d.features, 'F');
  d.features.push({ id, name, description: '', source: 'user', routes: [], code: [], risk: 'none', riskConfirmed: false, createdAt: now });
  return id;
}

const ACTIONS = {
  'approve-journey'(d, body, { user, now }) {
    const j = findJ(d, body.id);
    Object.assign(j, pickEdits(body), { approved: true, approvedAt: now, approvedBy: user, updatedAt: now });
  },
  'save-journey'(d, body, { user, now }) {
    need(String(body.title || '').trim(), 'ใส่ journey ที่อยากทดสอบก่อน');
    const featureId = featureFor(d, body, now);
    const fields = { ...pickEdits(body), featureId, title: String(body.title).trim() };
    if (body.id) { Object.assign(findJ(d, body.id), fields, { updatedAt: now }); return; }
    d.journeys.push({ id: nextId(d.journeys, 'J'), priority: 'high', steps: [], expected: '', persona: '', notes: '', ...fields,
      createdBy: 'user', status: 'draft', approved: true, approvedAt: now, approvedBy: user, createdAt: now });
  },
  'delete-journey'(d, body) {
    findJ(d, body.id);
    d.journeys = d.journeys.filter(j => j.id !== body.id);
    d.testCases = d.testCases.filter(t => t.journeyId !== body.id);
  },
  'confirm-risk'(d, body, { user, now }) {
    const f = d.features.find(x => x.id === body.featureId);
    need(f, `ไม่พบ feature ${body.featureId}`, 404);
    need(['money', 'personal-data', 'none'].includes(body.risk), 'ความเสี่ยงต้องเป็น money, personal-data หรือ none');
    Object.assign(f, { risk: body.risk, riskConfirmed: true, riskConfirmedBy: user, riskConfirmedAt: now });
  },
  'decide-request'(d, body, { user, now }) {
    const q = d.requests.find(x => x.id === body.id);
    need(q, `ไม่พบคำขอ ${body.id}`, 404);
    need(q.status === 'open', 'คำขอนี้ตัดสินไปแล้ว', 409);
    need(['approved', 'rejected'].includes(body.decision), 'เลือก อนุมัติ หรือ ไม่อนุมัติ');
    Object.assign(q, { status: body.decision, decidedAt: now, decidedBy: user, note: String(body.note || '') });
  },
  signoff(d, body, { user, now, session }) {
    const full = d.runs.filter(r => r.kind === 'full').sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt)).pop();
    if (body.decision === 'accept') {
      const acc = canAccept(d, session);
      need(acc.ok, acc.reasons.join(' · '), 409);
      d.project.signoffs.push({ by: user, at: now, runId: full?.id || null, decision: 'accept' });
      return;
    }
    need(body.decision === 'sendback', 'เลือก รับงาน หรือ ส่งกลับ');
    const reason = String(body.reason || '').trim();
    need(reason, 'บอกเหตุผลที่ส่งกลับ เพื่อให้ AI รู้ว่าต้องแก้อะไร');
    const lastRun = [...d.runs].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt)).pop();
    d.project.signoffs.push({ by: user, at: now, runId: lastRun?.id || null, decision: 'sendback', reason });
    d.feedback.push({ id: nextId(d.feedback, 'FB'), runId: lastRun?.id || null, text: reason, at: now, consumed: false });
  },
  'set-level'(d, body) {
    need(LEVELS.includes(body.level), `ระดับต้องเป็น ${LEVELS.join(', ')}`);
    d.project.level = body.level;
  },
};

export const ACTION_NAMES = Object.keys(ACTIONS);

export function applyAction(input, name, body = {}, ctx = {}) {
  const fn = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : null;
  if (!fn) throw new ActionError(`ไม่รู้จักคำสั่ง ${name}`, 404);
  const d = normalize(JSON.parse(JSON.stringify(input)));
  fn(d, body, { user: ctx.user || '', now: ctx.now || new Date().toISOString(), session: ctx.session || {} });
  return d;
}

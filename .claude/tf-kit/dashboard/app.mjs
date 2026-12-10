// tf-kit dashboard. Reads /api/data, writes only through /api/actions/<name>.
import {
  latestByTestCase, historyFor, journeyState, overall, verdict, canAccept, nextStep,
  SEVERITY_TH, KIND_TH, LEVEL_TH, WARNING_TH, effectiveLevel, buildFixPrompt,
} from '/logic.mjs';

let state = null;          // { data, session, user }
let data = null;
let editing = false;       // pause live refresh while the user types in a form
let editId = null;         // journey being edited in the form
let approveAfterEdit = false;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = iso => { if (!iso) return '-'; const d = new Date(iso); return isNaN(d) ? '-' : d.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }); };
const fmtDur = ms => {
  if (!ms) return '-';
  if (ms < 1000) return ms + ' ms';
  if (ms < 60000) return (ms / 1000).toFixed(1) + ' วิ';
  const m = Math.floor(ms / 60000), s = Math.round((ms % 60000) / 1000);
  return s ? `${m} นาที ${s} วิ` : `${m} นาที`;
};
const fmtNum = n => (n === null || n === undefined ? 'ไม่ทราบ' : Number(n).toLocaleString('en-US'));
const PRIORITY_TH = { high: 'สำคัญมาก', medium: 'ปานกลาง', low: 'ต่ำ' };
const TYPE_TH = { happy: 'ใช้งานปกติ', negative: 'กรอกผิด/ข้อมูลไม่ถูก', edge: 'กรณีขอบ', permission: 'สิทธิ์/ข้อมูลคนอื่น', network: 'เน็ตช้า/หลุด', security: 'ความปลอดภัย' };
const STATUS_TH = { passed: 'ผ่าน (มีหลักฐาน)', failed: 'ไม่ผ่าน', flaky: 'ผลไม่นิ่ง (รันซ้ำแล้วได้ผลไม่เหมือนเดิม)', unverified: 'ผ่านแต่ไม่มีหลักฐาน', skipped: 'ข้าม', partial: 'ทดสอบบางส่วน', none: 'ยังไม่ทดสอบ', notest: 'ยังไม่มีเทสต์' };
const RISK_TH = { money: 'เงิน', 'personal-data': 'ข้อมูลส่วนตัว' };
const AI = '<span class="ai">💬 ความเห็น AI</span>';
const TABS = ['overview', 'decide', 'journeys', 'add', 'runs'];

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3500); }
function chip(status, label) { const cls = status === 'notest' ? 'none' : status; return `<span class="chip s-${cls}">${esc(label || STATUS_TH[status] || status)}</span>`; }
const journeyTitle = id => data.journeys.find(j => j.id === id)?.title || '';
const featureName = id => data.features.find(f => f.id === id)?.name || 'ไม่ระบุ feature';
const devDetails = inner => inner ? `<details class="dev"><summary>รายละเอียดสำหรับ AI / dev</summary>${inner}</details>` : '';

// ---------- writes ----------
async function api(name, body, okMsg) {
  try {
    const user = state.user || localStorage.getItem('tf-user') || '';
    const res = await fetch(`/api/actions/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-TF-Kit': '1' }, body: JSON.stringify({ ...body, rev: data.rev, user }) });
    const out = await res.json();
    if (res.status === 409 && out.error === 'conflict') { setState(out.current); toast(out.message); return false; }
    if (!res.ok) { toast(out.message || 'บันทึกไม่ได้'); return false; }
    setState(out); if (okMsg) toast(okMsg); return true;
  } catch { toast('ต่อ server ไม่ได้ ตรวจว่า server ยังรันอยู่'); return false; }
}

// ---------- decide tab ----------
function pendingItems() {
  return {
    journeys: data.journeys.filter(j => !j.approved),
    risks: data.features.filter(f => f.risk && f.risk !== 'none' && !f.riskConfirmed),
    requests: data.requests.filter(q => q.status === 'open'),
  };
}

function renderDecide() {
  const p = pendingItems();
  const n = p.journeys.length + p.risks.length + p.requests.length;
  const badge = $('[data-testid="decide-count"]');
  badge.textContent = String(n); badge.classList.toggle('zero', n === 0);
  const jHtml = p.journeys.map(j => `
    <div class="card" data-testid="pending-${esc(j.id)}">
      <div class="row"><h3>${esc(j.title)}</h3><span class="pending">รอคุณยืนยัน</span></div>
      <div class="meta"><span>${esc(featureName(j.featureId))}</span><span class="tag">${esc(PRIORITY_TH[j.priority] || j.priority)}</span>${j.persona ? `<span>ในบท "${esc(j.persona)}"</span>` : ''}<span>AI เสนอ</span></div>
      ${(j.steps || []).length ? `<ol class="steps">${j.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      <div><b class="small">ผลที่ควรได้</b> ${esc(j.expected || '-')}</div>
      <div class="small muted">ถ้ายืนยันแล้ว AI จะแก้ "ผลที่ควรได้" ของ journey นี้เองไม่ได้</div>
      <div class="row" style="justify-content:flex-start;margin-top:8px">
        <button class="btn primary" data-approve="${esc(j.id)}">ยืนยัน</button>
        <button class="btn" data-editapprove="${esc(j.id)}">แก้แล้วยืนยัน</button>
      </div>
    </div>`).join('');
  const rHtml = p.risks.map(f => `
    <div class="card row" data-testid="risk-${esc(f.id)}">
      <div>AI คิดว่าฟีเจอร์ <b>${esc(f.name)}</b> เกี่ยวกับ${esc(RISK_TH[f.risk] || f.risk)} ${AI}<div class="small muted">ถ้าใช่ journey ของฟีเจอร์นี้จะถูกทดสอบแบบเข้มงวดที่สุด</div></div>
      <div class="row"><button class="btn primary" data-risk="${esc(f.id)}" data-val="${esc(f.risk)}">ใช่</button><button class="btn" data-risk="${esc(f.id)}" data-val="none">ไม่ใช่</button></div>
    </div>`).join('');
  const qHtml = p.requests.map(q => `
    <div class="card" data-testid="request-${esc(q.id)}">
      <h3>⚠️ AI ขอเปลี่ยนผลที่ควรได้ของ "${esc(journeyTitle(q.journeyId))}" — รอคุณตัดสิน</h3>
      <div style="margin:8px 0">${AI} ${esc(q.reason || 'AI ยังไม่ได้บอกเหตุผล')}</div>
      <div class="small muted">เดิม</div><pre class="diff old">${esc(q.diff?.old || '')}</pre>
      <div class="small muted">ขอเปลี่ยนเป็น</div><pre class="diff new">${esc(q.diff?.new || '')}</pre>
      <div class="small muted">ถ้าไม่แน่ใจ ให้ไม่อนุมัติ แล้ว AI ต้องแก้แอปให้ได้ผลแบบเดิม</div>
      ${devDetails(`<div class="small">${esc(q.id)} · ${esc(q.testCaseId)} · <code>${esc(q.file)}</code></div>`)}
      <div class="row" style="justify-content:flex-start;margin-top:8px">
        <button class="btn" data-decide="${esc(q.id)}" data-val="approved">อนุมัติ</button>
        <button class="btn primary" data-decide="${esc(q.id)}" data-val="rejected">ไม่อนุมัติ</button>
      </div>
    </div>`).join('');
  const el = $('#tab-decide');
  el.innerHTML = n ? `
    ${p.journeys.length ? `<h2 class="section-title">Journey ที่ AI เสนอ รอคุณยืนยัน (${p.journeys.length})</h2><div class="list">${jHtml}</div>` : ''}
    ${p.risks.length ? `<h2 class="section-title">ความเสี่ยงของฟีเจอร์ รอคุณยืนยัน (${p.risks.length})</h2><div class="list">${rHtml}</div>` : ''}
    ${p.requests.length ? `<h2 class="section-title">คำขอเปลี่ยนผลที่ควรได้ (${p.requests.length})</h2><div class="list">${qHtml}</div>` : ''}`
    : '<div class="card empty">ไม่มีเรื่องที่รอคุณตัดสิน</div>';
  el.querySelectorAll('[data-approve]').forEach(b => b.onclick = () => api('approve-journey', { id: b.dataset.approve }, 'ยืนยัน journey แล้ว'));
  el.querySelectorAll('[data-editapprove]').forEach(b => b.onclick = () => { editId = b.dataset.editapprove; approveAfterEdit = true; editing = false; renderAdd(); selectTab('add'); });
  el.querySelectorAll('[data-risk]').forEach(b => b.onclick = () => api('confirm-risk', { featureId: b.dataset.risk, risk: b.dataset.val }, 'บันทึกความเสี่ยงแล้ว'));
  el.querySelectorAll('[data-decide]').forEach(b => b.onclick = () => api('decide-request', { id: b.dataset.decide, decision: b.dataset.val }, b.dataset.val === 'approved' ? 'อนุมัติแล้ว AI แก้ได้ 1 ครั้ง' : 'ไม่อนุมัติ AI ต้องแก้แอปแทน'));
}

// ---------- overview ----------
function renderOverview(latest) {
  const o = overall(data, latest);
  const v = verdict(data, latest);
  const runs = [...data.runs].filter(r => r.kind !== 'review').sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  const lastRun = runs[0];
  const failed = [];
  for (const { j, st } of o.states) for (const t of st.tcs) { const l = latest.get(t.id); if (l && ['failed', 'flaky', 'unverified'].includes(l.status)) failed.push({ t, l, j }); }
  const sevRank = { block: 0, 'fix-before': 1, later: 2 };
  failed.sort((a, b) => (sevRank[a.l.result.severity] ?? 3) - (sevRank[b.l.result.severity] ?? 3));
  const features = data.features.map(f => {
    const js = o.states.filter(s => s.j.featureId === f.id);
    const c = { p: 0, f: 0, w: 0, u: 0, n: 0 };
    for (const { st } of js) { c.p += st.counts.passed; c.f += st.counts.failed; c.w += st.counts.flaky; c.u += st.counts.unverified; c.n += st.counts.none; }
    const tot = c.p + c.f + c.w + c.u + c.n;
    let status = 'notest';
    if (tot) status = c.f ? 'failed' : c.w ? 'flaky' : c.u ? 'unverified' : c.n === tot ? 'none' : c.n ? 'partial' : 'passed';
    return { f, js, c, tot, status };
  });
  $('#tab-overview').innerHTML = !data.journeys.length && !data.features.length ? `
    <div class="card empty">
      <h2>ยังไม่มีข้อมูล</h2>
      <p>ใน Claude Code พิมพ์ <code>/tf-setup</code> เพื่อตั้งค่า แล้ว <code>/tf-feature-map</code> ให้ AI เสนอ journey<br>หรือไปที่แท็บ <b>+ เพิ่ม Journey</b> เพื่อบอกว่าอยากให้ทดสอบอะไร</p>
    </div>` : `
    <div class="card verdict" data-testid="verdict">
      ${chip(v.cls, ' ')}
      <div>
        <div class="big">${esc(v.text)}</div>
        <div class="muted small">${lastRun ? `ทดสอบล่าสุด ${fmtDate(lastRun.startedAt)} · ${esc(KIND_TH[lastRun.kind] || '')}` : 'ยังไม่มีผลทดสอบ'}${o.pending ? ` · มี ${o.pending} journey ที่ยังไม่ยืนยัน จึงยังไม่นับ` : ''}</div>
      </div>
    </div>
    <div id="ov-extra"></div>
    <div class="grid kpis">
      <div class="card kpi"><div class="label">คะแนนความพร้อม</div><div class="value">${o.score}<span class="small muted">/100</span></div><div class="sub" data-testid="coverage">ทดสอบแล้ว ${o.tested} จาก ${o.total} journey ที่ยืนยัน</div></div>
      <div class="card kpi"><div class="label">Journey ที่ผ่านครบ</div><div class="value">${o.passedJ}<span class="small muted">/${o.total}</span></div><div class="sub">นับเฉพาะที่คุณยืนยันแล้ว</div></div>
      <div class="card kpi"><div class="label">รายการทดสอบที่ผ่าน</div><div class="value">${o.tcPassed}<span class="small muted">/${o.tcTotal}</span></div><div class="sub">นับเฉพาะที่มีหลักฐาน</div></div>
      <div class="card kpi"><div class="label">จำนวนรอบที่ทดสอบ</div><div class="value">${runs.length}</div><div class="sub">${runs.length > 1 ? progressDelta() : 'ดูพัฒนาการได้เมื่อมี 2 รอบขึ้นไป'}</div></div>
    </div>
    ${chartRuns().length ? `<div class="card chart" style="margin-bottom:16px"><h2>พัฒนาการของแต่ละรอบ (% ที่ผ่าน · เฉพาะรอบตรวจหลังแก้และทดสอบเต็มรอบ)</h2>${chartSvg()}</div>` : ''}
    ${failed.length ? `<div class="card" style="margin-bottom:16px"><h2>สิ่งที่ต้องแก้ก่อน (${failed.length})</h2><div class="list">${failed.map(failedItem).join('')}</div></div>` : ''}
    <h2>ผลตาม Feature</h2>
    <div class="grid features">${features.map(({ f, js, c, tot, status }) => `
      <div class="card">
        <div class="row"><h3>${esc(f.name)}</h3>${chip(status)}</div>
        ${f.description ? `<div class="small muted">${esc(f.description)}</div>` : ''}
        <div class="bar" aria-label="ผ่าน ${c.p} ไม่ผ่าน ${c.f} ไม่นิ่ง ${c.w} ยังไม่ทดสอบ ${c.n}">
          ${tot ? `<span class="p" style="width:${100 * c.p / tot}%"></span><span class="w" style="width:${100 * (c.w + c.u) / tot}%"></span><span class="f" style="width:${100 * c.f / tot}%"></span>` : ''}
        </div>
        <div class="small muted">${js.length} journey · ${tot} รายการทดสอบ · ผ่าน ${c.p}${c.f ? ` · ไม่ผ่าน ${c.f}` : ''}${c.u ? ` · ไม่มีหลักฐาน ${c.u}` : ''}${c.n ? ` · ยังไม่ทดสอบ ${c.n}` : ''}</div>
      </div>`).join('') || '<div class="muted">ยังไม่มี feature</div>'}</div>`;
  renderOverviewExtra(lastRun);
  wireCopyButtons($('#tab-overview'));
}

const latestOf = kind => [...data.runs].filter(r => r.kind === kind).sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))[0] || null;

function renderOverviewExtra(lastRun) {
  const session = state.session || {};
  const step = nextStep(data, session);
  const lastVerify = latestOf('verify');
  const changed = lastVerify?.changedFiles || [];
  const names = (lastVerify?.affectedFeatures || []).map(featureName);
  const warnRuns = [lastVerify, latestOf('full')].filter(Boolean);
  const warnings = warnRuns.flatMap(r => (r.warnings || []).map(w => ({ ...w, runId: r.id })));
  const acc = canAccept(data, session);
  const lastSign = data.project.signoffs?.slice(-1)[0];
  $('#ov-extra').innerHTML = `
    <div class="card" style="margin-bottom:12px" data-testid="next-step"><b>ขั้นต่อไป:</b> ${esc(step.text)}${step.skill ? ` — พิมพ์ <code>/${esc(step.skill)}</code> ใน Claude Code` : ''}</div>
    ${lastVerify ? `<div class="card" style="margin-bottom:12px" data-testid="changes"><b>รอบแก้ล่าสุดแตะส่วนไหน:</b> ${names.length ? esc(names.join(', ')) : changed.length ? 'ไฟล์ที่แก้ไม่ได้อยู่ในฟีเจอร์ไหนที่รู้จัก' : 'ไม่ได้แก้โค้ด'}
      <div class="small muted">ถ้าส่วนอื่นนอกจากนี้พัง แปลว่าการแก้ไปกระทบส่วนที่ไม่ควรกระทบ</div>
      ${devDetails(changed.length ? `<ul class="small">${changed.map(p => `<li><code>${esc(p)}</code></li>`).join('')}</ul>` : '')}</div>` : ''}
    ${warnings.length ? `<div class="card warnbox" style="margin-bottom:12px" data-testid="warnings"><b>⚠️ สัญญาณที่ควรตรวจ (อาจมีการโกงเทสต์)</b><ul>${warnings.map(w => `<li>${esc(w.text || WARNING_TH[w.code] || w.code)}</li>`).join('')}</ul>
      ${devDetails(`<div class="small">${warnings.map(w => `${esc(w.runId)} · ${esc(w.code)}${w.testCaseId ? ` · ${esc(w.testCaseId)}` : ''}`).join('<br>')}</div>`)}</div>` : ''}
    ${lastRun ? `<div class="small muted" style="margin-bottom:12px" data-testid="cost">รอบนี้ใช้ ${fmtNum(lastRun.cost?.tokens)} token · ${fmtDur(lastRun.cost?.durationMs ?? lastRun.summary?.durationMs)} · ${esc(LEVEL_TH[lastRun.level || data.project.level] || '')}</div>` : ''}
    <div class="card" style="margin-bottom:16px" data-testid="signoff">
      <div class="row"><b>รับงานหรือส่งกลับ</b>${lastSign ? `<span class="small muted">ล่าสุด: ${lastSign.decision === 'accept' ? 'รับงาน' : 'ส่งกลับ'} โดย ${esc(lastSign.by || '-')} ${fmtDate(lastSign.at)}</span>` : ''}</div>
      ${acc.ok ? '<div class="small">ผลทดสอบครบตามเงื่อนไขแล้ว กดรับงานได้</div>' : `<div class="small">ยังรับงานไม่ได้ เพราะ<ul>${acc.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>`}
      <label class="small">เหตุผลที่ส่งกลับ <span class="hint">AI จะอ่านข้อความนี้ในรอบถัดไป</span><textarea name="sendback" style="min-height:60px"></textarea></label>
      <div class="small" role="alert" id="signMsg"></div>
      <div class="row" style="justify-content:flex-start">
        <button class="btn primary" id="btnAccept" ${acc.ok ? '' : 'disabled'}>รับงาน</button>
        <button class="btn" id="btnSendback">ส่งกลับพร้อมเหตุผล</button>
      </div>
    </div>`;
  const box = $('#ov-extra');
  box.querySelector('textarea').addEventListener('input', () => { editing = true; });
  $('#btnAccept').onclick = async () => { if (await api('signoff', { decision: 'accept' }, 'รับงานแล้ว บันทึกชื่อและเวลาไว้แล้ว')) editing = false; };
  $('#btnSendback').onclick = async () => {
    const reason = box.querySelector('textarea').value.trim();
    if (!reason) { $('#signMsg').textContent = 'บอกเหตุผลที่ส่งกลับ เพื่อให้ AI รู้ว่าต้องแก้อะไร'; $('#signMsg').style.color = 'var(--fail)'; return; }
    if (await api('signoff', { decision: 'sendback', reason }, 'ส่งกลับแล้ว AI จะเห็นเหตุผลตอนเริ่มงานรอบหน้า')) editing = false;
  };
}

function failedItem({ t, l, j }) {
  const r = l.result;
  const what = r.impact || `${j.persona || 'ผู้ใช้'} ทำ "${j.title}" ไม่สำเร็จ`;
  return `<div data-testid="fix-${esc(t.id)}">
    <div class="row"><div>${esc(what)}</div>${chip(l.status)}</div>
    <div class="small">${r.severity ? `ความร้ายแรง: <span class="sev">${esc(SEVERITY_TH[r.severity])}</span> · ` : ''}${l.status === 'unverified' ? 'ผ่าน แต่ไม่มีหลักฐาน จึงยังไม่นับ' : ''} ทำต่อ: กดปุ่มด้านล่างแล้ววางให้ AI ใน Claude Code</div>
    ${t.fixHint ? `<div class="small">${AI}${esc(t.fixHint)}</div>` : ''}
    <div class="row" style="justify-content:flex-start;margin-top:6px"><button class="btn" data-copy="${esc(t.id)}">📋 คัดลอกไปให้ AI แก้</button></div>
    ${devDetails(`<div class="small">${esc(t.id)} · ${esc(l.run.id)}</div>${r.error ? `<pre class="err">${esc(r.error)}</pre>` : ''}`)}
  </div>`;
}

function wireCopyButtons(root) {
  root.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    const tc = data.testCases.find(t => t.id === b.dataset.copy);
    const l = tc && latestByTestCase(data).get(tc.id);
    if (!l) return toast('ยังไม่มีผลทดสอบของรายการนี้');
    const journey = data.journeys.find(j => j.id === tc.journeyId);
    try { await navigator.clipboard.writeText(buildFixPrompt(data, l.result, tc, journey)); toast('คัดลอกแล้ว วางใน Claude Code ได้เลย'); }
    catch { toast('คัดลอกไม่ได้ เบราว์เซอร์ไม่อนุญาตให้เข้าถึงคลิปบอร์ด'); }
  });
  root.querySelectorAll('[data-video]').forEach(b => b.onclick = () => {
    const box = document.createElement('div'); box.className = 'lightbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.innerHTML = `<button class="btn close" type="button">ปิด</button><video controls autoplay src="/artifacts/${encodeURI(b.dataset.video)}" style="max-width:100%;max-height:calc(100vh - 110px)"></video>`;
    box.addEventListener('click', ev => { if (ev.target === box || ev.target.classList.contains('close')) box.remove(); });
    document.body.appendChild(box);
  });
}

const STEP_ICON = { passed: '✅', failed: '❌', notrun: '⏸' };

// Spec §6: a full run read like watching someone try the app (no "observations" yet).
function playbackCard(j, t, l) {
  const r = l.result;
  const firstFail = (r.steps || []).find(s => s.status === 'failed');
  const video = (r.evidence || []).find(e => e.kind === 'video');
  const failedRun = ['failed', 'flaky', 'unverified'].includes(l.status);
  return `<div class="card" data-testid="playback-${esc(j.id)}">
    <div class="row"><h3>${STEP_ICON[failedRun ? 'failed' : 'passed']} ${esc(j.title)}</h3><span class="tag">${esc(PRIORITY_TH[j.priority] || '')}</span></div>
    <div class="small muted">ลองเล่นในบท "${esc(j.persona || 'ผู้ใช้')}" · ${fmtDur(r.durationMs)} · ${esc(fmtDate(l.run.startedAt))}${video ? ` · <button class="btn" type="button" data-video="${esc(video.path)}">▶ ดูวิดีโอ</button>` : ''}</div>
    <ol class="steps-log" style="margin-top:10px">${(r.steps || []).map(s => `
      <li data-testid="step-${s.n}"><span>${STEP_ICON[s.status] || '•'}</span><div>
        <div>${s.n}. ${esc(s.title)}${s.status === 'notrun' ? ` — <span class="muted">ไม่ได้ทดสอบ${firstFail && firstFail.n !== s.n ? ` เพราะขั้น ${firstFail.n} ไม่ผ่าน` : ''}</span>` : ''}</div>
        ${s.status === 'failed' ? `<div class="small">ควรเห็น: ${esc(s.expected || '-')}</div><div class="small">เห็นจริง: ${esc(s.actual || '-')}</div>` : ''}
        ${evidenceHtml(s.evidence, `ขั้น ${s.n}`, { numbered: false })}
      </div></li>`).join('')}</ol>
    ${failedRun ? `<div style="margin-top:10px"><div>ผลต่อผู้ใช้: ${esc(r.impact || '-')}</div><div>ความร้ายแรง: <span class="sev">${esc(SEVERITY_TH[r.severity] || '-')}</span></div></div>
    <div class="row" style="justify-content:flex-start;margin-top:8px"><button class="btn" data-copy="${esc(t.id)}">📋 คัดลอกไปให้ AI แก้</button></div>` : ''}
    ${devDetails(`<div class="small">${esc(t.id)} · ${esc(l.run.id)}</div>${r.error ? `<pre class="err">${esc(r.error)}</pre>` : ''}`)}
  </div>`;
}

function chartRuns() {
  return [...data.runs].filter(r => r.kind === 'full' || r.kind === 'verify').sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt)).map(r => {
    const s = r.summary || {}; const denom = (s.total || 0) - (s.skipped || 0);
    return { id: r.id, at: r.startedAt, rate: denom ? Math.round(100 * (s.passed || 0) / denom) : 0, total: s.total || 0 };
  });
}
function progressDelta() {
  const r = chartRuns(); if (r.length < 2) return 'ดูพัฒนาการได้เมื่อมี 2 รอบขึ้นไป';
  const d = r[r.length - 1].rate - r[r.length - 2].rate;
  return d === 0 ? 'อัตราผ่านเท่ารอบก่อน' : d > 0 ? `อัตราผ่านดีขึ้น ${d}% จากรอบก่อน` : `อัตราผ่านลดลง ${-d}% จากรอบก่อน`;
}
function chartSvg() {
  const pts = chartRuns().slice(-12);
  const W = 900, H = 230, L = 44, R = 44, T = 22, B = 30;
  const iw = W - L - R, ih = H - T - B;
  const x = i => L + (pts.length === 1 ? iw / 2 : (i * iw) / (pts.length - 1));
  const y = v => T + ih - (v / 100) * ih;
  const maxTot = Math.max(1, ...pts.map(p => p.total));
  const bw = Math.min(28, iw / pts.length * 0.5);
  let g = '';
  for (const v of [0, 50, 100]) g += `<line class="axis" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="lbl" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`;
  pts.forEach((p, i) => { const h = (p.total / maxTot) * ih * 0.35; g += `<rect class="colp" x="${x(i) - bw / 2}" y="${T + ih - h}" width="${bw}" height="${h}" rx="3"><title>${p.total} รายการ</title></rect>`; });
  if (pts.length > 1) g += `<polyline class="line" points="${pts.map((p, i) => `${x(i)},${y(p.rate)}`).join(' ')}"/>`;
  pts.forEach((p, i) => { g += `<circle class="pt" data-run="${esc(p.id)}" cx="${x(i)}" cy="${y(p.rate)}" r="4"><title>${esc(p.id)}: ผ่าน ${p.rate}%</title></circle><text class="lbl" x="${x(i)}" y="${H - 10}" text-anchor="middle">${esc(p.id)}</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="อัตราผ่านแต่ละรอบ">${g}</svg><div class="small muted">เส้น = % ที่ผ่าน · แท่งจาง = จำนวนรายการที่รันในรอบนั้น</div>`;
}

// ---------- evidence ----------
function evidenceHtml(list, caption, { numbered = true } = {}) {
  const ev = (list || []).filter(e => e.kind !== 'video' && e.kind !== 'runner');
  if (!ev.length) return '';
  return `<div class="shots">${ev.map((e, i) => { const num = numbered ? `${i + 1}. ` : ""; return `<figure class="shot ${e.kind === 'failure' ? 'failure' : ''}">
    <button type="button" data-lb="/artifacts/${encodeURI(e.path)}" data-cap="${esc(`${caption} · ${num}${e.label || ''}${e.url ? ' · ' + e.url : ''}`)}" aria-label="ดูภาพเต็ม ${esc(e.label || '')}"><img src="/artifacts/${encodeURI(e.path)}" alt="${esc(e.label || '')}" loading="lazy"></button>
    <figcaption>${num}${esc(e.label || (e.kind === 'failure' ? 'หน้าจอตอนที่ไม่ผ่าน' : 'ภาพหลักฐาน'))}${e.url ? `<span class="u">${esc(e.url)}</span>` : ''}</figcaption></figure>`; }).join('')}</div>`;
}
function runnerLinks(list) {
  return (list || []).filter(e => e.kind === 'runner').map(e => `<a class="small" href="/artifacts/${encodeURI(e.path)}" target="_blank" rel="noopener">ดูผลจากตัวรันเทสต์</a>`).join(' ');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-lb]');
  if (!b) return;
  const box = document.createElement('div'); box.className = 'lightbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  box.innerHTML = `<button class="btn close" type="button">ปิด</button><img src="${b.dataset.lb}" alt=""><div class="cap">${esc(b.dataset.cap)}</div>`;
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = ev => { if (ev.key === 'Escape') close(); };
  box.addEventListener('click', ev => { if (ev.target === box || ev.target.classList.contains('close')) close(); });
  document.addEventListener('keydown', onKey); document.body.appendChild(box); box.querySelector('.close').focus();
});

// ---------- journeys ----------
const jFilter = { feature: '', status: '' };
function renderJourneys(latest) {
  const el = $('#tab-journeys');
  const openIds = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.id));
  const rows = data.journeys.map(j => ({ j, st: journeyState(data, j, latest) }))
    .filter(({ j, st }) => (!jFilter.feature || j.featureId === jFilter.feature) && (!jFilter.status || st.status === jFilter.status));
  el.innerHTML = `
    <div class="row" style="margin-bottom:12px">
      <div class="row">
        <select id="fFeature" aria-label="กรองตาม feature" style="width:auto"><option value="">ทุก feature</option>${data.features.map(f => `<option value="${esc(f.id)}" ${jFilter.feature === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>
        <select id="fStatus" aria-label="กรองตามสถานะ" style="width:auto"><option value="">ทุกสถานะ</option>${['passed', 'failed', 'unverified', 'flaky', 'partial', 'none', 'notest'].map(s => `<option value="${s}" ${jFilter.status === s ? 'selected' : ''}>${STATUS_TH[s]}</option>`).join('')}</select>
      </div>
      <span class="muted small">${rows.length} journey</span>
    </div>
    <div class="list">${rows.map(({ j, st }) => `
      <details class="journey" data-id="${esc(j.id)}" data-testid="journey-${esc(j.id)}" ${openIds.has(j.id) ? 'open' : ''}>
        <summary>
          <div>
            <div>${esc(j.title)} ${j.approved ? '' : '<span class="pending">รอคุณยืนยัน</span>'}</div>
            <div class="meta"><span>${esc(featureName(j.featureId))}</span><span class="tag">${esc(PRIORITY_TH[j.priority] || j.priority)}</span><span>${esc(LEVEL_TH[effectiveLevel(data, j)])}</span><span>${j.createdBy === 'user' ? 'คุณเพิ่มเอง' : 'AI เสนอ'}</span><span>${st.counts.total} รายการทดสอบ</span></div>
          </div>
          ${chip(st.status)}
        </summary>
        <div class="jbody">${journeyBody(j, st, latest)}</div>
      </details>`).join('') || '<div class="card empty">ไม่มี journey ตามตัวกรองนี้</div>'}</div>`;
  $('#fFeature').onchange = e => { jFilter.feature = e.target.value; render(); };
  $('#fStatus').onchange = e => { jFilter.status = e.target.value; render(); };
  el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { editId = b.dataset.edit; approveAfterEdit = false; editing = false; renderAdd(); selectTab('add'); });
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (b.dataset.armed) return api('delete-journey', { id: b.dataset.del }, 'ลบแล้ว');
    b.dataset.armed = '1'; b.textContent = 'กดอีกครั้งเพื่อยืนยันการลบ';
    setTimeout(() => { delete b.dataset.armed; b.textContent = 'ลบ'; }, 3500);
  });
  wireCopyButtons(el);
}

function journeyBody(j, st, latest) {
  const plays = st.tcs.map(t => ({ t, l: latest.get(t.id) })).filter(({ l }) => l && l.run.kind === 'full' && (l.result.steps || []).length);
  return `
    ${plays.map(({ t, l }) => playbackCard(j, t, l)).join('')}
    ${(j.steps || []).length ? `<div><b class="small">ขั้นตอน</b><ol class="steps">${j.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></div>` : ''}
    ${j.expected ? `<div><b class="small">ผลที่ควรได้</b><div>${esc(j.expected)}</div></div>` : ''}
    ${st.tcs.length ? `<div class="tablewrap"><table><thead><tr><th>รายการทดสอบและหลักฐาน</th><th>ประเภท</th><th>ผลล่าสุด</th><th>ย้อนหลัง</th></tr></thead><tbody>${st.tcs.map(t => tcRow(t, latest)).join('')}</tbody></table></div>`
      : '<div class="muted small">ยังไม่มีรายการทดสอบ — พิมพ์ <code>/tf-feature</code> ใน Claude Code เพื่อให้ AI เขียนเทสต์ให้</div>'}
    <div class="row" style="justify-content:flex-start"><button class="btn" data-edit="${esc(j.id)}">แก้ไข</button>${st.tcs.length ? '' : `<button class="btn danger" data-del="${esc(j.id)}">ลบ</button>`}</div>`;
}

function tcRow(t, latest) {
  const l = latest.get(t.id); const s = l?.status || 'none'; const r = l?.result;
  return `<tr><td>${esc(t.title)}${t.locked ? ' <span class="tag small">ล็อกแล้ว</span>' : ''}
      ${s === 'unverified' ? '<div class="noev">ผ่าน แต่ไม่มีหลักฐาน จึงยังไม่นับ</div>' : ''}
      ${r ? evidenceHtml(r.evidence, t.title) : ''}${r ? runnerLinks(r.evidence) : ''}
      ${t.fixHint && (s === 'failed' || s === 'flaky') ? `<div class="small">${AI}${esc(t.fixHint)}</div>` : ''}
      ${devDetails(`<div class="small">${esc(t.id)}${l ? ` · ${esc(l.run.id)}` : ''} · <code>${esc(t.file || '')}</code></div>${r?.error ? `<pre class="err">${esc(r.error)}</pre>` : ''}`)}</td>
    <td class="small">${esc(TYPE_TH[t.type] || t.type || '')}</td><td>${chip(s)}${l ? `<div class="small muted">${esc(KIND_TH[l.run.kind] || '')} · ${fmtDur(r.durationMs)}</div>` : ''}</td>
    <td><span class="dots" title="ผลย้อนหลัง (เก่า → ใหม่)">${historyFor(data, t.id).map(h => `<i class="${esc(h)}"></i>`).join('') || '<span class="small muted">-</span>'}</span></td></tr>`;
}

// ---------- add / edit journey ----------
function renderAdd() {
  const j = editId ? data.journeys.find(x => x.id === editId) : null;
  $('#tab-add').innerHTML = `
    <form class="card" id="jform" novalidate>
      <div>
        <h2>${j ? `แก้ไข "${esc(j.title)}"` : 'บอกเราว่าอยากให้ทดสอบอะไร'}</h2>
        <div class="muted small">เขียนเป็นภาษาธรรมดาได้เลย journey ที่คุณเพิ่มหรือแก้เองถือว่ายืนยันแล้ว AI จะเขียนเทสต์ตามนี้ และแก้ผลที่ควรได้เองไม่ได้</div>
      </div>
      <div class="two">
        <label>Feature
          <select name="featureId" aria-label="Feature"><option value="">— Feature ใหม่ —</option>${data.features.map(f => `<option value="${esc(f.id)}" ${j?.featureId === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>
        </label>
        <label id="newFeatureWrap">ชื่อ Feature ใหม่ <span class="hint">เช่น สมัครสมาชิก, ตะกร้าสินค้า, ชำระเงิน</span>
          <input name="featureName" maxlength="80" placeholder="ชื่อ feature">
        </label>
      </div>
      <label>Journey ที่อยากทดสอบ <span class="hint">ผู้ใช้ทำอะไร เพื่อให้ได้อะไร</span>
        <input name="title" required maxlength="160" placeholder="เช่น ลูกค้าใหม่สมัครด้วยอีเมล แล้วสั่งซื้อสินค้าชิ้นแรก" value="${esc(j?.title || '')}">
      </label>
      <label>ขั้นตอน <span class="hint">บรรทัดละ 1 ขั้น (ไม่บังคับ ถ้าไม่ใส่ AI จะหาเองจากแอป)</span>
        <textarea name="steps" placeholder="เปิดหน้าแรก&#10;กดสมัครสมาชิก&#10;กรอกอีเมลและรหัสผ่าน">${esc((j?.steps || []).join('\n'))}</textarea>
      </label>
      <label>ผลที่ควรได้ <span class="hint">ถ้าทำงานถูก ผู้ใช้ควรเห็นอะไร</span>
        <input name="expected" maxlength="240" placeholder="เช่น เข้าหน้าแดชบอร์ด และเห็นชื่อตัวเองมุมขวาบน" value="${esc(j?.expected || '')}">
      </label>
      <div class="two">
        <label>ความสำคัญ
          <select name="priority">${['high', 'medium', 'low'].map(p => `<option value="${p}" ${(j?.priority || 'high') === p ? 'selected' : ''}>${PRIORITY_TH[p]}${p === 'high' ? ' (ถ้าพัง ห้ามเปิดใช้)' : ''}</option>`).join('')}</select>
        </label>
        <label>ทดสอบในบทของใคร <span class="hint">เช่น ลูกค้าใหม่, แอดมินร้าน</span>
          <input name="persona" maxlength="80" value="${esc(j?.persona || '')}">
        </label>
      </div>
      <label>หมายเหตุถึง AI <span class="hint">เช่น ใช้บัญชีทดสอบไหน, ห้ามกดอะไร</span>
        <input name="notes" maxlength="240" value="${esc(j?.notes || '')}">
      </label>
      <div id="formMsg" class="small" role="alert"></div>
      <div class="row" style="justify-content:flex-start">
        <button class="btn primary" type="submit">${j ? (approveAfterEdit ? 'บันทึกและยืนยัน' : 'บันทึกการแก้ไข') : 'เพิ่ม Journey'}</button>
        ${j ? '<button class="btn" type="button" id="cancelEdit">ยกเลิก</button>' : ''}
      </div>
    </form>`;
  const form = $('#jform');
  const sel = form.featureId, wrap = $('#newFeatureWrap');
  const sync = () => { wrap.hidden = !!sel.value; };
  sel.onchange = sync; sync();
  form.addEventListener('input', () => { editing = true; });
  form.onsubmit = e => { e.preventDefault(); saveJourney(form); };
  const c = $('#cancelEdit'); if (c) c.onclick = () => { editId = null; approveAfterEdit = false; editing = false; renderAdd(); selectTab('journeys'); };
}

async function saveJourney(form) {
  const f = Object.fromEntries(new FormData(form));
  const msg = $('#formMsg');
  const fail = (text, field) => { msg.textContent = text; msg.style.color = 'var(--fail)'; form[field]?.focus(); };
  if (!(f.title || '').trim()) return fail('ใส่ journey ที่อยากทดสอบก่อน', 'title');
  if (!f.featureId && !(f.featureName || '').trim()) return fail('เลือก feature หรือพิมพ์ชื่อ feature ใหม่', 'featureName');
  const body = { featureId: f.featureId || undefined, featureName: f.featureName, title: f.title, steps: (f.steps || '').split('\n').map(s => s.trim()).filter(Boolean),
    expected: (f.expected || '').trim(), priority: f.priority, persona: (f.persona || '').trim(), notes: (f.notes || '').trim() };
  const wasEdit = editId, approve = approveAfterEdit;
  let ok;
  if (wasEdit && approve) ok = await api('save-journey', { ...body, id: wasEdit }) && await api('approve-journey', { id: wasEdit }, 'บันทึกและยืนยันแล้ว');
  else ok = await api('save-journey', wasEdit ? { ...body, id: wasEdit } : body, wasEdit ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่ม journey แล้ว พิมพ์ /tf-feature ใน Claude Code เพื่อให้ AI เขียนเทสต์');
  if (ok) { editId = null; approveAfterEdit = false; editing = false; renderAdd(); selectTab(wasEdit ? 'journeys' : 'add'); }
}

// ---------- history ----------
let runKind = '';
function renderRuns() {
  const runs = [...data.runs].filter(r => !runKind || r.kind === runKind).sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  $('#tab-runs').innerHTML = `
    <div class="row" style="margin-bottom:12px"><select id="fKind" aria-label="กรองตามแบบการทดสอบ" style="width:auto"><option value="">ทุกแบบ</option>${Object.entries(KIND_TH).map(([k, v]) => `<option value="${k}" ${runKind === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
    ${runs.length ? `<div class="card tablewrap"><table data-testid="runs-table">
    <thead><tr><th>รอบ</th><th>แบบ</th><th>เวลา</th><th>ผ่าน</th><th>ไม่ผ่าน</th><th>ไม่มีหลักฐาน</th><th>คำเตือน</th><th>token</th><th>ใช้เวลา</th><th>ระดับ</th><th>หมายเหตุ</th></tr></thead>
    <tbody>${runs.map(r => { const s = r.summary || {}; return `<tr data-kind="${esc(r.kind || '')}"><td><b>${esc(r.id)}</b></td><td class="small">${esc(KIND_TH[r.kind] || r.kind || '-')}</td><td class="small">${fmtDate(r.startedAt)}</td><td>${r.kind === 'review' ? '-' : `${s.passed ?? 0}/${s.total ?? 0}`}</td><td>${s.failed ? `<span style="color:var(--fail);font-weight:600">${s.failed}</span>` : 0}</td><td>${s.unverified || 0}</td><td>${(r.warnings || []).length || 0}</td><td class="small">${fmtNum(r.cost?.tokens)}</td><td class="small">${fmtDur(r.cost?.durationMs ?? s.durationMs)}</td><td class="small">${esc(LEVEL_TH[r.level] || '-')}</td><td class="small">${esc(r.note || '')}</td></tr>`; }).join('')}</tbody>
    </table><div class="small muted">token = จำนวนที่ AI ใช้ในรอบนั้น (นับ input, output และ cache) · ไม่ทราบ = ใช้ agent ที่ไม่ได้ส่งข้อมูลนี้มา</div></div>` : '<div class="card empty">ยังไม่มีรอบทดสอบ</div>'}`;
  $('#fKind').onchange = e => { runKind = e.target.value; renderRuns(); };
}

// ---------- tabs, loading, live refresh ----------
function render() {
  if (!data) return;
  const p = data.project || {};
  $('#projName').textContent = p.name ? `ผลทดสอบ: ${p.name}` : 'tf-kit';
  $('#projMeta').innerHTML = [p.baseUrl ? `ทดสอบที่ <code>${esc(p.baseUrl)}</code>` : 'ยังไม่ได้ตั้ง URL ที่ทดสอบ', esc(LEVEL_TH[p.level] || ''), (p.stack || []).length ? esc(p.stack.join(' · ')) : ''].filter(Boolean).join(' · ');
  const latest = latestByTestCase(data);
  renderOverview(latest); renderDecide(); renderJourneys(latest); if (!editing) renderAdd(); renderRuns();
}
function setState(next) { state = next; data = next.data; render(); }
function selectTab(name) {
  document.querySelectorAll('nav.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  for (const t of TABS) $('#tab-' + t).hidden = t !== name;
  try { localStorage.setItem('tf-tab', name); } catch {}
}
document.querySelectorAll('nav.tabs button').forEach(b => b.onclick = () => selectTab(b.dataset.tab));

async function load(silent) {
  try {
    const res = await fetch('/api/data', { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const next = await res.json();
    if (!data || next.data.rev !== data.rev) { const first = !data; setState(next); if (!first && silent) toast('มีผลทดสอบใหม่ อัปเดตแล้ว'); }
    else state = next;
    $('#banner').innerHTML = '';
    $('#liveState').textContent = 'อัปเดตอัตโนมัติทุก 5 วินาที';
  } catch {
    $('#banner').innerHTML = `<div class="banner error">ต่อ server ไม่ได้ รัน <code>node .claude/tf-kit/scripts/server.mjs</code> ในโฟลเดอร์โปรเจกต์ แล้วเปิด <code>http://127.0.0.1:4321</code></div>`;
    if (!data) $('#projMeta').textContent = 'ยังไม่ได้เชื่อมต่อข้อมูล';
  }
}
try { const t = localStorage.getItem('tf-tab'); if (t && TABS.includes(t)) selectTab(t); } catch {}
load(false);
setInterval(() => { if (!editing && !document.hidden) load(true); }, 5000);

export const _internal = { canAccept, nextStep, WARNING_TH, renderOverviewExtra, wireCopyButtons };

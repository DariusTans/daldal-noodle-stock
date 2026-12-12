// `data.mjs next`: what the AI should do now. Every tf-* skill starts with this.
import { effectiveLevel, nextStep, LEVEL_TH } from '../dashboard/logic.mjs';
import { readSession, sessionPath } from './session.mjs';

export function printNext(data, dataFile) {
  const session = readSession(sessionPath(dataFile));
  const step = nextStep(data, session);
  const lines = [`ระดับโปรเจกต์: ${LEVEL_TH[data.project.level] || data.project.level}`];
  const raised = data.journeys.filter(j => j.approved && effectiveLevel(data, j) !== data.project.level);
  if (raised.length) lines.push('journey ที่ถูกยกระดับ: ' + raised.map(j => `${j.id}=${effectiveLevel(data, j)}`).join(', '));
  lines.push(`ขั้นต่อไป: ${step.text}${step.skill ? ` (ใช้ /${step.skill})` : ''}`);
  const fb = data.feedback.filter(f => !f.consumed);
  if (fb.length) {
    lines.push('', 'เจ้าของแอปส่งงานกลับมา (อ่านและแก้ก่อน แล้วรัน data.mjs ack <id>):');
    for (const f of fb) lines.push(`- ${f.id}: ${f.text}`);
  }
  const decided = data.requests.filter(q => q.status !== 'open' && !q.consumed);
  if (decided.length) {
    lines.push('', 'คำขอเปลี่ยนผลที่ควรได้ที่ตัดสินแล้ว:');
    for (const q of decided) lines.push(`- ${q.id} (${q.file}): ${q.status === 'approved' ? 'อนุมัติ แก้ได้ 1 ครั้ง' : 'ไม่อนุมัติ ห้ามแก้ ให้แก้โค้ดแทน'}${q.note ? ` · ${q.note}` : ''}`);
  }
  console.log(lines.join('\n'));
}

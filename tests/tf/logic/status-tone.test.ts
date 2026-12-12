import { describe, it, expect } from 'vitest';
import { ROUND_TONE, REQUEST_TONE } from '../../../src/app/lib/status.js';
import { ROUND_STATUS_LABEL } from '../../../src/domain/rounds.js';
import { REQUEST_STATUS_LABEL } from '../../../src/domain/requests.js';

describe('status tone', () => {
  it('ทุกสถานะรอบมีสี', () => {
    expect(Object.keys(ROUND_TONE).sort()).toEqual(Object.keys(ROUND_STATUS_LABEL).sort());
  });
  it('ทุกสถานะคำขอมีสี', () => {
    expect(Object.keys(REQUEST_TONE).sort()).toEqual(Object.keys(REQUEST_STATUS_LABEL).sort());
  });
  it('รอบที่กำลังทำเป็น pending, พร้อมส่งออก info, ส่งออกแล้ว success', () => {
    for (const s of ['awaitingPos', 'reviewPlan', 'recordPurchases', 'reviewOpening'] as const)
      expect(ROUND_TONE[s]).toBe('pending');
    expect(ROUND_TONE.readyToExport).toBe('info');
    expect(ROUND_TONE.exported).toBe('success');
  });
  it('คำขอ: รออนุมัติ pending / รอจ่าย info / จ่ายแล้ว success / ส่งกลับ attention', () => {
    expect(REQUEST_TONE).toEqual({ review: 'pending', due: 'info', paid: 'success', returned: 'attention' });
  });
});

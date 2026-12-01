import type { Fund, FundId, ShopState } from './types.js';
import { fail, mutation } from './util.js';
import { nowIso } from './runtime.js';

export const DEFAULT_FUNDS: Omit<Fund, 'balance'>[] = [
  { id: 'working', name: 'เงินหมุนในร้าน', use: 'ซื้อวัตถุดิบจากเงินหมุนรายวัน' },
  { id: 'capital', name: 'เงินทุน', use: 'สำหรับอุปกรณ์และของชิ้นใหญ่' },
  { id: 'profit', name: 'กำไรสะสม', use: 'ยอดที่เก็บไว้' },
];

/** Set a fund balance and record the change. Shared by payRequest and adjustFund. */
export function changeFund(s: ShopState, fundId: FundId, to: number, reason: string, actor: string, requestId: string | null): ShopState {
  const fund = s.funds.find((f) => f.id === fundId) ?? fail('ไม่พบกองเงิน');
  return {
    ...s,
    funds: s.funds.map((f) => (f.id === fundId ? { ...f, balance: to } : f)),
    fundHistory: [...s.fundHistory, { fundId, from: fund.balance, to, reason, at: nowIso(), by: actor, requestId }],
  };
}

export const adjustFund = mutation<{ fundId: FundId; balance: number; from: number; reason: string }, string>((s, { fundId, balance, from, reason }, actor) => {
  if (!Number.isInteger(balance)) fail('ยอดกองเงินไม่ถูกต้อง');
  if (!reason.trim()) fail('ต้องระบุเหตุผลที่ปรับยอด');
  const fund = s.funds.find((f) => f.id === fundId) ?? fail('ไม่พบกองเงิน');
  if (fund.balance !== from) fail('ยอดกองเงินเปลี่ยนไปแล้ว กรุณาเปิดใหม่');
  return changeFund(s, fundId, balance, reason.trim(), actor, null);
});

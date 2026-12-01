import type { Fund } from './types.js';

export const DEFAULT_FUNDS: Omit<Fund, 'balance'>[] = [
  { id: 'working', name: 'เงินหมุนในร้าน', use: 'ซื้อวัตถุดิบจากเงินหมุนรายวัน' },
  { id: 'capital', name: 'เงินทุน', use: 'สำหรับอุปกรณ์และของชิ้นใหญ่' },
  { id: 'profit', name: 'กำไรสะสม', use: 'ยอดที่เก็บไว้' },
];

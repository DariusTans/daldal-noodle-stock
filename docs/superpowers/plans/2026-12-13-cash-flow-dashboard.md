# Cash Flow Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** การ์ด "เงินเข้าและเงินออก" ในหน้าภาพรวม (งานหลัก) โดยปูพื้นด้วยแท็กประเภทในประวัติกองเงิน และหน้าต่าง "เพิ่มรายการ" ที่หน้ากองเงิน

**Architecture:** เพิ่ม `kind?` ใน `FundChange` (แถวเก่าเดาแท็กตอนอ่านด้วย `fundKind`) และคำสั่ง `recordFundEntry` จากนั้น `cashFlow()` ใน `dashboard.ts` รวมยอดรายวันจากแท็ก แล้ว `CashFlowChart` วาดด้วย HTML/CSS ตามแบบกราฟเดิมใน `charts.tsx`

**Tech Stack:** React 19, TypeScript, Tailwind 4, Vitest, Playwright, zod (server actions)

**Spec:** [docs/superpowers/specs/2026-12-13-cash-flow-dashboard-design.md](../specs/2026-12-13-cash-flow-dashboard-design.md)

## Global Constraints
- แท็กตายตัว 4 แบบ: `topup` เติมเงิน (เข้า), `storefront` รับเงินหน้าร้าน (เข้า), `bill` จ่ายตามบิล (ออก), `other` จ่ายอื่น ๆ (ออก)
- คนเลือกได้แค่ `topup` / `storefront` / `other`; `bill` ระบบใส่เองเท่านั้น
- ไม่ขึ้น `schemaVersion` (ยังเป็น 7), ไม่แก้ฐานข้อมูล, ไม่เพิ่มไลบรารี
- เงินคืนเข้ากองของแท็ก `bill` ต้องลดยอด "จ่ายตามบิล" ไม่นับเป็นเงินเข้า
- ยอดคงเหลือกองคำนวณเหมือนเดิมทุกกรณี (แท็กเป็นป้ายเท่านั้น)
- วันของรายการ = วันตาม Asia/Bangkok (UTC+7 ไม่มี DST)
- เงินเป็นสตางค์จำนวนเต็มทุกที่ในฝั่ง domain
- เทสใหม่ติดรหัส tf-kit `TC-067` ขึ้นไปตามลำดับ (แบบ `it('TC-067 | ...')`) ไฟล์ logic อยู่ `tests/tf/logic/`, e2e อยู่ `tests/app-test-kit/`

## Review Focus
1. วันที่มีแต่เงินคืนบิล (ไม่มีจ่าย) → `byKind.bill` ติดลบ แท่งต้องไม่วาดกลับด้าน (ตัดที่ 0) แต่ตัวเลขรวมใช้ค่าจริง — Task 3 (TC-074), Task 6 (barHeight)
2. รายการเวลา 00:30 น. ไทย (= 17:30Z วันก่อน) ต้องลงวันไทย ไม่ใช่วัน UTC — Task 3 (TC-073)
3. สองคนเปิดหน้าต่างพร้อมกันแล้วบันทึก → คนหลังถูกปฏิเสธด้วย "ยอดกองเงินเปลี่ยนไปแล้ว กรุณาเปิดใหม่" — Task 2 (TC-070)
4. จำนวนเงิน 0, ติดลบ, ไม่ใช่สตางค์เต็ม หรือส่ง `kind: 'bill'` ตรงเข้า API → ถูกปฏิเสธ — Task 2 (TC-070)
5. เลือกวันอยู่แล้วเปลี่ยนกองเงิน/ช่วงวัน → การเลือกวันถูกล้าง รายการกลับเป็นทั้งช่วง — Task 6 (TC-079)

---

### Task 1: แท็กประเภทในประวัติกองเงิน

**Files:**
- Modify: `src/domain/types.ts` (FundChange)
- Modify: `src/domain/funds.ts` (changeFund, spendFund, adjustFund + ใหม่)
- Modify: `src/domain/requests.ts:98` (payRequest)
- Modify: `src/domain/validate.ts:52-55`
- Modify: `src/domain/index.ts`
- Test: `tests/tf/logic/fund-tags.test.ts`

**Interfaces:**
- Produces:
  - `type FundKind = 'topup' | 'storefront' | 'bill' | 'other'`; `FundChange.kind?: FundKind`
  - `FUND_KINDS: readonly FundKind[]` ลำดับ `['topup','storefront','bill','other']` (ลำดับนี้ = ลำดับคำอธิบายสีและการซ้อนแท่ง)
  - `FUND_KIND_LABEL: Record<FundKind, string>` = `{ topup: 'เติมเงิน', storefront: 'รับเงินหน้าร้าน', bill: 'จ่ายตามบิล', other: 'จ่ายอื่น ๆ' }`
  - `isInflow(kind: FundKind): boolean` — true สำหรับ `topup`, `storefront`
  - `fundKind(h: FundChange, s: ShopState): FundKind`
  - `changeFund(s, fundId, to, reason, actor, requestId, kind: FundKind, bill?: BillRef)` — `kind` แทรกก่อน `bill`
  - ทั้งหมด export จาก `src/domain/index.ts`

- [ ] **Step 1: เขียนเทสที่ล้ม** ใน `tests/tf/logic/fund-tags.test.ts` (สร้าง state แบบ `tests/domain/bill-payment.test.ts` และ `tests/domain/requests.test.ts`)

```ts
it('TC-067 | fundKind เดาแท็กแถวเก่า: bill > requestId ตาม purchaseRef > ทิศยอด', () => {
  const base = { fundId: 'working' as const, reason: 'x', at: '2026-11-20T02:00:00Z', by: 'a' };
  // s มีคำขอ R1 (purchaseRef != null) และ R2 (purchaseRef = null)
  expect(fundKind({ ...base, from: 100, to: 50, requestId: null, bill: { round: '2026-11-20', purchaseIds: ['p'] } }, s)).toBe('bill');
  expect(fundKind({ ...base, from: 150, to: 50, requestId: null, bill: { round: '2026-11-20', purchaseIds: ['p'] } }, s)).toBe('bill');
  expect(fundKind({ ...base, from: 100, to: 50, requestId: R1 }, s)).toBe('bill');
  expect(fundKind({ ...base, from: 100, to: 50, requestId: R2 }, s)).toBe('other');
  expect(fundKind({ ...base, from: 100, to: 50, requestId: 'missing' }, s)).toBe('other');
  expect(fundKind({ ...base, from: 50, to: 100, requestId: null }, s)).toBe('topup');
  expect(fundKind({ ...base, from: 100, to: 50, requestId: null }, s)).toBe('other');
  expect(fundKind({ ...base, from: 50, to: 100, requestId: null, kind: 'storefront' }, s)).toBe('storefront');
});
it('TC-068 | การเปลี่ยนยอดใหม่ทุกทางบันทึก kind', () => {
  // adjustFund ขึ้น → 'topup', ลง → 'other'
  // saveBill จ่ายจากกอง → 'bill'; deleteBill คืนเงิน → 'bill'
  // payRequest ที่ผูกบิล → 'bill', ไม่ผูก → 'other'
  // แต่ละกรณี: expect(s.fundHistory.at(-1)!.kind).toBe(<ค่า>)
});
it('TC-069 | validate ปฏิเสธ kind ที่ไม่รู้จัก', () => {
  const bad = structuredClone(s); bad.fundHistory.push({ ...anyChange, kind: 'gift' as never });
  expect(() => validate(bad)).toThrow('ประเภทรายการกองเงินไม่ถูกต้อง');
});
```

- [ ] **Step 2: รันให้ล้ม** — `npx vitest run tests/tf/logic/fund-tags.test.ts` → FAIL (`fundKind` ไม่มี)
- [ ] **Step 3: ทำให้ผ่าน** — เพิ่ม type/ค่าคงที่/`fundKind` ใน `funds.ts`; เพิ่มพารามิเตอร์ `kind` ใน `changeFund` แล้วเขียนลง `FundChange`; `spendFund` ส่ง `'bill'`; `adjustFund` ส่ง `balance > fund.balance ? 'topup' : 'other'`; `payRequest` ส่ง `q.purchaseRef ? 'bill' : 'other'`; `validate` เช็ค `h.kind === undefined || FUND_KINDS.includes(h.kind)` ข้อความ `'ประเภทรายการกองเงินไม่ถูกต้อง'`
- [ ] **Step 4: รันให้ผ่าน** — `npx vitest run tests/tf/logic/fund-tags.test.ts tests/domain` → PASS ทั้งหมด (เทสเดิมต้องไม่พัง)
- [ ] **Step 5: Commit** — `feat(funds): tag every fund change with a kind`

### Task 2: คำสั่ง `recordFundEntry`

**Files:**
- Modify: `src/domain/funds.ts`, `src/domain/index.ts`
- Modify: `src/server/actions.ts:166` (เพิ่ม def ถัดจาก `adjustFund`)
- Test: `tests/tf/logic/fund-tags.test.ts`

**Interfaces:**
- Consumes: `FundKind`, `isInflow`, `FUND_KIND_LABEL`, `changeFund` (Task 1)
- Produces:
  - `type EntryKind = Exclude<FundKind, 'bill'>`; `ENTRY_KINDS: readonly EntryKind[]` = `['topup','storefront','other']`
  - `recordFundEntry = mutation<{ fundId: FundId; kind: EntryKind; amount: Satang; from: Satang; note: string }, string>`
  - action `recordFundEntry` รับ `{ fundId, kind: z.enum(['topup','storefront','other']), amount: satang, from: satang, note: str(1000) }`

- [ ] **Step 1: เขียนเทสที่ล้ม**

```ts
it('TC-070 | recordFundEntry: ทิศตามแท็ก และปฏิเสธข้อมูลผิด', () => {
  // working เริ่ม 10000
  let t = recordFundEntry(s, { fundId: 'working', kind: 'storefront', amount: 1600, from: 10000, note: '' }, 'a');
  expect(t.funds.find((f) => f.id === 'working')!.balance).toBe(11600);
  expect(t.fundHistory.at(-1)).toMatchObject({ from: 10000, to: 11600, kind: 'storefront', reason: 'รับเงินหน้าร้าน' });
  t = recordFundEntry(t, { fundId: 'working', kind: 'other', amount: 600, from: 11600, note: ' ค่าน้ำแข็ง ' }, 'a');
  expect(t.fundHistory.at(-1)).toMatchObject({ from: 11600, to: 11000, kind: 'other', reason: 'ค่าน้ำแข็ง' });
  for (const amount of [0, -5, 12.5])
    expect(() => recordFundEntry(s, { fundId: 'working', kind: 'topup', amount, from: 10000, note: '' }, 'a')).toThrow('จำนวนเงินต้องมากกว่า 0');
  expect(() => recordFundEntry(s, { fundId: 'working', kind: 'bill' as never, amount: 1, from: 10000, note: '' }, 'a')).toThrow('ประเภทรายการไม่ถูกต้อง');
  expect(() => recordFundEntry(s, { fundId: 'working', kind: 'topup', amount: 1, from: 9999, note: '' }, 'a')).toThrow('ยอดกองเงินเปลี่ยนไปแล้ว กรุณาเปิดใหม่');
});
```

- [ ] **Step 2: รันให้ล้ม** — `npx vitest run tests/tf/logic/fund-tags.test.ts -t TC-070` → FAIL
- [ ] **Step 3: ทำให้ผ่าน** — ใน `funds.ts`; `reason = note.trim() || FUND_KIND_LABEL[kind]`; ยอดใหม่ `from + amount` หรือ `from - amount` ตาม `isInflow`; ไม่ตรวจยอดติดลบ (เหมือน `adjustFund`); เพิ่ม def ใน `actions.ts` แบบเดียวกับ `adjustFund`
- [ ] **Step 4: รันให้ผ่าน** — `npx vitest run tests/tf/logic/fund-tags.test.ts && npm run typecheck && npm run check:api` → PASS
- [ ] **Step 5: Commit** — `feat(funds): record tagged money in/out entries`

### Task 3: `cashFlow()` รวมยอดรายวัน

**Files:**
- Modify: `src/domain/dashboard.ts`, `src/domain/index.ts`
- Test: `tests/tf/logic/cash-flow.test.ts`

**Interfaces:**
- Consumes: `fundKind`, `isInflow`, `FUND_KINDS` (Task 1)
- Produces:

```ts
export function bangkokDate(iso: string): string; // 'YYYY-MM-DD' ตาม UTC+7
export interface CashFlowDay { date: string; byKind: Record<FundKind, Satang>; inTotal: Satang; outTotal: Satang }
export interface CashFlowEntry { at: string; date: string; kind: FundKind; fundId: FundId; amount: Satang; title: string }
export interface CashFlow {
  from: string; to: string;
  days: CashFlowDay[];            // ทุกวัน from..to เก่าไปใหม่ ครบ `days` วัน
  totals: { inTotal: Satang; outTotal: Satang; net: Satang; byKind: Record<FundKind, Satang> };
  entries: CashFlowEntry[];       // ใหม่สุดก่อน (เรียงตาม at)
}
export function cashFlow(s: ShopState, o: { end: string; days: number; fundId?: FundId }): CashFlow;
```

กติกา: แต่ละ `FundChange` d = `to − from`; `byKind[k] += isInflow(k) ? d : −d` (ยอดออกเป็นบวก เงินคืนบิลลดยอด); `inTotal = topup + storefront`, `outTotal = bill + other`, `net = inTotal − outTotal`; `entry.amount = d`; `from = end − (days − 1)` วัน
`title`: `bill` ที่มี `h.bill` และหารายการซื้อในรอบนั้นเจอ → `"<ชื่อร้าน> · บิล <billNo>"` (ไม่มี billNo → `"<ชื่อร้าน>"`); หาไม่เจอหรือแท็กอื่น → `h.reason`

- [ ] **Step 1: เขียนเทสที่ล้ม** (สร้าง state จาก `emptyShop()` แล้วใส่ `fundHistory` ตรง ๆ)

```ts
it('TC-071 | ช่วง 7 วันมีครบทุกวันแม้ไม่มีรายการ', () => {
  const f = cashFlow(emptyShop(), { end: '2026-11-26', days: 7 });
  expect(f.from).toBe('2026-11-20');
  expect(f.days.map((d) => d.date)).toEqual(['2026-11-20','2026-11-21','2026-11-22','2026-11-23','2026-11-24','2026-11-25','2026-11-26']);
  expect(f.totals).toEqual({ inTotal: 0, outTotal: 0, net: 0, byKind: { topup: 0, storefront: 0, bill: 0, other: 0 } });
});
it('TC-072 | รวมตามแท็ก ตัวเลขสรุป และกรองกอง', () => {
  // working: topup +4200 (11-20), storefront +1600 (11-26), bill −1915 (11-26); capital: other −740 (11-22)
  const f = cashFlow(s, { end: '2026-11-26', days: 7 });
  expect(f.totals).toEqual({ inTotal: 5800, outTotal: 2655, net: 3145, byKind: { topup: 4200, storefront: 1600, bill: 1915, other: 740 } });
  expect(f.days.at(-1)).toMatchObject({ inTotal: 1600, outTotal: 1915 });
  expect(f.entries[0].date).toBe('2026-11-26');
  expect(f.entries.find((e) => e.kind === 'bill')!.amount).toBe(-1915);
  expect(cashFlow(s, { end: '2026-11-26', days: 7, fundId: 'capital' }).totals.outTotal).toBe(740);
  expect(cashFlow(s, { end: '2026-11-25', days: 7 }).totals.inTotal).toBe(4200); // นอกช่วงไม่นับ
});
it('TC-073 | ตัดวันตามเวลาไทย', () => {
  expect(bangkokDate('2026-11-24T17:30:00Z')).toBe('2026-11-25');
  expect(bangkokDate('2026-11-24T16:59:59Z')).toBe('2026-11-24');
});
it('TC-074 | เงินคืนบิลลดยอดจ่ายตามบิล ไม่นับเป็นเงินเข้า', () => {
  // 11-25 bill −1000, 11-26 bill +300 (คืน)
  const f = cashFlow(s2, { end: '2026-11-26', days: 7 });
  expect(f.totals.byKind.bill).toBe(700);
  expect(f.totals.inTotal).toBe(0);
  expect(f.days.at(-1)!.byKind.bill).toBe(-300);
});
it('TC-075 | ชื่อรายการบิลใช้ร้านและเลขบิล', () => {
  // จาก saveBill จริง (vendor 'ตลาดสด', billNo 'GT-155') → title 'ตลาดสด · บิล GT-155'
});
```

- [ ] **Step 2: รันให้ล้ม** — `npx vitest run tests/tf/logic/cash-flow.test.ts` → FAIL
- [ ] **Step 3: ทำให้ผ่าน** — `bangkokDate` = เลื่อน +7 ชม. แล้วตัด 10 ตัวอักษร; ใช้ `addDays` ที่มีอยู่ใน `dashboard.ts`
- [ ] **Step 4: รันให้ผ่าน** — `npx vitest run tests/tf/logic/cash-flow.test.ts` → PASS
- [ ] **Step 5: Commit** — `feat(dashboard): daily cash flow by fund kind`

### Task 4: ข้อมูลจำลองเงินเข้าออก

**Files:**
- Modify: `src/domain/demo.ts:129-131`
- Modify: `tests/domain/dashboard.test.ts:12` (ยอดกองที่ตรึงไว้)
- Test: `tests/tf/logic/cash-flow.test.ts`

**Interfaces:**
- Consumes: `recordFundEntry` (Task 2), `cashFlow`, `bangkokDate` (Task 3)
- Produces: ยอดคงเหลือสุดท้ายของข้อมูลจำลองใหม่ (Task 5 ใช้ในเทส e2e) — **ห้ามตรึงตัวเลข** ในเทส e2e ให้อ่านจากหน้าจอ

ลำดับใน `build()`:
1. ตั้งยอดตั้งต้น 3 กองด้วย `adjustFund` ที่ `at('2026-10-20')` (ก่อนรอบแรกและก่อนหน้าต่าง 30 วันที่จบ 2026-11-25) ใช้ค่าเดิม 245000 / 800000 / 360000 — ย้ายจากท้าย `build()` มาไว้หลังสร้างร้าน
2. คงรอบ/คำขอ/การจ่ายเดิมไว้ (คำขอที่จ่ายแล้วจะได้แท็กเองจาก Task 1)
3. วันที่ 2026-11-05 ถึง 2026-11-25 (`at(date, 20)`): `storefront` เข้ากอง `working` ทุกวันยกเว้นวันหยุดสุ่ม 1 วัน/สัปดาห์, ยอด 1,000–2,500 บาท (ปัดหลักสิบ); `topup` เข้า `working` ทุกวันจันทร์ 2,000–4,000 บาท; `other` ออกจาก `working` หรือ `capital` ราว 2 ครั้ง/สัปดาห์ 200–800 บาท โดยใช้ `rand` ที่มีอยู่ ให้ผลออกมาแน่นอนทุกครั้ง

- [ ] **Step 1: เขียนเทสที่ล้ม**

```ts
it('TC-076 | ข้อมูลจำลองมีเงินเข้าออกครบ 4 แท็กใน 21 วัน และยอดต่อกันถูกต้อง', () => {
  const s = demoShop();
  const f = cashFlow(s, { end: '2026-11-25', days: 21 });
  for (const k of FUND_KINDS) expect(f.totals.byKind[k]).toBeGreaterThan(0);
  expect(f.days.filter((d) => d.inTotal > 0).length).toBeGreaterThanOrEqual(15);
  expect(cashFlow(s, { end: '2026-10-20', days: 1 }).totals.inTotal).toBeGreaterThan(0); // ยอดตั้งต้นลงวัน 2026-10-20 นอกช่วง 21 วัน
  for (const fund of s.funds) {
    const h = s.fundHistory.filter((x) => x.fundId === fund.id);
    h.slice(1).forEach((x, i) => expect(x.from).toBe(h[i].to));
    expect(h.at(-1)!.to).toBe(fund.balance);
  }
});
```

- [ ] **Step 2: รันให้ล้ม** — `npx vitest run tests/tf/logic/cash-flow.test.ts -t TC-076` → FAIL
- [ ] **Step 3: ทำให้ผ่าน** ตามลำดับข้างบน แล้วแก้ `tests/domain/dashboard.test.ts:12` ให้เช็คว่ายอดกองเท่ากับ `to` ตัวสุดท้ายของประวัติแทนการตรึงค่า
- [ ] **Step 4: รันให้ผ่าน** — `npm test` → PASS ทั้งหมด
- [ ] **Step 5: Commit** — `feat(demo): daily money in/out across the last three weeks`

### Task 5: หน้ากองเงิน — "เพิ่มรายการ" และแท็กในประวัติ

**Files:**
- Modify: `src/app/pages/money/Funds.tsx`
- Modify: `tests/app-test-kit/F-005-funds.spec.ts` (TC-024, TC-025 และตัวช่วยบรรทัด 14–16)

**Interfaces:**
- Consumes: action `recordFundEntry`, `adjustFund`; `ENTRY_KINDS`, `FUND_KIND_LABEL`, `isInflow`, `fundKind` (Task 1–2)
- Produces: `KIND_DOT: Record<FundKind, string>` (คลาสสีจุดของแต่ละแท็ก) ใน `src/app/pages/money/fundKind.ts` — Task 6 ใช้ร่วม

ข้อความบนจอ (ตายตัว): ปุ่มต่อแถว `เพิ่มรายการ`; หัวหน้าต่าง `เพิ่มรายการ · <ชื่อกอง>`; กลุ่มปุ่มประเภท aria-label `ประเภท`; ช่อง `จำนวนเงิน (บาท)`, `หมายเหตุ`; บรรทัด `ยอดหลังบันทึก <x> บาท`; ปุ่ม `บันทึกรายการ`; ลิงก์สลับ `ปรับยอดจากการนับเงินจริง` → ฟอร์มเดิม (`ยอดคงเหลือใหม่ (บาท)`, `เหตุผลที่ปรับ`, ปุ่ม `บันทึกยอด`) พร้อมลิงก์กลับ `เพิ่มรายการแทน`; ข้อผิดพลาดฝั่งจอ `กรอกจำนวนเงินมากกว่า 0`; toast `บันทึกรายการแล้ว`
ตารางประวัติ: เพิ่มคอลัมน์ `ประเภท` แสดงจุดสี + `FUND_KIND_LABEL[fundKind(h, state)]`

- [ ] **Step 1: เขียนเทส e2e ที่ล้ม** ใน `F-005-funds.spec.ts`
  - `TC-077 | เพิ่มรายการรับเงินหน้าร้านแล้วยอดกองเพิ่มและประวัติขึ้นแท็ก`: อ่านยอด `fund-working` ก่อน → กด `เพิ่มรายการ` → เลือก `รับเงินหน้าร้าน` → กรอก `1600` → `บันทึกรายการ` → ยอดเพิ่ม 1,600.00 และแถวแรกของประวัติมี `รับเงินหน้าร้าน`
  - แก้ TC-024/TC-025 ให้เข้าฟอร์มปรับยอดผ่าน `เพิ่มรายการ` → `ปรับยอดจากการนับเงินจริง` และอ่านยอดเริ่มต้นจากจอแทน `2,450.00`
- [ ] **Step 2: รันให้ล้ม** — `npx playwright test tests/app-test-kit/F-005-funds.spec.ts` → TC-077 FAIL
- [ ] **Step 3: ทำให้ผ่าน** — ใช้ `Panel`/`Input`/`Label`/`Button` เดิมใน `Funds.tsx`; กลุ่มปุ่มประเภทเป็น radio group; ส่ง `from: fund.balance`; แปลงบาทด้วย `toSatang`
- [ ] **Step 4: รันให้ผ่าน** — `npm run typecheck && npx playwright test tests/app-test-kit/F-005-funds.spec.ts` → PASS
- [ ] **Step 5: Commit** — `feat(funds): add tagged entries from the funds page`

### Task 6: การ์ด "เงินเข้าและเงินออก" ในหน้าภาพรวม (งานหลัก)

**Files:**
- Modify: `src/app/pages/overview/charts.tsx` (เพิ่ม `CashFlowChart`, ขยาย tone ของ `Kpi`)
- Modify: `src/app/pages/overview/charts.css`
- Modify: `src/app/pages/overview/Overview.tsx` (แถบใหม่ระหว่าง grid บนสุดกับ section "สต็อกและค่าใช้จ่าย")
- Test: `tests/tf/logic/cash-flow.test.ts` (barHeight), `tests/app-test-kit/F-006-overview.spec.ts`

**Interfaces:**
- Consumes: `cashFlow`, `CashFlow` (Task 3); `FUND_KINDS`, `FUND_KIND_LABEL`, `isInflow` (Task 1); `KIND_DOT` (Task 5)
- Produces: `CashFlowChart({ state, end }: { state: ShopState; end: string })` (`data-testid="cashflow"`); `barHeight(value: Satang, max: Satang): number` (เปอร์เซ็นต์ 0–100, `value ≤ 0` หรือ `max ≤ 0` → 0) export จาก `charts.tsx`

พฤติกรรม (จาก spec หัวข้อ UI):
- ตัวกรอง: `ChartSelect` กองเงิน (`ทุกกองเงิน` + `state.funds`), `ChartSelect` ช่วง (`7 วัน`/`14 วัน`/`30 วัน`, ค่าเริ่ม 7), `<input type="date">` aria-label `วันสิ้นสุด` ค่าเริ่ม = prop `end` (Overview ส่ง `chartEnd`)
- บรรทัดรอง: `"<fmtDate from> – <fmtDate to> · บาท"` + `" · ข้อมูลจำลอง"` เมื่อ `state.demo`
- ตัวเลข: `เงินเข้ารวม` / รอง `เติมเงิน <x> บาท`; `เงินออกรวม` / รอง `จ่ายตามบิล <x> บาท`; `เงินสุทธิ` / รอง `เงินเข้ามากกว่าเงินออก` | `เงินออกมากกว่าเงินเข้า` | `เงินเข้าเท่ากับเงินออก` (ตัวเลขเป็นบาทเต็มด้วย `baht()` เดิม)
- สลับมุมมอง: ปุ่มคู่ `แยกเข้า–ออก` (ค่าเริ่ม) / `เทียบคู่` แบบ `aria-pressed`
- แท่ง: ซ้อนตามลำดับ `FUND_KINDS`, สูงตาม `barHeight(ค่าแท็ก, max ของ inTotal/outTotal ทั้งช่วง)`, ป้าย `+x` / `−x` ซ่อนเมื่อยอดเป็น 0; แต่ละคอลัมน์วันเป็น `<button>` aria-label `"<fmtDate> เงินเข้า <x> บาท เงินออก <y> บาท"`, `aria-pressed` เมื่อถูกเลือก; ส่วนแท่งใช้ `data-testid="bar"`
- รายการ: หัว `รายการในช่วงนี้ · N รายการ` หรือ `<fmtDate> · N รายการ` + ปุ่ม `แสดงทั้งช่วง`; `ChartSelect` `ทุกประเภท` + 4 แท็ก; แถวละ จุด, วันที่, `title`, รอง `"<ป้ายแท็ก> · <ชื่อกอง>"`, ยอด `+x บาท`/`−x บาท`
- ช่วงว่าง: `ยังไม่มีเงินเข้าออกในช่วงนี้`
- 30 วันบนจอแคบ: กล่องกราฟ `overflow-x: auto` ความกว้างคอลัมน์ขั้นต่ำคงที่

- [ ] **Step 1: เขียนเทสที่ล้ม**
  - logic: `TC-078 | barHeight ตัดค่าติดลบที่ 0` → `expect(barHeight(-300, 1000)).toBe(0); expect(barHeight(500, 1000)).toBe(50); expect(barHeight(5, 0)).toBe(0)`
  - e2e `TC-079 | การ์ดเงินเข้าออกบนข้อมูลจำลอง`: เห็น `data-testid="cashflow"`, 7 คอลัมน์วัน; กดคอลัมน์สุดท้าย → หัวรายการเป็นวันนั้น; เปลี่ยนกองเงินเป็น `เงินทุน` → หัวกลับเป็น `รายการในช่วงนี้`; กด `เทียบคู่` → ปุ่มนั้น `aria-pressed="true"`; เลือกช่วง `30 วัน` → 30 คอลัมน์
- [ ] **Step 2: รันให้ล้ม** — `npx vitest run tests/tf/logic/cash-flow.test.ts -t TC-078 && npx playwright test tests/app-test-kit/F-006-overview.spec.ts` → FAIL
- [ ] **Step 3: ทำให้ผ่าน** — การเลือกวันเก็บใน state ของคอมโพเนนต์ ล้างเมื่อกองเงิน/ช่วง/วันสิ้นสุดเปลี่ยน; สีใช้ตัวแปร CSS ใหม่ 4 ตัวใน `charts.css` (`--cf-topup` ฟ้า, `--cf-storefront` เขียว, `--cf-bill` ชมพูแดง, `--cf-other` ส้มอ่อน) ใช้ชุดเดียวกับ `KIND_DOT`
- [ ] **Step 4: รันให้ผ่าน** — `npm run typecheck && npm test && npx playwright test tests/app-test-kit/F-005-funds.spec.ts tests/app-test-kit/F-006-overview.spec.ts` → PASS
- [ ] **Step 5: ตรวจด้วยตา** — `npm run dev` เปิดหน้าภาพรวมร้านจำลอง เทียบกับภาพต้นแบบทั้งสองมุมมอง ที่ความกว้าง 1280 และ 390
- [ ] **Step 6: Commit** — `feat(overview): money in and out dashboard`

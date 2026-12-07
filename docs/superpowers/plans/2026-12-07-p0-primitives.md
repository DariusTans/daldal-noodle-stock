# P0 — Primitives & Tokens (ส่วนแรกของ Prototype UI Parity)

แผนแม่: [2026-12-07-prototype-ui-parity.md](./2026-12-07-prototype-ui-parity.md) (หมวด 1 + การตัดสินใจ D-1, D-2, D-4)
สถานะ: **ร่าง — รอยืนยันก่อนลงมือ**
การทดสอบ: tf-kit **unit test เท่านั้น** (`tests/tf/logic/**/*.test.ts`, รัน `npx vitest run -c vitest.tf.config.ts`); ส่วนที่เป็นหน้าตาตรวจด้วย typecheck + build + screenshot เทียบ prototype (ไม่เขียน e2e ในรอบนี้)

## เป้าหมาย
ทำ component พื้นฐานให้มีหน้าตาแบบ prototype ก่อน แล้ว P1–P6 นำไปใช้ หลังจบ P0 ทุกหน้าจะเปลี่ยนรูปทรงอัตโนมัติ (ปุ่ม pill, การ์ดโค้ง 20, dialog สีครีม, tab เส้นใต้, toast ขวาล่าง) **โดยไม่แก้ไฟล์ในหน้า** (`src/app/pages/**`) ยกเว้นที่ระบุไว้ในแผน

## ขอบเขต
- ทำ: `src/app/components/ui/*`, component ใหม่ใน `src/app/components/`, `src/app/index.css`, logic แบบ pure 2 ชุด (มี unit test), ตั้งค่า Toaster ใน `src/app/state.tsx`
- ไม่ทำ: เปลี่ยน layout ของหน้า, top bar (P1), ใช้ Stepper ใน Round.tsx (P2), เปลี่ยนรูปแบบเงิน (D-1 = คงเดิม)

## ข้อจำกัดที่ต้องระวัง
- Button/Card/Badge/Dialog/Sheet/Tabs/Table ถูกใช้ทั้งแอป การเปลี่ยนค่า default จะกระทบทุกหน้า **ตั้งใจให้เป็นแบบนั้น** แต่ห้ามลบ variant หรือ prop ที่มีอยู่ (API ต้องเข้ากันได้ย้อนหลัง)
- `SHEET_DIALOG` ใน `src/app/lib/utils.ts` (dialog เต็มจอบนมือถือ) ต้องยังทำงาน หลังแก้ Dialog ให้เช็ก dialog พิกัดร้านใน Settings
- เทสต์เดิม (`npm test`) และ e2e เดิมห้ามพังเพราะข้อความเปลี่ยน ใน P0 ห้ามเปลี่ยน copy ยกเว้น aria-label ของปุ่มปิด (ดู T6)

---

## T1 — Logic: tone ของสถานะ (unit test)

**ไฟล์ใหม่:** `src/app/lib/status.ts`
```ts
import type { RequestStatus } from '@/domain/types';
import type { RoundStatus } from '@/domain/rounds';

export type Tone = 'pending' | 'info' | 'success' | 'attention' | 'neutral';

/** สีของ chip สถานะรอบ: กำลังทำ = amber, พร้อมส่งออก = ฟ้า, ส่งออกแล้ว = lime ✓ */
export const ROUND_TONE: Record<RoundStatus, Tone> = {
  awaitingPos: 'pending',
  reviewPlan: 'pending',
  recordPurchases: 'pending',
  reviewOpening: 'pending',
  readyToExport: 'info',
  exported: 'success',
};

/** สีของ chip สถานะคำขอจ่าย ตาม prototype */
export const REQUEST_TONE: Record<RequestStatus, Tone> = {
  review: 'pending',
  due: 'info',
  paid: 'success',
  returned: 'attention',
};
```
> ต้องเช็กว่า `@/` resolve ได้ใน vitest.tf (vite alias อยู่ใน `vite.config.ts` ไม่ได้อยู่ใน `vitest.tf.config.ts`) ถ้าไม่ได้ ให้ใช้ relative import แทน **ห้ามแก้ config**

**เทสต์:** `tests/tf/logic/status-tone.test.ts`
```ts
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
  it('รอบที่กำลังทำเป็น pending ส่งออกแล้วเป็น success', () => {
    expect(ROUND_TONE.reviewPlan).toBe('pending');
    expect(ROUND_TONE.readyToExport).toBe('info');
    expect(ROUND_TONE.exported).toBe('success');
  });
  it('คำขอ: รออนุมัติ amber / รอจ่าย ฟ้า / จ่ายแล้ว lime / ส่งกลับ แดงอ่อน', () => {
    expect(REQUEST_TONE).toEqual({ review: 'pending', due: 'info', paid: 'success', returned: 'attention' });
  });
});
```
ลำดับ: เขียนเทสต์ → รันให้ fail → เขียนโค้ด → รันให้ pass

## T2 — Logic: สถานะของ stepper รอบ (unit test, D-4)

**แก้:** `src/domain/rounds.ts` (และ export ผ่าน `src/domain/index.ts` ถ้าไฟล์นั้น re-export อยู่)
```ts
export type StepKey = 'plan' | 'purchases' | 'opening';
export type StepState = 'done' | 'current' | 'todo' | 'locked';
export interface RoundStep { key: StepKey; n: 1 | 2 | 3; label: string; state: StepState }

export const ROUND_STEP_LABEL: Record<StepKey, string> = {
  plan: 'เตรียมซื้อ',
  purchases: 'บันทึกของซื้อ',
  opening: 'เตรียมยอดเปิดร้าน',
};

/** ขั้นที่ควรเปิดเมื่อเข้ารอบ (ย้ายมาจาก Round.tsx) */
export function defaultStep(r: Round): StepKey { … }

/** D-4: ก่อนรับยอด POS ขั้น 2–3 locked; หลังรับยอด เปิดได้ทุกขั้น */
export function roundSteps(r: Round): RoundStep[] { … }
```
ตารางพฤติกรรม (ต้องตรงกับเทสต์):

| status | plan | purchases | opening | defaultStep |
|---|---|---|---|---|
| awaitingPos | current | locked | locked | plan |
| reviewPlan | current | todo | todo | plan |
| recordPurchases | done | current | todo | purchases |
| reviewOpening | done | done | current | opening |
| readyToExport | done | done | done | opening |
| exported | done | done | done | opening |

**เทสต์:** `tests/tf/logic/round-steps.test.ts`
- สร้าง `Round` ทีละสถานะ (ใช้ fixture แบบเดียวกับ `tests/domain/*.test.ts`: `emptyShop()` + ตั้ง `posImport`, `planSaved`, `purchases`, `opening`, `openingStale`, `exports`)
- เทสต์แบบ table-driven ครบ 6 แถวข้างบน
- เพิ่ม 1 เคส: `openingStale = true` ที่มี purchases แล้ว → opening = current (ไม่ใช่ done)
- label ครบ 3 ขั้น และ n = 1, 2, 3

> ห้ามเปลี่ยน `roundStatus()` เดิม ส่วน Round.tsx ยังไม่ต้องเปลี่ยนมาใช้ `defaultStep` (ทำใน P2)

## T3 — Tokens & base styles (`src/app/index.css`)
- เพิ่ม token: `--radius-card: 20px`, `--radius-dialog: 24px`, `--shadow-card: inset 0 1px 0 rgba(255,255,255,.88), 0 8px 20px rgba(36,39,39,.055)`, `--card-border: #e6e5df`, `--header: rgba(36,39,39,.9)`, `--header-text: #d5d2c7`, `--header-hover: #3a3c35`, `--success-text: #37421d`, `--success-border: #b6ca69`
- map เข้า `@theme inline`: `--color-success-text`, `--color-success-border`, `--color-card-border`, `--color-header*`, `--shadow-card`, `--radius-card`, `--radius-dialog`
- `body`: เพิ่ม glow เหลืองจางด้วย radial-gradient คงที่ (`background-attachment: fixed`, ไม่มีรูปภาพ)
- utility สำหรับหัวข้อ: `.page-title` (48px/740, mobile 32px), `.band-title` (38px/740, mobile 28px), `.card-title-lg` (22px/700)
- เคารพ `prefers-reduced-motion`

## T4 — Button (`components/ui/button.tsx`)
- ฐาน: `rounded-full`; `default` size `h-11 px-5`; `sm` `h-9 px-3.5`; `lg` `h-12 px-6`; `icon` `size-10 rounded-full`
- `outline`: `border-border bg-field text-primary-text hover:bg-accent`
- `ghost`: `text-primary-text hover:bg-accent`
- focus: `focus-visible:ring-[3px] focus-visible:ring-ring` (เข้มกว่าเดิม)
- คง variant และ size เดิมครบทุกตัว

## T5 — Card / Table / Badge
- `Card`: `rounded-[var(--radius-card)] border-card-border bg-card/95 shadow-[var(--shadow-card)]`
- `CardFooter`: เพิ่ม prop `band?: boolean` → `-mb-5 mt-auto rounded-b-[inherit] border-t bg-muted/70 py-3` (footer beige แบบ prototype)
- `TableHeader`: `bg-muted/70` และ `TableHead` เป็น `text-xs font-medium text-muted-foreground`
- `Badge`: `rounded-full`; เพิ่ม variant `success` (`border-success-border bg-lime text-success-text`) และ `attention` (alias ของ destructive เดิม); ห้ามลบ variant เดิม

## T6 — Dialog / Sheet (drawer)
- `DialogOverlay`: `bg-black/45 backdrop-blur-sm`
- `DialogContent`: `rounded-[var(--radius-dialog)] bg-background`, ปุ่ม X มี aria-label "ปิดหน้าต่าง" (sr-only text เปลี่ยนจาก "ปิด") **ก่อนแก้ให้ grep e2e/tests ว่ามีที่อ้าง "ปิด" อยู่หรือไม่**
- `DialogFooter`: มือถือให้ปุ่มกว้างเต็ม `[&>*]:w-full sm:[&>*]:w-auto` (ตอนนี้เป็น flex-col-reverse อยู่แล้ว primary จึงอยู่บน ตรงกับ prototype)
- `SHEET_DIALOG`: เปลี่ยน `sm:rounded-xl` เป็น `sm:rounded-[var(--radius-dialog)]`
- `SheetContent side="right"`: `w-full sm:max-w-[540px] bg-background` (มือถือเต็มจอ), overlay blur แบบเดียวกัน; เมนูผู้ใช้ที่ใช้ Sheet อยู่ต้องยังดูดี (ถ้ากว้างไปให้ส่ง className `sm:max-w-sm` ที่จุดเรียกใน `Layout.tsx`; เป็นการแก้หน้าเพียงจุดเดียวที่อนุญาต)

## T7 — Tabs แบบเส้นใต้
- เพิ่ม prop `variant?: 'pill' | 'underline'` ให้ `TabsList` และ `TabsTrigger` (ค่า default = `pill` = แบบเดิม)
- `underline`: list `h-auto w-full justify-start gap-4 rounded-none border-b bg-transparent p-0`; trigger `rounded-none border-b-2 border-transparent px-1 pb-2.5 data-[state=active]:border-primary data-[state=active]:text-foreground data-[state=active]:shadow-none`
- ส่งต่อ variant ผ่าน context เพื่อให้ trigger ไม่ต้องรับ prop ซ้ำ
- ยังไม่เปลี่ยนจุดที่เรียกใช้ (P3/P5 จะเปลี่ยนเอง)

## T8 — Component ใหม่
| ไฟล์ | API | หน้าตา |
|---|---|---|
| `components/StatusChip.tsx` | `<StatusChip tone={Tone}>{label}</StatusChip>` | ใช้ Badge; ไอคอน `Check` เมื่อเป็น success, `ArrowLeft` เมื่อเป็น attention, ไม่มีไอคอนเมื่อเป็น pending/info |
| `components/Stepper.tsx` | `<Stepper steps={RoundStep[]} value={StepKey} onChange />` | แถว 3 ปุ่มกว้างเท่ากัน (role=tablist): วงกลมเลข หรือ ✓ เมื่อ done; ขั้นที่เลือก = `bg-primary-tint text-primary-text` + เส้นใต้เหลือง 2px; locked = disabled + `aria-disabled`; มือถือใช้ป้ายเต็ม ตัวอักษรเล็กลง |
| `components/StickyActionBar.tsx` | `<StickyActionBar start={…} end={…} />` | `sticky bottom-0` (มือถือ `bottom-[57px]` เหนือ bottom nav), พื้น beige `bg-surface/95 backdrop-blur`, border-t, ปุ่มซ้ายและขวา |
| `components/PageHeader.tsx` | `<PageHeader title description actions back? />` | H1 `.page-title` + คำบรรยาย muted + actions ชิดขวา (มือถือย้ายไปอยู่ใต้คำบรรยาย ชิดซ้าย) + ลิงก์ย้อนกลับ "← …" ด้านบน (ถ้ามี) |
| `components/IconTile.tsx` | `<IconTile icon tone? />` | ช่องไอคอนขนาด 40 ขอบโค้ง 12 ใช้ในการ์ด "งานวันนี้" และแถวไฟล์ POS |

ทุกตัวไม่มี logic ของตัวเอง (logic อยู่ใน T1/T2 ที่มีเทสต์)

## T9 — Toast
- `state.tsx`: `position="bottom-right"`, `offset={{ bottom: 96, right: 24 }}` (ไม่บัง StickyActionBar), `mobileOffset={{ bottom: 57 + 72 + 12 }}` (เหนือ bottom nav และ sticky bar)
- **ก่อนใช้ ตรวจว่า sonner 2.0.8 รองรับ `offset` แบบ object และ `mobileOffset`** (ดู `node_modules/sonner/dist/index.d.ts`) ถ้าไม่รองรับ ใช้ CSS var `--offset` แทน
- `sonner.tsx`: ให้ toast มีขอบโค้ง 14 และ shadow แบบการ์ด

## T10 — หน้าโชว์ component (ไม่บังคับ, แนะนำให้ทำ)
- `src/app/pages/dev/UiKit.tsx` + route `/dev/ui` **เฉพาะ `import.meta.env.DEV`**: แสดง Button ทุก variant, Card + footer band, Table, Badge/StatusChip ทุก tone, Dialog, Sheet, Tabs ทั้งสองแบบ, Stepper ทุกสถานะ, StickyActionBar, PageHeader
- ใช้สำหรับ screenshot เทียบกับ prototype และสำหรับ phase ถัดไป

---

## การตรวจรับ (ต้องผ่านทุกข้อ ห้ามบอกว่าเสร็จก่อนมีหลักฐาน)
1. `npx vitest run -c vitest.tf.config.ts` → T1 และ T2 ผ่าน (บันทึกผลลง tf-kit)
2. `npm test` → เทสต์เดิมผ่านทั้งหมด
3. `npx tsc -b` และ `npm run build` → ไม่มี error
4. Screenshot 1440 และ 390 ของ `/dev/ui`, login, ภาพรวม, รายการรอบ, หน้ารอบ, เงินร้าน, dialog สร้างคำขอ, ตั้งค่า (dialog พิกัด), เมนูผู้ใช้ เทียบกับ `scratchpad\v2\p1-p3\shots` ต้องไม่มีอะไรแตก: ปุ่มไม่ล้น, dialog เต็มจอบนมือถือยังใช้ได้, toast ไม่บังปุ่ม
5. `git diff --stat` ต้องไม่มีไฟล์ใน `src/app/pages/**` นอกจาก `Layout.tsx` (เฉพาะ T6) และ `pages/dev/*` (T10)

## ลำดับและการแบ่งงาน
- T1, T2: ทำก่อน (TDD) ใช้เวลาน้อย ทำ inline ได้
- T3 → (T4, T5, T6, T7 ทำพร้อมกันได้ เพราะคนละไฟล์) → T8 → T9 → T10 → ตรวจรับ
- ถ้าใช้ sub-agent: แนะนำไม่เกิน 2 ตัว (A: T4+T5+T7 · B: T6+T9) แล้วรวมกันตอน T8 เพื่อประหยัด usage; งานเหล่านี้เป็น style ล้วน ใช้ model ที่ถูกกว่าได้ (sonnet)
- Commit แยกตาม task บน branch v2 (หรือแตก branch `ui-parity-p0` ตามที่คุณสะดวก)

## คำถามก่อนลงมือ
1. T10 (หน้า `/dev/ui`) ทำไหม? (แนะนำทำ ช่วยให้ตรวจ phase ถัดไปง่าย)
2. ทำบน v2 ตรงๆ หรือแตก branch ใหม่?

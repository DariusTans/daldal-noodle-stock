# สแกนบิลหลายภาพ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **โปรเจกต์นี้ใช้ tf-kit** (ดู CLAUDE.md): ระหว่างทำแผนนี้ ห้ามเรียก skill `superpowers:*` ที่ทำซ้ำกับ tf-kit (TDD, debugging, verification, code review) ให้ทำ test-first ตามขั้นในแผนนี้แทน

**Goal:** ให้ "สแกนบิล" รับได้ 1–4 ภาพต่อใบเสร็จ อ่านทีละภาพผ่าน `/api/bill-scan` เดิม แล้วรวมเป็นบิลเดียว หน้าตรวจแบ่งกลุ่มรายการตาม "ภาพ N"

**Architecture:** ทุกอย่างอยู่ฝั่ง client เซิร์ฟเวอร์ไม่ต้องแก้
- ฟังก์ชัน pure `mergeScannedBills` รวมผลหลายภาพ
- `stitchLayout` กับ `stitchImages` ต่อรูปต้นฉบับเป็น JPEG เดียว ใช้เป็นหลักฐาน
- `ScanBill.tsx` แยก dialog เลือกภาพออกเป็น `ScanBillPhotos.tsx` และหน้าตรวจรู้ว่าแต่ละบรรทัดมาจากภาพไหน (`Line.photo`)

**Tech Stack:** React 19 + TypeScript, Radix Dialog (shadcn), Vitest (node env), Playwright (`tests/app-test-kit`)

**Spec:** `docs/superpowers/specs/2026-12-11-bill-scan-multi-photo-design.md`

## Global Constraints

- ไม่แก้ `/api/bill-scan`, `src/server/*` หรือ schema ฐานข้อมูล
- จำนวนภาพต่อบิล: สูงสุด **4**
- ภาพรวมหลักฐาน: กว้างไม่เกิน **1600px**, JPEG quality **0.85**, ขนาดต้องไม่เกิน **5,242,880 bytes** (`STORED_ATTACHMENT_MAX_BYTES`)
- ชื่อร้านกับเลขบิล: เอาจากภาพแรกที่มีค่า ยอดบิล: เอาจากภาพสุดท้ายที่มียอดพิมพ์อยู่
- บิลภาพเดียว: หน้าตรวจต้องเหมือนเดิมทุกอย่าง (ไม่มีหัวกลุ่ม ตัวเลือกส่วนลดยังเป็น `"2. ชื่อ"`) และอัปโหลดไฟล์ต้นฉบับเดิม ไม่ใช่ภาพรวม
- ข้อความ UI เป็นภาษาไทย touch target 48px (`FIELD` / `h-12`) ตามไฟล์เดิม
- รหัส tf-kit ใหม่: F-009 → TC-050 (logic merge), TC-051 (logic stitch layout), TC-052 (browser 2 ภาพ happy), TC-053 (browser ภาพหนึ่งอ่านไม่ผ่าน)

## Review Focus

1. **ภาพที่ 2 อ่านไม่ผ่าน แต่ภาพที่ 1 ผ่าน** → ต้องไม่ส่งภาพ 1 ไปอ่านซ้ำ (เสียเครดิต) และกด "อ่านบิล" ใหม่แล้วส่งเฉพาะภาพที่ล้ม — ใส่ใน TC-053 (Task 5)
2. **ภาพแรกไม่มียอดพิมพ์** (`receiptToScannedBill` ใส่ผลรวมรายการแทน) → ยอดบิลต้องไม่ใช่ผลรวมของภาพ 1 — ใส่ใน TC-050 (Task 1)
3. **ส่วนลดอยู่ภาพ 2 แต่สินค้าอยู่ท้ายภาพ 1** → ต้องชี้ข้ามภาพได้ และค่าเริ่มต้นชี้ไปที่สินค้าก่อนหน้าแม้อยู่คนละภาพ — ใส่ใน TC-052 (Task 5)
4. **ยืนยันแล้วบันทึกล้มครึ่งทาง แล้วกดซ้ำ** → ภาพรวมต้องเป็นไฟล์เดิม (hash เดิม) ไม่อย่างนั้นจะเจอข้อความ "บิลนี้บันทึกในรอบนี้ไปแล้ว" ผิดๆ — แก้โดยเก็บภาพรวมไว้ใน draft (Task 4) ไม่มี E2E
5. **ภาพที่ 5** → ไม่มีปุ่ม "ถ่ายต่อ" แล้ว — ใส่ใน TC-052 (Task 5) ผ่าน `toHaveCount(0)` เมื่อครบ 4 ภาพ

---

### Task 1: `mergeScannedBills` (TC-050)

**Files:**
- Modify: `src/app/pages/stock/billReader.ts`
- Test: `tests/tf/logic/bill-scan.test.ts` (เพิ่ม describe ใหม่)

**Interfaces:**
- Produces:
  ```ts
  export interface MergedLine extends ScannedLine { photo: number } // index ของภาพ เริ่มที่ 0
  export interface MergedBill { vendorName: string; receiptNo: string; total: number; lines: MergedLine[] }
  export function mergeScannedBills(bills: ScannedBill[]): MergedBill
  ```

- [ ] **Step 1: เขียน test ที่ยังไม่ผ่าน** ใน `describe('TC-050 | mergeScannedBills (บิลหลายภาพ)')`

```ts
const bill = (o: Partial<ScannedBill> & { lines: ScannedLine[] }): ScannedBill =>
  ({ vendorName: '', receiptNo: '', total: o.lines.reduce((s, l) => s + l.amount, 0), ...o });
const L = (name: string, amount: number) => ({ name, qty: 1, amount });

it('ภาพเดียว: คืนค่าเดิม ทุกบรรทัด photo 0', () => {
  expect(mergeScannedBills([bill({ vendorName: 'แม็คโคร', receiptNo: '1', total: 50, lines: [L('a', 50)] })]))
    .toEqual({ vendorName: 'แม็คโคร', receiptNo: '1', total: 50, lines: [{ ...L('a', 50), photo: 0 }] });
});
it('ต่อรายการตามลำดับภาพ และติดเลขภาพ', () => {
  const m = mergeScannedBills([bill({ lines: [L('a', 10), L('b', 20)] }), bill({ lines: [L('c', 30)] })]);
  expect(m.lines.map((l) => [l.name, l.photo])).toEqual([['a', 0], ['b', 0], ['c', 1]]);
});
it('ร้านและเลขบิลจากภาพแรกที่มีค่า', () => {
  const m = mergeScannedBills([bill({ receiptNo: '77', lines: [] }), bill({ vendorName: 'บิ๊กซี', receiptNo: '88', lines: [] })]);
  expect([m.vendorName, m.receiptNo]).toEqual(['บิ๊กซี', '77']);
});
it('ยอดจากภาพสุดท้ายที่มียอดพิมพ์ (ไม่ใช่ผลรวมของภาพแรก)', () => {
  // ภาพ 1 ไม่มียอดพิมพ์ → total = ผลรวมของตัวเอง (30), ภาพ 2 พิมพ์ยอดทั้งบิล 60
  expect(mergeScannedBills([bill({ lines: [L('a', 10), L('b', 20)] }), bill({ total: 60, lines: [L('c', 30)] })]).total).toBe(60);
});
it('ไม่มีภาพไหนพิมพ์ยอด → ผลรวมทุกรายการ ปัด 2 ตำแหน่ง', () => {
  expect(mergeScannedBills([bill({ lines: [L('a', 0.1)] }), bill({ lines: [L('b', 0.2)] })]).total).toBe(0.3);
});
```

- [ ] **Step 2: รัน test ให้ล้มก่อน** — `npx vitest run tests/tf/logic/bill-scan.test.ts` → FAIL (`mergeScannedBills` ไม่มี export)

- [ ] **Step 3: เขียน `mergeScannedBills`** ใน `billReader.ts`
  - "มียอดพิมพ์" หมายถึง `|b.total - sum(b.lines.amount)| >= 0.005`
  - ยอด = `total` ของบิลสุดท้ายที่มียอดพิมพ์ ถ้าไม่มีเลย ใช้ผลรวมของทุกรายการ ผ่าน `r2`
  - ถ้ามีภาพเดียว คืน `total` ของภาพนั้นตรงๆ ไม่ต้องเช็ค
  - ถ้า `bills` เป็น array ว่าง ให้ throw `Error('no bills')`

- [ ] **Step 4: รัน test ให้ผ่าน** — คำสั่งเดิม → PASS ทั้ง TC-049 และ TC-050

- [ ] **Step 5: Commit** — `feat(stock): merge OCR results of several bill photos (TC-050)`

---

### Task 2: ต่อภาพเป็นหลักฐาน (TC-051)

**Files:**
- Create: `src/app/lib/stitchImages.ts`
- Test: `tests/tf/logic/stitch-images.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function stitchLayout(sizes: { width: number; height: number }[], maxWidth?: number /* 1600 */):
    { width: number; height: number; rows: { y: number; height: number }[] }
  export async function stitchImages(files: File[], maxBytes?: number /* 5_242_880 */): Promise<File> // JPEG, name `bill-${files.length}-photos.jpg`
  ```

- [ ] **Step 1: เขียน test ที่ยังไม่ผ่าน** ใน `describe('TC-051 | stitchLayout (ต่อภาพบิล)')` (test เฉพาะ `stitchLayout` เพราะ vitest รันบน node ไม่มี canvas ส่วน `stitchImages` ให้ E2E ใน Task 5 ครอบ)

```ts
it('ความกว้าง = ภาพที่แคบที่สุด แต่ไม่เกิน 1600 แล้วย่อความสูงตามสัดส่วน', () => {
  expect(stitchLayout([{ width: 3000, height: 4000 }, { width: 2000, height: 1000 }]))
    .toEqual({ width: 1600, height: 2133 + 800, rows: [{ y: 0, height: 2133 }, { y: 2133, height: 800 }] });
});
it('ภาพเล็กกว่า maxWidth ไม่ขยาย', () => {
  expect(stitchLayout([{ width: 800, height: 1000 }, { width: 1000, height: 500 }]).width).toBe(800);
});
it('maxWidth กำหนดเองได้', () => {
  expect(stitchLayout([{ width: 3000, height: 3000 }], 900)).toEqual({ width: 900, height: 900, rows: [{ y: 0, height: 900 }] });
});
```

- [ ] **Step 2: รัน test ให้ล้มก่อน** — `npx vitest run tests/tf/logic/stitch-images.test.ts` → FAIL

- [ ] **Step 3: เขียน `stitchLayout` แล้วตามด้วย `stitchImages`**
  - `stitchLayout`: ความสูงแต่ละแถวใช้ `Math.round(h * width / w)`
  - `stitchImages`:
    - decode ภาพด้วย `createImageBitmap` แล้ววาดบน canvas พื้นขาว ตามแบบของ `shrinkImage`
    - ลองบีบตามลำดับ `[1600, 0.85] → [1600, 0.7] → [1200, 0.7] → [900, 0.6]` ใช้ผลแรกที่ขนาด ≤ `maxBytes`
    - ถ้าไม่มีผลไหนผ่าน ให้ throw `Error('รูปบิลรวมกันใหญ่เกิน 5 MB ลองถ่ายให้น้อยภาพลง')`
    - decode ไม่ได้ ให้ throw `Error('อ่านรูปนี้ไม่ได้ ลองถ่ายใหม่เป็น JPG')`
    - ปิด bitmap ทุกตัวใน `finally`

- [ ] **Step 4: รัน test ให้ผ่าน** — PASS และ `npx tsc --noEmit -p .` ต้องไม่มี error

- [ ] **Step 5: Commit** — `feat(stock): stitch bill photos into one evidence image (TC-051)`

---

### Task 3: dialog เลือกภาพ "ภาพบิล"

**Files:**
- Create: `src/app/pages/stock/ScanBillPhotos.tsx`
- Modify: `src/app/pages/stock/ScanBill.tsx` (ส่วน `onPhoto` และ dialog "อ่านบิล" บรรทัด 72–117, 233–248)

**Interfaces:**
- Consumes: `api.scanBill(shopId, blob, name)` (เดิม), `shrinkImage` (เดิม), `mergeScannedBills` (Task 1)
- Produces:
  ```ts
  export interface BillPhoto { key: string; file: File; small: File; preview: string; bill?: ScannedBill; error?: string }
  export const MAX_PHOTOS = 4;
  export function ScanBillPhotos(props: {
    photos: BillPhoto[]; reading: boolean;
    onAdd(f: File | undefined): void; onReplace(key: string, f: File | undefined): void; onRemove(key: string): void;
    onRead(): void; onCancel(): void;
  }): JSX.Element
  ```
  `ScanBill` เป็นเจ้าของ state ทั้งหมด ตัว dialog แค่แสดงผล

- [ ] **Step 1: ทำ dialog `ScanBillPhotos`** (ทั้ง Step นี้ไม่มี unit test เพราะ TC-052/053 ใน Task 5 ครอบ UI นี้)
  - Dialog title **"ภาพบิล"** ห้ามใช้คำว่า "รูปบิล" เพราะ `getByLabel('รูปบิล')` ใน test จะชนกัน
  - description: "ถ่ายให้ครบทั้งใบ เรียงจากบนลงล่าง"
  - แสดงรูปย่อแบบ grid มีป้าย "ภาพ N" และปุ่มลบ `aria-label="ลบภาพ N"` ขนาด 48px
  - ภาพที่มี `error`: ขอบสีแดงตาม class `attention` เดิม แสดงข้อความ error และปุ่ม "ถ่ายใหม่" `aria-label="ถ่ายภาพ N ใหม่"`
  - ปุ่ม **"+ ถ่ายต่อ"** ซ่อนเมื่อมีครบ `MAX_PHOTOS` ภาพ
  - dialog มี `<input type=file accept="image/*" capture="environment" hidden>` ของตัวเอง `aria-label="เพิ่มภาพบิล"` (input นอก dialog ถูก Radix ทำ inert) ใช้ input นี้ทั้งตอนเพิ่มและตอนถ่ายใหม่ โดยจำ key ของภาพที่จะแทนไว้ใน ref
  - footer มีปุ่ม "ยกเลิก" และ **"อ่านบิล (N ภาพ)"** ระหว่าง `reading` ปุ่มเป็น spinner "กำลังอ่าน…" และปิดทุกปุ่ม

- [ ] **Step 2: ต่อ state ใน `ScanBill`**
  - `photos: BillPhoto[]` แทน `preview`
  - ภาพแรกจากปุ่ม "สแกนบิล" เช็ค type/size/shrink แบบเดิม
    - ถ้าล้ม ให้ `setError` ใต้ปุ่มและไม่เปิด dialog (TC-045 ส่วนรูปเสียยังผ่าน)
    - ถ้าผ่าน ให้เปิด dialog "ภาพบิล"
  - ภาพที่เพิ่มหรือถ่ายใหม่ใน dialog แล้ว shrink ล้ม ให้ใส่ error ที่ภาพนั้น
  - `onRead`:
    - ส่ง `api.scanBill` แบบขนาน **เฉพาะภาพที่ยังไม่มี `bill`** ด้วย `Promise.allSettled` แล้วเก็บ `bill` หรือ `error` ลงภาพนั้น ข้อความ error ใช้ `ApiError.message` หรือข้อความเดิม 'อ่านบิลไม่สำเร็จ ลองถ่ายใหม่ หรือกรอกเอง'
    - ทุกภาพมี `bill` แล้ว ให้ `mergeScannedBills` สร้าง draft แล้วปิด dialog ภาพบิล
  - ถ่ายใหม่ ให้ล้างทั้ง `bill` และ `error` ของภาพนั้น
  - revoke URL ของ preview เมื่อภาพถูกลบหรือ dialog ปิด
  - ลบ dialog "อ่านบิล" เดิมออก

- [ ] **Step 3: แก้ TC-044/045 ให้เข้ากับ flow ใหม่** ใน `tests/app-test-kit/F-003-stock.spec.ts`
  - หลัง `setInputFiles(BILL)` ทุกครั้งที่คาดว่าจะไปถึงการอ่าน ให้เพิ่ม `await page.getByRole('dialog', { name: 'ภาพบิล' }).getByRole('button', { name: /^อ่านบิล/ }).click();`
  - TC-045 กรณี 503: เปลี่ยนเป็น `expect(page.getByRole('dialog', { name: 'ภาพบิล' })).toContainText('ยังไม่ได้ตั้งค่า IAPP_API_KEY')` แล้วกด "ยกเลิก" ก่อนขั้นถัดไป ลบ assertion `dialog toHaveCount(0)` บรรทัดนั้นออก
  - กรณีรูปเสีย (บรรทัด 138) ยังไม่เปิด dialog เหมือนเดิม

- [ ] **Step 4: รัน** `npm run test:e2e -- tests/app-test-kit/F-003-stock.spec.ts -g "TC-044|TC-045"` → PASS

- [ ] **Step 5: Commit** — `feat(stock): pick several bill photos before reading`

---

### Task 4: หน้าตรวจแบ่งกลุ่มตามภาพ และหลักฐานภาพรวม

**Files:**
- Modify: `src/app/pages/stock/ScanBill.tsx` (ส่วน `Line`, `Draft`, การสร้าง draft, รายการ, `confirm`)

**Interfaces:**
- Consumes: `MergedBill` (Task 1), `stitchImages` (Task 2), `BillPhoto` (Task 3)
- Produces: `Line.photo: number | null` (`null` = เพิ่มเอง), `Draft.photos: { file: File; preview: string }[]` แทน `file`, `Draft.evidenceFile?: File`

- [ ] **Step 1: ทำ draft จาก `MergedBill`**
  - แต่ละ `Line` ได้ `photo` จาก `MergedLine.photo` ส่วน `addLine` ใส่ `photo: null`
  - ค่าเริ่มต้นของ `discountFor` ยังใช้ "สินค้าก่อนหน้า" ข้ามภาพได้ ตามโค้ดเดิม

- [ ] **Step 2: render หัวกลุ่ม** เฉพาะเมื่อ `draft.photos.length > 1`
  - ใส่หัวกลุ่มทุกครั้งที่ `photo` เปลี่ยนจากบรรทัดก่อน: `<li role="presentation">` มีรูปย่อ (กดแล้วสลับแสดงรูปเต็มของภาพนั้น) และข้อความ `ภาพ {n} · {count} รายการ`
  - ถ้าเป็นกลุ่ม `photo === null` ใช้ข้อความ `เพิ่มเอง`
  - เลขรายการ `i + 1` นับต่อกันทั้งบิลเหมือนเดิม
  - ถ้ามีภาพเดียว ใช้กล่อง "ดูรูปบิล" แบบเดิม
  - ตัวเลือกใน "หักจากรายการ": ถ้าหลายภาพใช้ `ภาพ ${x.photo + 1} · ${j + 1}. ${label}` (บรรทัดที่เพิ่มเองไม่มีคำนำหน้า) ถ้าภาพเดียวใช้รูปแบบเดิม `${j + 1}. ${label}`

- [ ] **Step 3: แก้ `confirm`**
  - ไฟล์หลักฐาน: ถ้ามีภาพเดียวใช้ `photos[0].file` ถ้าหลายภาพใช้ `draft.evidenceFile ?? await stitchImages(files)`
  - เก็บไฟล์ที่ต่อแล้วลง `draft.evidenceFile` ก่อนอัปโหลด เพื่อให้กดยืนยันซ้ำแล้วได้ hash เดิม (Review Focus 4)
  - error ของ `stitchImages` ให้ขึ้นใน `ErrorText` ของหน้าตรวจ

- [ ] **Step 4: รัน** `npx tsc --noEmit -p .` และ `npm test` → ผ่าน และ `npm run test:e2e -- tests/app-test-kit/F-003-stock.spec.ts -g "TC-044|TC-045"` → PASS เพราะบิลภาพเดียวต้องไม่เปลี่ยน

- [ ] **Step 5: Commit** — `feat(stock): group scanned lines by photo and stitch multi-photo evidence`

---

### Task 5: E2E หลายภาพ (TC-052, TC-053) และลงทะเบียน tf-kit

**Files:**
- Modify: `tests/app-test-kit/F-003-stock.spec.ts`
- Modify: `.tf-kit/data.json` (เพิ่ม TC-050..053 ใน `testCases` รูปแบบเดียวกับ TC-049: `featureId: "F-009"`, `journeyId` เป็น `"J-012"` สำหรับ logic และ `"J-011"` สำหรับ browser)

**Interfaces:**
- Consumes: UI จาก Task 3–4 ได้แก่ dialog `ภาพบิล`, label `เพิ่มภาพบิล`, ปุ่ม `อ่านบิล`, `ลบภาพ N`, `ถ่ายภาพ N ใหม่` และข้อความหัวกลุ่ม `ภาพ N · K รายการ`

ตอน mock `/api/bill-scan` ให้แยกภาพด้วยชื่อไฟล์ใน body (`r.request().postDataBuffer()!.toString('latin1').includes('top.png')`) ส่งไฟล์ด้วย `{ name: 'top.png' | 'bottom.png', mimeType: 'image/png', buffer: fs.readFileSync(BILL) }` ไฟล์นี้เล็ก `shrinkImage` จึงไม่เปลี่ยนชื่อ

- [ ] **Step 1: เขียน `TC-052 | สแกนบิลสองภาพ: รายการแบ่งตามภาพ ลบรายการซ้ำ ส่วนลดข้ามภาพ แล้วบันทึกเป็นบิลเดียว`**
  - mock top: `{ vendorName: 'ร้านเส้นตัวอย่าง', receiptNo: '0002', total: 137, lines: [n1 ×2 = 90, n2 = 47] }` (total = ผลรวม หมายถึงไม่มียอดพิมพ์)
  - mock bottom: `{ vendorName: '', receiptNo: '', total: 107, lines: [n2 = 47 (ซ้ำรอยต่อ), ส่วนลด -30] }` ผลรวมของภาพนี้คือ 17 ≠ 107 หมายถึงมียอดพิมพ์
  - เปิดด้วย `top.png` แล้วใช้ `เพิ่มภาพบิล` เพิ่ม `bottom.png` ตามด้วย 2 ไฟล์ชั่วคราว ให้ครบ 4 ภาพ
  - assert ปุ่ม `ถ่ายต่อ` `toHaveCount(0)` แล้วลบภาพ 4 และภาพ 3 ออก
  - กด `อ่านบิล (2 ภาพ)`
  - assert ใน dialog ตรวจ: มีข้อความ `ภาพ 1 · 2 รายการ` และ `ภาพ 2 · 2 รายการ`, ยอดบิล `107`, ตัวเลือกที่ถูกเลือกของ `หักจากรายการ` match `/^ภาพ 2 · 3\./`
  - กด `ลบรายการ 2` (n2 ในภาพ 1 ซึ่งซ้ำกับภาพ 2) แล้ว assert `107.00 บาท` และไม่มีข้อความ "ไม่ตรงกับยอดบิล" ส่วนลดยังชี้ n2 ของภาพ 2 อยู่
  - เลือกร้าน ยืนยัน แล้ว assert ว่ามีแถว "เปิดบิล" เพิ่มขึ้น 2 แถว (90.00 และ 17.00)
  - ใช้ `page.waitForRequest('**/api/evidence')` เช็คว่า `postDataJSON()` มี `type === 'image/jpeg'` และ `name === 'bill-2-photos.jpg'`
  - ใส่ `evidence(...)` ตอนเห็นสองกลุ่ม และหลังบันทึก

- [ ] **Step 2: เขียน `TC-053 | ภาพหนึ่งอ่านไม่ผ่าน: เห็นข้อความที่ภาพนั้น อ่านใหม่เฉพาะภาพที่ล้ม`**
  - นับจำนวน call แยกตามชื่อไฟล์ ให้ `bottom` ตอบ 503 ครั้งแรก แล้ว 200 ครั้งถัดไป
  - กดอ่าน แล้ว assert dialog `ภาพบิล` ยังเปิดอยู่ มีข้อความ error และมีปุ่ม `ถ่ายภาพ 2 ใหม่`
  - กด `อ่านบิล` อีกครั้ง แล้ว assert `calls.top === 1`, `calls.bottom === 2` และ dialog ตรวจเปิดพร้อมสองกลุ่ม

- [ ] **Step 3: รัน** `npm run test:e2e -- tests/app-test-kit/F-003-stock.spec.ts -g "TC-04[45]|TC-05[23]"` → PASS ทั้ง 4 test แล้วรัน `npm test` → PASS

- [ ] **Step 4: เพิ่ม TC-050..053 ลง `.tf-kit/data.json`** เขียนชื่อให้ตรงกับชื่อ test ใน spec ไฟล์ (`file` ชี้ไฟล์ test จริง)
  - type: TC-050 = edge, TC-051 = edge, TC-052 = happy, TC-053 = network
  - หลังแก้ เช็คว่าไฟล์ยัง parse ได้ด้วย `node -e "JSON.parse(require('fs').readFileSync('.tf-kit/data.json','utf8'))"`

- [ ] **Step 5: Commit** — `test(atk): multi-photo bill scan TC-050..053 (F-009)`

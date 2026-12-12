# สแกนบิลด้วย OCR จริง (iApp) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the mock reader behind the "สแกนบิล" button in the "บันทึกของซื้อ" step with iApp Receipt OCR, reached through an authenticated `/api/bill-scan` endpoint, while the offline demo keeps a mock.

**Architecture:** OCR becomes a server port (`ReceiptReader`) beside `storage`/`auth` in `Deps`. Supabase/Vercel deps plug in an iApp adapter when `IAPP_API_KEY` is set, and the in-browser demo backend plugs in a mock. The new route checks shop membership, calls the reader and returns a `ScannedBill`, the shape the existing review dialog already consumes. The client shrinks the photo before sending, because Vercel caps request bodies at 4.5 MB. The original photo is still stored as evidence. The review dialog gains discount-line handling and a duplicate-bill guard.

**Tech Stack:** TypeScript, React 19, Vite dev API plugin, Vercel functions (Web `Request → Response`), zod, Vitest (tf logic + `tests/api` harness), Playwright (app-test-kit).

**Spec:** None. The user skipped the design discussion. The calls below stand in for one, and the reviewer should check them first.

### Design calls (mine, not the user's)
1. **Endpoint `POST /api/bill-scan`.** It lives in `src/server/app.ts` and takes multipart fields `shopId` and `file`. Any active shop member may call it; staff buy too. Each call costs 1 iApp credit per page.
2. **`ReceiptReader` port.** `Deps.receipts` is optional. Without a reader the route returns 503 `not_configured`, so production can't burn credits by accident.
3. **Line amount = `itemNetAmount`.** Fall back to `itemTotalCost`. Bill total = `grandTotal ?? totalCostAfterDiscount ?? totalCost ?? Σlines`. The review dialog already warns when lines ≠ total, which catches OCR misreads like the 326.03 vs 277 case.
4. **Negative lines are discounts.** A purchase amount must be ≥ 0 (`D.savePurchase`). Each negative line is therefore folded into one positive line the user chooses. The default target is the nearest positive line above it. No automatic proportional split, since that would be a guess.
5. **Shrink before OCR.** Long edge at most 2000 px, JPEG quality 0.85. iApp recommends ≥ 1600 px, and the limit keeps the body under the Vercel cap. Evidence upload is unchanged: the original file, ≤ 5 MB, goes straight to Storage.
6. **Out of scope for v1:** remembering printed-name → product mappings, PDF and HEIC bills, OCR on money requests (ขอจ่าย), and rate limiting. `/dev/ocr` and `api/ocr-receipt.ts` stay as a dev-only probe.

## Global Constraints

- `IAPP_API_KEY` is server-only. Never prefix it with `VITE_`, never send it to the browser, never log it.
- iApp endpoint: `POST https://api.iapp.co.th/ocr/v3/receipt/file`, header `apikey: <key>`, multipart `file`, `return_ocr=false`.
- Live response shape: `{ docs: [{ processed, confidence, raw, process_ms }], docs_count, process_ms }`. Parse it with the existing `normalizeReceiptDocs` in `src/domain/receipt-ocr.ts`.
- Bytes sent to OCR: at most `4_000_000` (`BILL_SCAN_MAX_BYTES`). Types: `image/jpeg`, `image/png`, `image/webp`. The original photo keeps the existing 5 MB limit (`ScanBill.MAX_BYTES`).
- `api/bill-scan.ts` exports `maxDuration = 30`. The iApp adapter's timeout is 25 000 ms, which sits under it. iApp takes about 8–10 s per bill.
- All user-facing copy is Thai, in the tone of the existing `ScanBill.tsx`.
- tf-kit: the logic tests in `tests/tf/logic` and `npx vitest run -c vitest.tf.config.ts` must pass. Record a verify run with `node .claude/tf-kit/scripts/record-results.mjs --kind verify` before finishing.

## Review Focus

1. **Same bill saved twice** (same photo, scanned again in the same round). Expect "บิลนี้บันทึกในรอบนี้ไปแล้ว" and nothing saved. Test in Task 6 (TC-019, second upload).
2. **Photo the browser can't decode or shrink** (for example HEIC picked from the gallery). Expect a Thai error, the reading dialog closes, no crash. Test in Task 6 (TC-020, a `.jpg` file of garbage bytes, larger than 1.5 MB, so the shrink path runs).
3. **iApp slow or timing out.** Expect a 504 to map to "อ่านบิลนานเกินไป ลองใหม่" with no partial draft. Test in Task 3 (adapter timeout) and Task 2 (route maps the error).
4. **OCR reads zero lines** (blurry photo). Expect the review to open with an empty list and "เพิ่มรายการเอง" usable. Test in Task 6 (browser).
5. **Staff role scanning.** Expect 200, not 403. An outsider gets 403. Test in Task 2.

---

### Task 1: Domain — OCR result → `ScannedBill`

**Files:**
- Modify: `src/domain/receipt-ocr.ts` (append), `src/domain/index.ts` (export)
- Test: `tests/tf/logic/receipt-ocr.test.ts` (append a `describe`)

**Interfaces:**
- Produces (moved from `src/app/pages/stock/billReader.ts` into domain; `billReader.ts` re-exports them):
  - `interface ScannedLine { name: string; qty: number; amount: number }`. `amount` is baht and may be negative for a discount line.
  - `interface ScannedBill { vendorName: string; receiptNo: string; total: number; lines: ScannedLine[] }`
  - `receiptToScannedBill(docs: ReceiptOcr[]): ScannedBill`

- [ ] **Step 1: Write failing tests** in `describe('receiptToScannedBill')`, using the existing `LIVE` fixture:
  - `receiptToScannedBill(normalizeReceiptDocs(LIVE))` gives `{ vendorName: 'บริษัท มากโระ กรุ๊ป จำกัด (มหาชน)', receiptNo: 'RCKSG001261210170', total: 326.03 }` and 5 lines. The last line is `{ name: 'ส่วนลด Flavor Kick Salmon Vol.2', qty: 6, amount: -30 }`.
  - With `grandTotal: null`, the total is `277` (afterDiscount). With every total null, the total is the sum of the lines.
  - Two docs (pages): the lines are concatenated in page order, and vendor and receiptNo come from the first page that has them.
  - An item with `qty: null` gives `qty: 1`. An item with `net` and `total` both null is dropped. A null `issuerName` gives `vendorName: ''`.
- [ ] **Step 2:** Run `npx vitest run -c vitest.tf.config.ts receipt-ocr`. Expect FAIL (not exported).
- [ ] **Step 3:** Implement `receiptToScannedBill` in `receipt-ocr.ts` per Design call 3. Round amounts to 2 decimals.
- [ ] **Step 4:** Run the same command. Expect PASS.
- [ ] **Step 5:** Commit: `feat(ocr): map receipt OCR result to ScannedBill`.

### Task 2: Server — `ReceiptReader` port and `POST /api/bill-scan`

**Files:**
- Modify: `src/server/ports.ts`, `src/server/app.ts` (route plus the header doc list), `src/server/http.ts` (add `OcrError`)
- Create: `api/bill-scan.ts`
- Modify: `tests/api/harness.ts` (pass the optional `receipts` into deps), `tests/api/api.test.ts`

**Interfaces:**
- Consumes: `ScannedBill`, `receiptToScannedBill`, `ReceiptOcr` (Task 1).
- Produces:
  - `ports.ts`: `interface ReceiptReader { read(file: { bytes: Uint8Array; name: string; type: string }, ctx: { productNames: string[] }): Promise<ReceiptOcr[]> }`, and `Deps.receipts?: ReceiptReader`.
  - `http.ts`: `class OcrError extends Error { constructor(readonly status: number, readonly code: string | null, message: string) }`.
  - `app.ts`: `BILL_SCAN_MAX_BYTES = 4_000_000` (exported).
  - Route `POST /api/bill-scan` returns `200 { bill: ScannedBill; pages: number }`. Errors use the usual `{ error, message }` body.
  - `api/bill-scan.ts`: `export { handle as POST } from '../src/server/vercel.js'; export const maxDuration = 30;`
  - `harness(kind, opts?: { receipts?: ReceiptReader })`.

- [ ] **Step 1: Write failing API tests** in a new `describe('bill-scan')` for both backends. Use a fake reader that returns `normalizeReceiptDocs(LIVE)` and records the calls; import `LIVE` from a small shared fixture file `tests/fixtures/receipt-live.ts` that Task 1's test also imports.
  - The owner posts multipart `shopId` plus a PNG file. Expect 200, `body.bill.lines.length === 5`, `body.pages === 1`. The reader got the PNG bytes, and `ctx.productNames` holds the shop's active product names.
  - Staff token: 200. Outsider: 403. No token: 401.
  - `type text/plain`: 400. A body over `BILL_SCAN_MAX_BYTES`: 413 `too_large`.
  - Harness without `receipts`: 503 with `error === 'not_configured'`.
  - Reader throws `new OcrError(504, 'PROCESSING_TIMEOUT', 'x')`: response 504 with message `'อ่านบิลนานเกินไป ลองใหม่'`. Reader throws `OcrError(402, null, ..)`: 502 `ocr_failed` with the message from `ocrErrorText(402)`.
  - Reader returns `[]`: 422 `'อ่านบิลไม่ออก ลองถ่ายใหม่ให้เห็นทั้งใบ'`.
- [ ] **Step 2:** Run `npx vitest run tests/api`. Expect the new tests to FAIL with 404.
- [ ] **Step 3:** Implement the port, `OcrError` and the route.
  - Read the body with `req.formData()`, then call `user()` and `member()`.
  - Use `load(shopId)` for active product names.
  - Error mapping: 503 and 504 pass through (504 with the message above). Every other `OcrError` → 502 `ocr_failed` with `ocrErrorText(status, code)`.
  - Log through `deps.log` as `bill-scan shop=<id> bytes=<n> pages=<n> ms=<n>`.
- [ ] **Step 4:** Run `npx vitest run tests/api`. Expect PASS, with existing tests still passing.
- [ ] **Step 5:** Commit: `feat(api): authenticated /api/bill-scan with ReceiptReader port`.

### Task 3: iApp adapter and production wiring

**Files:**
- Create: `src/server/iapp.ts`
- Modify: `src/server/supabase.ts` (`SupabaseEnv.iappApiKey?: string`; set `receipts` when present), `src/server/vercel.ts` (pass `process.env.IAPP_API_KEY`), `.env.example` (move `IAPP_API_KEY` under the server-only block; the comment says it is used by สแกนบิล)
- Test: `tests/tf/logic/iapp-reader.test.ts`

**Interfaces:**
- Consumes: `ReceiptReader`, `OcrError` (Task 2), `normalizeReceiptDocs` (existing).
- Produces: `iappReceiptReader(apiKey: string, opts?: { fetch?: typeof fetch; timeoutMs?: number; log?: (m: string) => void }): ReceiptReader`. The defaults are global `fetch` and 25 000 ms.

- [ ] **Step 1: Write failing tests** with a fake `fetch`:
  - The request goes to the iApp URL with header `apikey: 'k'`. The form has a `file` Blob of the given bytes and `return_ocr === 'false'`.
  - A 200 with the `LIVE` body returns one `ReceiptOcr` whose `number` is `'RCKSG001261210170'`.
  - A 503 with body `{ code: 'PROCESSING_BUSY' }` rejects with `OcrError` `{ status: 503, code: 'PROCESSING_BUSY' }`.
  - A 200 with a non-JSON body rejects with `OcrError` 502.
  - A fake fetch that never resolves, with `timeoutMs: 10`, rejects with `OcrError` 504.
  - The text passed to `log` never contains the key `'k-secret'`.
- [ ] **Step 2:** Run `npx vitest run -c vitest.tf.config.ts iapp-reader`. Expect FAIL.
- [ ] **Step 3:** Implement the adapter. It uses `AbortSignal.timeout`. A `normalizeReceiptDocs` throw becomes `OcrError(502, 'bad_response', ...)`. Wire it into `supabaseDeps` and `vercel.ts`.
- [ ] **Step 4:** Run `npx vitest run -c vitest.tf.config.ts` and `npx tsc -b`. Expect PASS, and no new type errors outside the 3 known errors in `tests/app-test-kit`.
- [ ] **Step 5:** Commit: `feat(ocr): iApp receipt reader adapter wired for Supabase/Vercel`.

### Task 4: Demo backend mock reader

**Files:**
- Modify: `src/server/memory.ts` (`deps.receipts = demoReceiptReader`)
- Modify: `src/app/pages/stock/billReader.ts`: delete `mockReadBill` and `BillReader`; keep `matchByName`; re-export `ScannedBill`/`ScannedLine` from `@/domain`.
- Modify: `tests/app/billReader.test.ts` (move the mock test to the new reader)

**Interfaces:**
- Produces: `demoReceiptReader: ReceiptReader` in `src/server/memory.ts`. It ignores the bytes and waits 1200 ms. It returns one `ReceiptOcr` built from the first 4 `ctx.productNames`, with qty 10/6/12/4 and 45 baht each, the second name upper-cased. It adds lines `Downy.` (1, 49) and `ถุงพลาสติก` (1, 2), plus a discount line `ส่วนลดโปรโมชัน` (1, −20). Issuer is `'Big C'`; the receipt number is random with 9 digits. This is the old mock plus one discount line, so the demo shows the new handling.

- [ ] **Step 1:** Update `tests/app/billReader.test.ts`. `receiptToScannedBill(await demoReceiptReader.read(..., { productNames }))` has 7 lines, 4 of them matched by `matchByName`, and exactly one negative line.
- [ ] **Step 2:** Run `npx vitest run tests/app/billReader.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement it and remove the mock from `billReader.ts`.
- [ ] **Step 4:** Run `npx vitest run tests/app tests/api`. Expect PASS. The memory-backend `bill-scan` tests in Task 2 still override `receipts`.
- [ ] **Step 5:** Commit: `refactor(stock): demo bill reader moves behind the ReceiptReader port`.

### Task 5: Client — call the endpoint, shrink, discount lines, duplicate guard

**Files:**
- Modify: `src/app/lib/api.ts`. `call()` sends a `FormData` body without a content-type header. Add `scanBill`.
- Create: `src/app/lib/shrinkImage.ts`
- Modify: `src/app/pages/stock/billReader.ts` (add `foldDiscounts`), `src/app/pages/stock/ScanBill.tsx`
- Test: `tests/tf/logic/bill-scan.test.ts` (for `foldDiscounts`)

**Interfaces:**
- Consumes: `ScannedBill` (Task 1), route (Task 2), `matchByName`.
- Produces:
  - `api.scanBill(shopId: string, file: Blob, name: string): Promise<{ bill: ScannedBill; pages: number }>`
  - `shrinkImage(file: File, maxEdge = 2000, quality = 0.85): Promise<File>`. It returns the file untouched when the long edge ≤ `maxEdge` and size ≤ 1.5 MB. Otherwise it returns a JPEG, using `createImageBitmap` and a canvas. If decoding fails, it rejects with `Error('อ่านรูปนี้ไม่ได้ ลองถ่ายใหม่เป็น JPG')`.
  - `foldDiscounts(lines: { key: string; amount: number; discountFor: string | null }[]): { ok: true; amounts: Record<string, number> } | { ok: false; error: string }`. `amounts` covers the non-negative lines only.

- [ ] **Step 1: Write failing tests for `foldDiscounts`:**
  - Lines `[a:90, b:47, d:-30→b]` give `{ a: 90, b: 17 }`.
  - Two discounts on the same target are both subtracted.
  - A discount with `discountFor: null` gives the error `'เลือกว่าส่วนลดหักจากรายการไหน'`.
  - A target that goes below 0 gives `'ส่วนลดมากกว่ายอดของ “<target key>”'`. The dialog swaps in the product name.
  - Amounts are rounded to 2 decimals (0.1 + 0.2 style).
- [ ] **Step 2:** Run `npx vitest run -c vitest.tf.config.ts bill-scan`. Expect FAIL.
- [ ] **Step 3: Implement `foldDiscounts`, `shrinkImage`, `api.scanBill`.** Run the Step 2 command; expect PASS.
- [ ] **Step 4: Change `ScanBill.tsx`:**
  - `onPhoto`: run `shrinkImage(f)`, then `api.scanBill(shopId, small, f.name)`. Keep `f` (the original) as `draft.file` for evidence. On `ApiError`, show `e.message`; it is already Thai from the server.
  - `Line` gains `discountFor: string | null`. When a scanned line has `amount < 0`, set `discountFor` to the key of the nearest earlier line with amount ≥ 0 (else `null`). The UI drops the product select for that line. It shows "ส่วนลด" with a native select labeled `หักจากรายการ` listing the positive lines by number and printed name, and the amount field shows the negative value.
  - `confirm`:
    - Validate only the non-discount lines with the existing rules, then run `foldDiscounts`. Save only the positive lines, with the folded amounts.
    - After `uploadEvidence`, if `round.purchases.some(p => p.evidenceId === evidenceId)`, set the error `'บิลนี้บันทึกในรอบนี้ไปแล้ว'` and return before saving.
  - The footer `sum` includes discount lines, so it matches the bill total.
  - Remove "(ตัวอ่านบิลตอนนี้เป็นตัวจำลอง)" from the dialog description.
- [ ] **Step 5:** Run `npx tsc -b` and `npx vitest run`. Expect PASS, with only the 3 known app-test-kit type errors.
- [ ] **Step 6:** Commit: `feat(stock): สแกนบิล uses real OCR via /api/bill-scan, folds discount lines, blocks duplicate bills`.

### Task 6: Browser journey test and verify

**Files:**
- Modify: `tests/app-test-kit/F-003-stock.spec.ts` (new tests in the J-004 describe)

- [ ] **Step 1: Add TC-019 | สแกนบิลแล้วส่วนลดถูกหักจากรายการที่เลือก แล้วบันทึกได้.** Start from `freshShop('demo')` and a round in the purchases step, following the steps TC-014 uses. `page.route('**/api/bill-scan', …)` fulfills with `{ bill, pages: 1 }`:
  - The bill has two lines whose printed names equal two demo product names, at 90 and 47 baht, plus a line `ส่วนลด X` at −30. The total is 107.
  - Upload `e2e/fixtures/bill.png` through the hidden input labeled `รูปบิล`.
  - Expect the review dialog `ตรวจข้อมูลที่อ่านจากบิล`. The discount line's `หักจากรายการ` defaults to line 2, and the footer reads `107.00 บาท`.
  - Choose the vendor and confirm. The purchases list shows 2 new rows, 90 and 17.
  - Upload the same `bill.png` again and confirm. Expect `บิลนี้บันทึกในรอบนี้ไปแล้ว`, and the purchase count is unchanged.
- [ ] **Step 2: Add TC-020 | อ่านบิลไม่ได้ต้องเห็นข้อความและเพิ่มรายการเองได้.**
  - The route returns 503 `{ error: 'not_configured', message: 'ยังไม่ได้ตั้งค่า IAPP_API_KEY' }`. Expect that message and no dialog left open.
  - Upload a 2 MB file named `broken.jpg` of random bytes, built in the test with `Buffer.alloc`. Expect `อ่านรูปนี้ไม่ได้ ลองถ่ายใหม่เป็น JPG`, and that the route was not called.
  - Then the route returns a bill with `lines: []`. Expect the review open with `ยังไม่มีรายการ`, and `เพิ่มรายการเอง` adds a line.
- [ ] **Step 3:** Run `npx playwright test -c playwright.app-test-kit.config.ts F-003`. Expect all to PASS.
- [ ] **Step 4: Manual check with the real key** (owner runs `npm run dev`):
  - Scan one real bill.
  - In the terminal, confirm a `bill-scan ... pages=1` log line with no key in it.
  - Confirm the review lines match the paper bill.
- [ ] **Step 5:** Run `npx vitest run -c vitest.tf.config.ts`, then `node .claude/tf-kit/scripts/record-results.mjs --kind verify --vitest .tf-kit/report-vitest.json --note "bill-scan OCR"`.
- [ ] **Step 6:** Commit: `test(stock): bill scan journey with discount fold and failure paths`.

### Before shipping to Vercel (not a code task)
- Set `IAPP_API_KEY` in the Vercel project env (Production and Preview).
- Watch credit use in the iApp dashboard for the first week. Every scan, including retries, is 1 credit per page; 502, 503 and 504 are free.

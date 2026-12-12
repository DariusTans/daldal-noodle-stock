# Daldal v2 — สร้างใหม่ตามต้นแบบ Journey Prototype

## Context
ลูกค้าไม่ชอบ v1 (รอบนับ → เสนอซื้อ → ใบจัดซื้อ → ตรวจรับ → บิลค่าใช้จ่าย, 13 หน้า)
ต้นแบบใหม่ `docs/Daldal_Journey_Prototype (Final).html` + คู่มือ `docs/Daldal_User_Manual_TH.md` เปลี่ยนทั้ง flow และหน้าตา:
4 เมนู (ภาพรวม / เติมสต็อก / เงินร้าน / ตั้งค่า), รอบเติมสต็อกรายวันที่ผูกกับ LOY POS, คำขอจ่าย + กองเงิน
เป้าหมาย: **ระบบจริงใช้ในร้าน** (Supabase, ล็อกอิน, ไฟล์ POS จริง, หลักฐานจริง) หน้าตาตามต้นแบบ (Tailwind v4 + shadcn/ui new-york-v4) โดยเก็บ v1 ไว้ใน branch

## การตัดสินใจที่ผู้ใช้เลือกแล้ว
- ขอบเขต: ระบบจริง (ไม่ใช่ demo-only)
- แนวทาง **ก.** ใช้โครง backend เดิม เขียน domain / actions / UI ใหม่
- ไฟล์ POS จริง: `docs/export_items.csv` (179 แถว, UTF-8 ไม่มี BOM) และ `docs/import_items_template.csv` — หัวคอลัมน์ 21 ช่องเหมือนกัน (แบบ Loyverse) ยอดอยู่ที่ `In stock [DALDAL.NOODLEHOUSE]`
- อ่านบิลอัตโนมัติ: ยังไม่ทำ — กรอกเอง + แนบรูป/PDF จริง
- สิทธิ์: ไม่แยกบทบาท ทุกสมาชิกทำได้ทุกอย่าง แต่บันทึกว่าใครทำ (audit + events)
- กองเงิน: ตอนบันทึกจ่ายเลือกกอง → หักยอดอัตโนมัติ + ลงประวัติ; ปรับยอดเองได้เหมือนเดิม
- Branch: commit โค้ดที่ค้างเข้า branch เก็บ v1, docs ไปอยู่กับ v2
- ไม่มีโค้ด .tsx ต้นแบบ → สร้างหน้าจอใหม่โดยเทียบกับต้นแบบที่เปิดในเบราว์เซอร์ + โค้ดที่ decode แล้ว

## ขั้น 0 — แยก branch (เสร็จแล้ว: legacy-v1 = 1889786, main = b1ed2b8)
1. `git checkout -b legacy-v1`
2. commit A (infra ที่ v2 ใช้ต่อ): `src/server/supabase.ts` (FK→401), `vite.config.ts` (dev /api plugin), `supabase/config.toml` (พอร์ต 553xx), `package.json` (`db:push --remote`), `.gitignore`
3. commit B (เฉพาะ v1): `README.md`, `tests/app-test-kit/`, `playwright.app-test-kit.config.ts`, `.app-test-kit/` (ตาม .gitignore), `health-check-report.md`, `health-check-findings.json`
4. `git checkout main` → `git cherry-pick <A>` แล้ว commit docs: ต้นแบบ, คู่มือ md/pdf, `export_items.csv`, `import_items_template.csv`
5. push `legacy-v1` เฉพาะเมื่อผู้ใช้สั่ง

## โมเดลข้อมูลใหม่ (`src/domain`, เก็บใน `shop_state.data`, schemaVersion ใหม่)
- **products**: `id, sku, handle, name, category, cost, tracked, posRow` (แถวดิบล่าสุดจาก POS ใช้ตอนส่งออก) + ค่าของ Daldal: `goal, posUnit, buyUnit, ratio, defaultVendorId, active`
- **vendors**: `id, name`
- **rounds** (key = วันที่เปิดร้าน): `posImport {fileName, importedAt, by, location, rows[{productId, left}]}`, `plan{productId: qty}`, `planSaved`, `checks{productId: bool}`, `purchases[{id, productId, vendorId, qty (หน่วยซื้อ), amount, evidenceId?, requestId?}]`, `overrides{productId: {qty, reason, by, at}}`, `opening {at, by, rows[{productId, qty}]} | null`, `exports[{at, by}]`
  - สถานะคำนวณตามตารางในคู่มือ: รอรับยอด POS → รอตรวจรายการซื้อ → รอบันทึกของซื้อ → รอตรวจยอดเปิดร้าน → พร้อมส่งออก → ส่งออกแล้ว
  - แก้บิล/ปรับยอดหลังบันทึกยอดเปิดร้าน → `opening` ถือว่าเก่า กลับไปสถานะรอตรวจยอดเปิดร้าน
  - สูตร: แนะนำ = max(0, goal − left); ยอดเปิดร้าน = left + Σ(qty × ratio) ของสินค้าเดียวกัน, override ทับได้พร้อมเหตุผล
- **requests**: `id, code (GT-###), title, payee, amount, due, status: review|due|paid|returned, purchaseRef?, returnReason?, paid?{date, fundId, evidenceId, by}, events[{at, by, action, note}]`
- **funds**: `working / capital / profit {name, use, balance}` + **fundHistory** `[{fundId, from, to, reason, by, at, requestId?}]`

## คำสั่ง (`src/server/actions.ts` แทนชุดเดิม, zod + ผ่าน `commit_shop_action` เดิม)
createRound, importPos(csvText, fileName), setPlanQty, savePlan, toggleCheck, savePurchase / deletePurchase, setOverride, saveOpening, recordExport, createRequest (ว่างหรือจาก purchase), updateRequest, submitRequest, approveRequest, returnRequest(reason), payRequest(date, fundId, evidenceId), adjustFund(balance, reason), saveProduct, addVendor
- ผู้ทำ = `display_name` จาก `shop_members` เหมือนเดิม; ไม่เช็คบทบาทในคำสั่งธุรกิจ
- ห้ามสร้างรอบวันที่ซ้ำ, ห้าม saveOpening ถ้าไม่มี purchase, payRequest ต้องมีหลักฐาน + วันที่ + เป็นสถานะ due, จ่ายเต็มจำนวนเท่านั้น

## ไฟล์ POS (`src/domain/pos.ts`, pure)
- **parse**: RFC-4180 CSV, ตรวจหัวคอลัมน์ตาม template, หาชื่อสาขาจาก `In stock [X]`, เอาเฉพาะ `Track stock = Y` (159 รายการ), SKU ใหม่เพิ่มเป็นสินค้า (goal 0, ratio 1, หน่วยว่าง) และอัปเดต name/category/cost/posRow ของเดิม; ยอดติดลบเก็บค่าจริงแต่ใช้ 0 ในการแนะนำ; error เป็นภาษาไทยบอกบรรทัด
- **ยอดปิดร้าน** = ไฟล์ export ของคืนก่อนวันเปิดร้าน (ตามต้นแบบ)
- **export**: หัวคอลัมน์ตรงกับ `import_items_template.csv` ทุกตัว, ทุกแถวมาจาก `posRow` เดิมแล้วแทนเฉพาะ `In stock [X]` ด้วยยอดเปิดร้าน (ทศนิยม 3 ตำแหน่ง แบบไฟล์ export), เฉพาะสินค้าในรอบ, UTF-8, CRLF, ชื่อไฟล์ `daldal-opening-stock-YYYY-MM-DD.csv`

## UI (`src/app`)
- ติดตั้ง Tailwind v4 (`@tailwindcss/vite`) + shadcn/ui new-york-v4 (button, card, table, tabs, dialog/sheet, badge, input, select, checkbox, progress, separator, chart/recharts) ใช้ font/โทนสีตามต้นแบบ (Sarabun/Noto Sans Thai)
- Routes: `/` ภาพรวม, `/stock`, `/stock/:date` (3 ขั้นเป็น tabs), `/money/requests`, `/money/requests/:id`, `/money/funds`, `/settings` (สินค้าและหน่วย, ร้านค้า, ผู้ใช้)
- ภาพรวม: 4 การ์ด (รอบวันนี้, คำขอรออนุมัติ, ถึงกำหนดจ่าย, กองเงิน) + 4 กราฟ (ยอดซื้อรายสัปดาห์ 4 สัปดาห์ตามร้าน/สินค้า, สินค้าหมดบ่อยตอนปิดร้าน top 5, แผนซื้อเทียบซื้อจริง, คำขอตามสถานะ)
- ใช้ต่อ: `state.tsx` (useShop / useAction / TanStack Query), `lib/api.ts`, `cloud-backend.ts`, `demo-backend.ts`, หน้า login / เลือกร้าน (ปรับหน้าตาใหม่), การอัปโหลดหลักฐาน (`/api/evidence`, sha-256, signed URL)
- โหมดทดลอง: seed จากข้อมูลตัวอย่างในต้นแบบ (สินค้าจาก `export_items.csv` จริง) + ปุ่ม "คืนค่าตัวอย่าง" เฉพาะโหมดนี้, ป้าย "ข้อมูลจำลอง"
- ลบ: หน้า v1 ทั้งหมดใน `src/app/pages`, `legacy-css`, domain v1, `legacy/` + parity/oracle tests, สคริปต์ `legacy:*`

## การตัดสินใจที่ผมเลือกเอง (แก้ได้)
- ข้อมูล v1 ใน `shop_state` ไม่ย้าย ร้านที่มีอยู่จะเริ่มด้วยเอกสาร v2 ว่าง (สมาชิก/ร้าน/หลักฐานคงอยู่)
- จัดการสมาชิก (เชิญ/พัก) ยังให้ owner ทำเท่านั้น เพื่อความปลอดภัย แม้งานธุรกิจไม่แยกสิทธิ์
- กองเงินติดลบได้ แต่แสดงคำเตือนก่อนยืนยันจ่าย
- `view.ts` เลิกกรองข้อมูลการเงินตามบทบาท (ทุกคนเห็นเท่ากัน)
- ไม่ต้องแก้ migration SQL ยกเว้นถ้า `commit_shop_action` เช็คบทบาทจนขวาง staff — ถ้าขวาง เพิ่ม migration ปลดเงื่อนไข

## ไฟล์หลักที่แตะ
`src/domain/*` (ใหม่ทั้งหมด), `src/server/actions.ts`, `src/server/view.ts`, `src/server/app.ts` (เล็กน้อย), `src/app/App.tsx`, `src/app/pages/*`, `src/app/ui/*`, `vite.config.ts` (tailwind plugin), `package.json`, `tests/domain/*`, `tests/api/*`, `e2e/*`, `docs/ARCHITECTURE.md`, `README.md`, spec `docs/superpowers/specs/2026-12-01-daldal-v2-design.md`

## Verification
- `npm test` — domain: สูตรแนะนำ/ยอดเปิดร้าน/สถานะรอบ/คำขอจ่าย/หักกองเงิน; POS parse ด้วย `docs/export_items.csv` จริง (159 tracked); export header == `import_items_template.csv` และ round-trip parse ได้; API ผ่าน PGlite harness (409, idempotency, evidence)
- `npm run typecheck`, `npm run check:api`
- `npm run test:e2e` — Playwright desktop + mobile เดิน journey ตามคู่มือทุกขั้น: สร้างรอบ → นำเข้า POS → แผน → ติ๊ก → บันทึกบิลแนบรูป → ยอดเปิดร้าน → ดาวน์โหลด CSV → คำขอจ่าย → อนุมัติ/ส่งกลับ → จ่ายจากกอง (ยอดกองลด)
- เปิด dev กับ Supabase local (`npm run db:start`, `npm run dev`) วางเทียบกับต้นแบบในเบราว์เซอร์ทีละหน้า
- เปิด CSV ที่ส่งออกให้ผู้ใช้ลอง import เข้า LOY POS จริงหนึ่งครั้งก่อนใช้งาน

# DALDAL v2 — เติมสต็อกและเงินร้าน

แอปสำหรับร้านเล็ก ใช้ 3 งานหลักต่อวัน: **รอบเติมสต็อก** (รับยอดจาก POS → วางแผนซื้อ → บันทึกของที่ซื้อ → ส่งยอดเปิดร้านกลับ POS), **คำขอจ่าย** (ส่งพิจารณา → อนุมัติ → บันทึกจ่าย) และ **กองเงิน** (เงินหมุนในร้าน เงินทุน กำไรสะสม) พร้อมหน้า **ภาพรวม** และ **ตั้งค่า**

สร้างด้วย Vite + React 19 + TypeScript + Supabase และ deploy บน Vercel วิธีใช้งานสำหรับผู้ใช้อยู่ที่ [`docs/Daldal_User_Manual_TH.md`](docs/Daldal_User_Manual_TH.md) ภาพรวมระบบ (แผนภาพ) อยู่ที่ [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)

## โครงสร้าง

```
src/domain/    กฎธุรกิจ TypeScript แบบ pure (รอบ, POS/CSV, คำขอจ่าย, กองเงิน, ภาพรวม) ใช้ทั้ง client และ server
src/server/    API framework-agnostic (router, actions + zod, ports สำหรับ Supabase / memory)
src/app/       React UI: pages/{overview,stock,money,settings}
api/           Vercel Functions บางๆ ที่เรียก src/server
supabase/      SQL migrations
tests/         Vitest (domain, db ใน PGlite, api)
e2e/           Playwright (desktop + mobile, โหมดทดลอง)
docs/          คู่มือผู้ใช้, สถาปัตยกรรม, ไฟล์ POS ตัวอย่าง
```

## คำสั่ง

```sh
npm install
npm run dev          # http://localhost:5173 (ไม่ตั้ง VITE_SUPABASE_* = โหมดทดลองในเบราว์เซอร์)
npm run typecheck
npm test             # Vitest: domain + db + api
npm run check:api    # คอมไพล์ api/ แบบ Node ESM (เหมือน Vercel) แล้วเรียก handler จริง
npm run test:e2e     # build แล้วรัน Playwright
npm run build
```

คัดลอก `.env.example` เป็น `.env.local` แล้วใส่ค่า Supabase เมื่อต้องการใช้โหมด cloud

## โหมดทดลองและโหมด cloud

- **โหมดทดลอง**: ไม่มี Supabase หรือกดทดลอง API ตัวเดียวกับ server (`createApp`) รันในแท็บ เก็บข้อมูลใน localStorage ของเบราว์เซอร์ มีป้าย **ข้อมูลจำลอง** และปุ่ม **คืนค่าตัวอย่าง** ในตั้งค่า เปิดหลายแท็บแล้วแก้ซ้อนกันจะได้ 409 เหมือนของจริง
- **โหมด cloud**: login ด้วย Supabase (รหัสผ่าน หรือ magic link) แล้วเรียก `/api` บน Vercel

## ไฟล์ POS (LOY POS)

- **ส่งออก (ยอดเปิดร้าน → POS)**: ไฟล์ CSV หัวคอลัมน์ 21 ช่องตามแม่แบบ [`docs/import_items_template.csv`](docs/import_items_template.csv) ไม่มี BOM, ขึ้นบรรทัดด้วย CRLF, ชื่อไฟล์ `daldal-opening-stock-YYYY-MM-DD.csv` (วันที่เปิดร้านของรอบ)
- **นำเข้า (ยอดหลังปิดร้านจาก POS)**: ไฟล์ export ของ POS เช่น [`docs/export_items.csv`](docs/export_items.csv) ต้องมีคอลัมน์ `In stock [สาขา]` หนึ่งคอลัมน์ ชื่อสาขาในวงเล็บคือ **location** ของร้าน (เช่น `DALDAL.NOODLEHOUSE`) ถ้าร้านมี location แล้วและไฟล์เป็นของสาขาอื่น ระบบจะปฏิเสธ ค่าติดลบนับเป็น 0
- ตัวเลขในไฟล์ส่งออกใช้หน่วย POS ส่วนจำนวนซื้อจริงในรอบเก็บเป็นหน่วยซื้อ แล้วแปลงด้วยอัตราแปลงของสินค้า

## Database และ deploy

```sh
npm run test:db    # migrations + RLS ใน PGlite (ไม่ต้องใช้ Docker)
npm run db:start   # Supabase local (ต้องเปิด Docker Desktop)
npm run db:reset   # ล้างและรัน migrations ใหม่
npm run db:types   # gen types → src/db/database.generated.ts
npm run db:push    # ส่ง migrations ขึ้นโปรเจกต์ที่ link แล้ว
```

**ก่อน deploy v2 ต้องรัน `npm run db:push`** เพื่อใช้ migration `20261201000100_schema_v7.sql` (ให้ `shop_state` รับเอกสาร schemaVersion 7) ถ้าไม่รัน การสร้างร้านและทุกการบันทึกบน cloud จะล้มเหลว เอกสารร้านรุ่น v1 (schemaVersion 6) จะถูกแทนที่ด้วยเอกสาร v7 ว่างในการเขียนครั้งแรก

**สำรองข้อมูลก่อน deploy v2** เพราะเอกสารรุ่น v1 จะถูกโหลดเป็น v7 ว่าง ให้ dump ตาราง `shop_state` เก็บไว้ก่อน เช่น `pg_dump --data-only --table=public.shop_state "$DATABASE_URL" > shop_state-backup.sql` (ใช้ connection string ของโปรเจกต์ Supabase)

### ข้อจำกัดที่รู้แล้ว

- ระบบโหลดเอกสารของร้านทั้งก้อนทุกครั้งที่เปิดหรือบันทึก เมื่อใช้งานประมาณ 1 รอบต่อวัน เอกสารจะโตจนใกล้ขีดจำกัดขนาด response ของ Vercel (ราว 4.5 MB) ในเวลาประมาณ 9 เดือน ต้องตัดข้อมูลเก่าหรือแยกเอกสารก่อนถึงตอนนั้น

ตาราง: `shops`, `shop_members` (owner/manager/staff + `display_name`), `shop_state` (เอกสารร้าน jsonb + `revision`), `audit_log` (append-only), `idempotency_keys`, `evidence` + bucket `evidence` (private) การเขียนทุกอย่างผ่าน `/api` ด้วย service role: `commit_shop_action()` ตรวจสมาชิก → compare-and-swap ด้วย `revision` → audit → idempotency ใน transaction เดียว

## API (`api/` → `src/server`)

ทุก request ส่ง `Authorization: Bearer <Supabase access token>` ผลลัพธ์เป็น JSON

| Endpoint | ใช้ทำอะไร |
|---|---|
| `GET /api/me` | ร้านที่ผู้ใช้เป็นสมาชิก |
| `POST /api/shops` | สร้างร้าน (ผู้สร้างเป็น owner) |
| `GET /api/state?shop=` | state + revision |
| `POST /api/action` | `{ shopId, type, payload, baseRevision, idempotencyKey }` รายการ type ดู `src/server/actions.ts` |
| `POST /api/evidence` → PUT ไฟล์ด้วย signed upload | อัปโหลดบิล/หลักฐาน (≤ 5 MB) แล้วส่ง `evidenceId` ใน action |
| `GET /api/evidence?shop=&id=` | ลิงก์ดาวน์โหลดอายุ 60 วินาที |
| `GET/POST/PATCH /api/members` | ดู / เชิญ / เปลี่ยนบทบาทหรือพักสมาชิก (เฉพาะ owner แก้ได้) |
| `GET /api/health` | ตรวจสถานะ |

สิทธิ์: งานธุรกิจไม่แยกบทบาท สมาชิกที่ active ทำได้ทุกอย่างและระบบบันทึกชื่อผู้ทำจาก `shop_members` เสมอ มีเพียงการจัดการสมาชิกที่ทำได้เฉพาะ owner สถานะ: `400` ข้อมูลผิดรูป · `401` ยังไม่ login · `403` ไม่ใช่สมาชิก · `409` revision ชน (โหลดใหม่แล้วทำซ้ำ) · `422` ผิดกฎธุรกิจ (ข้อความไทยจาก domain)

# DALDAL v2 — ภาพรวมระบบ

แผนภาพทั้งหมดเขียนด้วย Mermaid (GitHub แสดงเป็นภาพให้อัตโนมัติ) แก้ไขตามโค้ดได้ในไฟล์นี้

1. [ภาพรวมการ deploy](#1-ภาพรวมการ-deploy)
2. [ชั้นของโค้ด](#2-ชั้นของโค้ด)
3. [ลำดับการทำรายการ (action)](#3-ลำดับการทำรายการ-action)
4. [อัปโหลดไฟล์บิล](#4-อัปโหลดไฟล์บิล)
5. [flow ธุรกิจของร้าน](#5-flow-ธุรกิจของร้าน)
6. [สถานะเอกสาร](#6-สถานะเอกสาร)
7. [ฐานข้อมูล](#7-ฐานข้อมูล)
8. [สิทธิ์](#8-สิทธิ์)
9. [การทดสอบ](#9-การทดสอบ)

---

## 1. ภาพรวมการ deploy

```mermaid
flowchart TB
  subgraph Browser["เบราว์เซอร์ (มือถือ / คอม)"]
    direction LR
    SPA["React SPA<br/>src/app"]
    Demo["โหมดทดลอง<br/>API ตัวเดียวกันรันในแท็บ + localStorage"]
    SPA -. "ไม่มี Supabase / กดทดลอง" .-> Demo
  end

  CDN["Vercel · Static CDN<br/>dist/ (Vite build)"]
  API["Vercel · Functions<br/>api/*.ts → src/server"]
  classDef vercel fill:#f5f5f4,stroke:#44403c
  class CDN,API vercel

  subgraph Supabase
    direction LR
    Auth["Auth<br/>อีเมล + รหัสผ่าน / magic link"]
    DB[("Postgres<br/>RLS + RPC")]
    Store[("Storage<br/>bucket evidence (private)")]
  end

  SPA -- "1 โหลดหน้าเว็บ" --> CDN
  SPA -- "2 login → access token" --> Auth
  SPA == "3 fetch /api/* + Bearer token" ==> API
  SPA -. "4 PUT ไฟล์บิลด้วย signed URL" .-> Store

  API -- "ตรวจ token" --> Auth
  API == "service role: อ่าน state · commit_shop_action()" ==> DB
  API -- "ออก signed URL · ตรวจไฟล์" --> Store
```

- client **ไม่เขียนฐานข้อมูลตรง** การเปลี่ยนข้อมูลทุกอย่างผ่าน `/api` ซึ่งใช้ service role
- client อ่านได้ตรงเฉพาะร้านของตัวเอง, รายชื่อสมาชิก และ audit กับไฟล์หลักฐาน (สมาชิกที่ active) ผ่าน RLS
- โหมดทดลองไม่ต่ออินเทอร์เน็ต ใช้ `createApp` ตัวเดียวกับ server ต่อกับ store ในหน่วยความจำ

## 2. ชั้นของโค้ด

```mermaid
flowchart TB
  subgraph UI["src/app — React"]
    Pages["pages/*<br/>overview · stock · money · settings<br/>+ Layout · Entry (login / เลือกร้าน)"]
    State["state.tsx<br/>useShop · useAction · TanStack Query"]
    Client["lib/api.ts<br/>ApiClient (สัญญา /api)"]
    Pages --> State --> Client
  end

  Client -- "Transport" --> Cloud["lib/cloud-backend.ts<br/>fetch + Supabase Auth"]
  Client -- "Transport" --> DemoB["lib/demo-backend.ts<br/>createApp ในแท็บ + localStorage"]

  subgraph Server["src/server — framework-agnostic (Request → Response)"]
    App["app.ts<br/>router · auth · 409 · idempotency"]
    Actions["actions.ts<br/>คำสั่ง + zod<br/>ชื่อผู้ทำมาจาก shop_members"]
    View["view.ts<br/>state + revision ที่ส่งให้ client"]
    Ports["ports.ts<br/>Repo · Storage · Auth · Directory"]
    App --> Actions
    App --> View
    App --> Ports
  end

  Cloud -- "HTTPS" --> Vercel["api/*.ts → vercel.ts"] --> App
  DemoB --> App

  Ports --> SupaImpl["supabase.ts<br/>(production)"]
  Ports --> MemImpl["memory.ts<br/>(โหมดทดลอง)"]
  Ports --> PgImpl["tests/api/harness.ts<br/>(PGlite ในเทสต์)"]

  subgraph Domain["src/domain — กฎธุรกิจ (pure TypeScript)"]
    Rounds["rounds · pos · csv<br/>รอบเติมสต็อก · นำเข้า/ส่งออก POS"]
    Money["requests · funds<br/>คำขอจ่าย · กองเงิน"]
    Misc["catalog · dashboard · validate · demo"]
  end

  Actions --> Rounds
  Actions --> Money
  Actions --> Misc
  Pages -- "แสดงผล / คำนวณ" --> Domain
```

- `src/domain` ไม่รู้จัก React, HTTP หรือฐานข้อมูล ใช้ได้ทั้งในเบราว์เซอร์และบน server
- server เป็นผู้ตัดสินกฎจริง ส่วน client ใช้ domain เพื่อแสดงผล (สถานะรอบ, ยอดเปิดร้านที่คำนวณ, ข้อมูลกราฟ)
- state ของร้านเป็นเอกสาร JSON schemaVersion 7 หนึ่งก้อน (ตัวเลขเงินเก็บเป็นสตางค์)
- `ports.ts` ทำให้ใช้โค้ด API ชุดเดียวกันได้สามที่: Supabase จริง, โหมดทดลอง และเทสต์

## 3. ลำดับการทำรายการ (action)

ตัวอย่าง: สมาชิกบันทึกจ่ายคำขอ

```mermaid
sequenceDiagram
  autonumber
  actor M as สมาชิก
  participant UI as React (useAction)
  participant API as /api/action
  participant D as src/domain
  participant DB as Postgres

  M->>UI: กด "ยืนยันบันทึกจ่าย"
  UI->>API: POST {shopId, type: payRequest, payload,<br/>baseRevision: 41, idempotencyKey: uuid}
  API->>API: ตรวจ token → userId
  API->>DB: shop_members (display_name)
  API->>DB: idempotency_keys มี key นี้แล้ว?
  alt เคยทำแล้ว (retry)
    API-->>UI: 200 {replayed: true, state}
  else รายการใหม่
    API->>DB: shop_state (revision, data)
    alt revision ไม่ตรง 41
      API-->>UI: 409 conflict
      UI->>UI: toast "ข้อมูลเปลี่ยนจากผู้ใช้อื่นแล้ว" + โหลดข้อมูลล่าสุด
    else revision ตรง
      API->>D: payRequest(state, payload, display_name)
      alt ผิดกฎ (เช่นคำขอจ่ายแล้ว)
        D-->>API: DomainError (ข้อความไทย)
        API-->>UI: 422
      else ผ่านกฎ
        D-->>API: state ใหม่ (revision 42)
        API->>DB: commit_shop_action() — transaction เดียว
        Note over DB: ตรวจสมาชิก<br/>UPDATE … WHERE revision = 41<br/>INSERT audit_log<br/>INSERT idempotency_keys
        DB-->>API: committed / conflict
        API-->>UI: 200 state
      end
    end
  end
```

| สถานะ | ความหมาย | หน้าจอทำอะไร |
|---|---|---|
| 200 | สำเร็จ (หรือ `replayed` / `unchanged`) | อัปเดต cache แสดง toast |
| 400 | payload ผิดรูป | แสดงข้อความในฟอร์ม |
| 401 / 403 | ยังไม่ login / ไม่ใช่สมาชิก (หรือเชิญสมาชิกโดยไม่ใช่เจ้าของ) | ไปหน้า login / แจ้งเตือน |
| 409 | คนอื่นแก้ข้อมูลไปก่อน | โหลดใหม่ ให้ผู้ใช้กดอีกครั้ง |
| 422 | ผิดกฎธุรกิจ | แสดงข้อความไทยจาก domain |

## 4. อัปโหลดไฟล์บิล

```mermaid
sequenceDiagram
  autonumber
  actor M as สมาชิก
  participant UI as React
  participant API as /api
  participant S as Storage (evidence)
  participant DB as Postgres

  M->>UI: เลือกไฟล์ bill.png
  UI->>UI: คำนวณ sha-256 ในเบราว์เซอร์
  UI->>API: POST /api/evidence {name, type, size, sha256}
  API->>DB: มีไฟล์ hash นี้ที่ตรวจแล้ว?
  alt มีแล้ว
    API-->>UI: {evidenceId, upload: null}
  else ยังไม่มี
    API->>DB: INSERT evidence (path = shop_id/evidence_id)
    API->>S: createSignedUploadUrl
    API-->>UI: {evidenceId, upload: token}
    UI->>S: PUT ไฟล์ตรงไป Storage (ไม่ผ่าน Vercel)
  end
  UI->>API: POST /api/action savePurchase / payRequest {evidenceId, …}
  API->>S: อ่านไฟล์ที่อัปโหลด
  API->>API: ตรวจขนาด · sha-256 · magic bytes
  API->>DB: evidence.verified_at = now()
  API->>DB: commit (attachment = {evidenceId, path, hash, …})
  API-->>UI: 200
  Note over UI,S: ดูไฟล์: GET /api/evidence → signed URL อายุ 60 วินาที
```

## 5. flow ธุรกิจของร้าน

```mermaid
flowchart TB
  subgraph Master["ตั้งค่า"]
    direction LR
    P["สินค้า<br/>เป้าหมายสต็อก · หน่วย POS/หน่วยซื้อ · อัตราแปลง"] --- V["ร้านค้า"]
  end

  subgraph Round["รอบเติมสต็อก (1 รอบ = 1 วันเปิดร้าน)"]
    direction LR
    A["รับยอดหลังปิดร้านจาก POS<br/>(นำเข้า CSV)"]
    B["แผนซื้อ = เป้าหมาย − เหลือ<br/>ปรับจำนวน · ติ๊กซื้อแล้ว"]
    C["บันทึกของที่ซื้อจริง<br/>+บิล/หลักฐาน"]
    D["ยอดเปิดร้าน<br/>= เหลือ + ซื้อจริง × อัตราแปลง<br/>(ปรับยอดพร้อมเหตุผลได้)"]
    E["ส่งออก CSV<br/>กลับเข้า POS"]
    A --> B --> C --> D --> E
  end

  subgraph Money["เงินร้าน"]
    direction LR
    R["คำขอจ่าย<br/>ส่งพิจารณา → อนุมัติ → บันทึกจ่าย"]
    F["กองเงิน<br/>เงินหมุน · เงินทุน · กำไรสะสม"]
    R -- "จ่ายจากกองที่เลือก" --> F
  end

  O["ภาพรวม<br/>การ์ดสรุป + กราฟ 4 ชุด"]

  V --> A
  P --> B
  C -- "สร้างคำขอจ่ายจากบิล" --> R
  Round --> O
  Money --> O
```

## 6. สถานะเอกสาร

สถานะรอบคำนวณจากข้อมูลในรอบ (ไม่ได้เก็บเป็นฟิลด์) ตาม `roundStatus()`

```mermaid
stateDiagram-v2
  direction LR
  state "รอบเติมสต็อก" as Round {
    awaitingPos: รอรับยอดจาก POS
    reviewPlan: รอตรวจรายการซื้อ
    recordPurchases: รอบันทึกของซื้อ
    reviewOpening: รอตรวจยอดเปิดร้าน
    readyToExport: พร้อมส่งออก
    exported: ส่งออกแล้ว
    [*] --> awaitingPos: สร้างรอบ
    awaitingPos --> reviewPlan: นำเข้า POS
    reviewPlan --> recordPurchases: บันทึกแผน
    recordPurchases --> reviewOpening: มีบิลซื้ออย่างน้อย 1
    reviewOpening --> readyToExport: บันทึกยอดเปิดร้าน
    readyToExport --> exported: ดาวน์โหลด CSV
    exported --> reviewOpening: แก้ยอดหรือบิลหลังบันทึก
    readyToExport --> reviewOpening: แก้ยอดหรือบิลหลังบันทึก
  }
```

```mermaid
stateDiagram-v2
  direction LR
  state "คำขอจ่าย" as Request {
    review: รออนุมัติ (review)
    due: รอจ่าย (due)
    paid: จ่ายแล้ว (paid)
    returned: ส่งกลับแก้ไข (returned)
    [*] --> review: สร้าง / ส่งพิจารณา
    review --> due: อนุมัติ
    review --> returned: ส่งกลับ + เหตุผล
    returned --> review: แก้ไขแล้วส่งใหม่
    due --> paid: บันทึกจ่าย + หลักฐาน (หักกองเงิน)
  }
```

## 7. ฐานข้อมูล

```mermaid
erDiagram
  AUTH_USERS ||--o{ SHOP_MEMBERS : "เป็นสมาชิก"
  SHOPS ||--o{ SHOP_MEMBERS : "มี"
  SHOPS ||--|| SHOP_STATE : "เอกสารร้าน"
  SHOPS ||--o{ AUDIT_LOG : "ประวัติ"
  SHOPS ||--o{ IDEMPOTENCY_KEYS : "กันทำซ้ำ"
  SHOPS ||--o{ EVIDENCE : "ไฟล์หลักฐาน"
  EVIDENCE ||--|| STORAGE_OBJECT : "shop_id/evidence_id"

  SHOPS {
    uuid id PK
    text name
  }
  SHOP_MEMBERS {
    uuid shop_id PK
    uuid user_id PK
    member_role role "owner | manager | staff (ใช้แค่แยกเจ้าของ)"
    text display_name "ไม่ซ้ำในร้าน"
    bool active
  }
  SHOP_STATE {
    uuid shop_id PK
    bigint revision "ตรงกับ data.revision"
    jsonb data "domain schemaVersion 7 (รับ 6 ได้จนกว่า server แทนที่)"
  }
  AUDIT_LOG {
    bigint id PK
    uuid actor_id
    text action
    jsonb payload
    bigint revision_before
    bigint revision_after
  }
  IDEMPOTENCY_KEYS {
    uuid shop_id PK
    text key PK
    bigint revision_after
  }
  EVIDENCE {
    uuid id PK
    text object_path "unique"
    text sha256 "unique ต่อร้าน"
    text mime
    int size_bytes "≤ 5 MB"
    timestamptz verified_at
  }
```

เอกสาร `shop_state.data` (schemaVersion 7) ประกอบด้วย `location` (สาขา POS), `products`, `vendors`, `rounds` (คีย์ = วันที่เปิดร้าน), `requests` + `nextRequestNo`, `funds` + `fundHistory`, `demo`

| ตาราง | client อ่าน | client เขียน |
|---|---|---|
| `shops`, `shop_members` | ร้านของตัวเอง | ไม่ได้ |
| `shop_state` | **ไม่ได้** (อ่านผ่าน `/api/state`) | ไม่ได้ |
| `audit_log` | สมาชิกร้าน | ไม่ได้ (append-only) |
| `evidence`, bucket `evidence` | สมาชิกร้าน | ไม่ได้ (signed upload ผ่าน `/api`) |
| `idempotency_keys` | ไม่ได้ | ไม่ได้ |

migration `20261201000100_schema_v7.sql` ปรับ constraint ให้ `shop_state` รับ schemaVersion 6 และ 7 ต้อง `npm run db:push` ก่อน deploy v2

## 8. สิทธิ์

- **งานธุรกิจไม่แยกบทบาท**: สมาชิกที่ active ทุกคนทำได้ทุกอย่าง (สร้างรอบ นำเข้า/ส่งออก อนุมัติ จ่าย ปรับกองเงิน แก้ตั้งค่า) แต่ทุกรายการบันทึกชื่อผู้ทำจาก `shop_members.display_name` (ใส่ `person` ใน payload เองไม่ได้) พร้อม audit log และประวัติในคำขอ
- **จัดการสมาชิกเฉพาะ owner**: เชิญ / เปลี่ยนบทบาท / พักสมาชิก (`/api/members`) ผู้สร้างร้านเป็น owner
- ผู้ที่ไม่ใช่สมาชิก (หรือถูกพัก) ได้ 403 ทุก endpoint ของร้านนั้น
- ความปลอดภัยของข้อมูลอยู่ที่ RLS + service role: client เขียนฐานข้อมูลตรงไม่ได้

## 9. การทดสอบ

```mermaid
flowchart LR
  DT["tests/domain<br/>catalog · csv · pos · rounds · requests · dashboard · empty"] --> D["src/domain"]
  DB["migrations จริงใน PGlite<br/>(tests/db/schema.test.ts)"] --> SQL["RLS · RPC · append-only"]
  API["API integration<br/>(tests/api/api.test.ts)"] --> S["src/server"]
  API -. "รันกับ" .-> P["PGlite repo"]
  API -. "รันกับ" .-> M["memory repo"]
  E2E["Playwright<br/>desktop + mobile"] --> UI["build จริง · โหมดทดลอง"]
  CA["check:api"] --> V["api/ แบบ Node ESM<br/>(เหมือน Vercel)"]
```

| คำสั่ง | ตรวจอะไร |
|---|---|
| `npm test` | domain, ฐานข้อมูล, API (Vitest) |
| `npm run typecheck` | `tsc -b` |
| `npm run check:api` | คอมไพล์และเรียก `api/` แบบที่ Vercel รัน |
| `npm run test:e2e` | build แล้วรัน Playwright (desktop และ mobile) |

| spec (`e2e/`) | ครอบคลุม |
|---|---|
| `smoke` | login โหมดทดลอง · เมนู 4 รายการ · ไม่ล้นจอ |
| `stock` | รอบเติมสต็อก: สร้าง → POS → แผน → ซื้อ → ยอดเปิดร้าน → ส่งออก CSV |
| `money` | คำขอจ่าย: ส่งกลับ → แก้ → อนุมัติ → จ่าย · เตือนกองเงินติดลบ |
| `overview-settings` | การ์ดและกราฟภาพรวม · แก้เป้าหมาย/ร้านค้า · คืนค่าตัวอย่าง |
| `journey` | เส้นทางตามคู่มือหัวข้อ 1–4 ในเดโมเดียว + สองแท็บจ่ายคำขอเดียวกัน (409) |

# Planned Vendor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let each round's plan say which vendor each product is meant to be bought from, fall back to the last bill's vendor and then the regular vendor, and use that for the plan table, the route sheet and the purchase form.

**Architecture:** Optional `Round.planVendor` map on the existing v7 document (no version bump), a `setPlanVendor` mutation + action that takes many products (ready for the later "move to vendor" bulk UI), and one resolver `plannedVendor()` in `rounds.ts` that every consumer (`roundStops`, `StepPlan`, `StepPurchases`) calls.

**Tech Stack:** TypeScript, React 19, zod 4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-planned-vendor-design.md`

## Global Constraints

- `schemaVersion` stays `7`; `Round.planVendor` is optional; a round without it behaves as `{}`.
- Resolution order: **แผนรอบนี้ → บิลล่าสุด → ร้านประจำ → ยังไม่ระบุร้าน** (`source`: `'plan' | 'bill' | 'default'`, none = `null`).
- "บิลล่าสุด" = the product's purchase in the round with the latest date (same date → latest `at`), current round included.
- Planning a vendor never changes `Product.defaultVendorId`; the purchase form only pre-selects it.
- No role gate on `setPlanVendor` (same as `setPlanQty`).
- UI copy (exact): select label `ร้านที่ตั้งใจไปซื้อ`; first option `อัตโนมัติ — <ร้าน> (<บิลล่าสุด|ประจำ>)` or `อัตโนมัติ — ยังไม่ระบุ`; table column `ร้าน`; tags `แผนรอบนี้` / `บิลล่าสุด` / `ประจำ` / `ยังไม่ระบุ`; empty vendor cell `—`. Touch targets `h-12`, inputs `text-base` in the dialog.
- Tests: Vitest unit + api only. No e2e.

## Review Focus

1. **Planned vendor that no longer exists / product no longer in the POS import** — `validate` must reject dangling ids, so `setPlanVendor` fails cleanly instead of corrupting the doc (Task 1 test).
2. **Old rounds without `planVendor`** — loading, validating and `roundStops` work (Task 1 test).
3. **Product bought in two rounds at different vendors, and twice on the same day** — the latest wins by date, then `at` (Task 1 test).
4. **Clearing a plan vendor (`null`)** — removes the key so the auto fallback shows again, not a stored `null` (Task 1 test).
5. **Empty `productIds` or a smuggled `by` key** — zod rejects (`min(1)`, strict object) → 400 (Task 2 test).

---

### Task 1: Domain — planVendor, setPlanVendor, plannedVendor, roundStops

**Files:**
- Modify: `src/domain/types.ts` (`Round.planVendor?: Record<string, string>`)
- Modify: `src/domain/rounds.ts`, `src/domain/validate.ts`, `src/domain/route.ts`, `src/domain/index.ts`
- Test: `tests/domain/rounds.test.ts`, `tests/domain/route.test.ts`

**Interfaces:**
- Produces:
  - `setPlanVendor(s, { date: string; productIds: string[]; vendorId: string | null }, actor)` — sets `planVendor[pid] = vendorId` for each, or deletes the keys when `null`. Fails: unknown round (existing `getRound`), unknown product `'ไม่พบสินค้า'`, unknown vendor `'ไม่พบผู้ขาย'`, empty list `'ไม่ได้เลือกสินค้า'`.
  - `type VendorSource = 'plan' | 'bill' | 'default'`
  - `plannedVendor(s: ShopState, round: Round, productId: string): { vendorId: string; source: VendorSource } | null`
  - `roundStops` groups by `plannedVendor(...)?.vendorId` (signature unchanged).

- [ ] **Step 1: Write failing tests** in `tests/domain/rounds.test.ts` (`describe('planned vendor')`), state with vendors `v1`,`v2`,`v3`, product `A` (`defaultVendorId: 'v3'`), `B` (no default), rounds `2026-12-01` and `2026-12-05`:
  - `plannedVendor falls back plan → bill → default → null`: no purchases → `{ vendorId: 'v3', source: 'default' }` for A, `null` for B; purchase of A at `v2` in `2026-12-01` → `{ 'v2', 'bill' }`; `setPlanVendor(..., { productIds: ['A'], vendorId: 'v1' })` on `2026-12-05` → `{ 'v1', 'plan' }`.
  - `last bill = latest round date, then latest at`: A bought at `v1` in `2026-12-05` and `v2` in `2026-12-01` → `v1`; two purchases same round `at` `…T09` (`v1`) and `…T10` (`v2`) → `v2`.
  - `setPlanVendor sets many and clears with null`: set `['A','B']` → both `'v1'`; then `vendorId: null` for `['A']` → `'A' in planVendor === false`, B still `'v1'`.
  - `setPlanVendor rejects bad input`: unknown vendor throws `'ไม่พบผู้ขาย'`; unknown product throws `'ไม่พบสินค้า'`; `productIds: []` throws.
  - `round without planVendor validates and resolves`: delete `planVendor` from a round → `validate` ok, `plannedVendor` uses bill/default.
  - `validate rejects dangling planVendor`: `planVendor: { A: 'zz' }` throws; `{ ZZ: 'v1' }` throws.
  - in `tests/domain/route.test.ts`: `roundStops uses the planned vendor`: product with default `v2` planned to `v1` lands in the `v1` group; product with no default but a past purchase lands in that purchase's vendor group.
- [ ] **Step 2: Run** `npx vitest run tests/domain` — Expected: FAIL (`setPlanVendor`/`plannedVendor` not exported).
- [ ] **Step 3: Implement.** `createRound` initialises `planVendor: {}`. Read `r.planVendor ?? {}` everywhere. In `validate`, check each `planVendor` key is a product and value a vendor (`'แผนร้านรอบ <date> อ้างสินค้าหรือร้านที่ไม่มี'`). `roundStops` replaces `p.defaultVendorId` with `plannedVendor(s, round, p.id)?.vendorId`. Export the new names and `VendorSource` from `index.ts`.
- [ ] **Step 4: Run** `npx vitest run tests/domain && npx tsc -b` — Expected: PASS; tsc shows only the 3 pre-existing `tests/app-test-kit` errors.
- [ ] **Step 5: Commit** `git add src/domain tests/domain && git commit -m "feat(domain): planned vendor per round"`

---

### Task 2: Action setPlanVendor

**Files:**
- Modify: `src/server/actions.ts` (next to `setPlanQty`, ≈ line 75)
- Test: `tests/api/api.test.ts`

**Interfaces:**
- Consumes: `D.setPlanVendor` (Task 1)
- Produces: action `setPlanVendor { date, productIds: string[] (1..500), vendorId: string | null }`

- [ ] **Step 1: Write failing test** `it('plans a vendor per product via actions')` inside the existing `describe`, after the full-journey test (round `DATE` has a POS import there): add vendor → `setPlanVendor { date: DATE, productIds: [first two imported productIds], vendorId }` → 200 and `state.rounds[DATE].planVendor` has both; `vendorId: null` for one → key gone; `productIds: []` → 400; extra key `by` → 400; unknown vendor id → 400 (DomainError).
- [ ] **Step 2: Run** `npx vitest run tests/api` — Expected: FAIL (unknown action → 400 where 200 expected).
- [ ] **Step 3: Implement** `setPlanVendor: def(obj({ date, productIds: z.array(id).min(1).max(500), vendorId: id.nullable() }), …)`.
- [ ] **Step 4: Run** `npx vitest run tests/api && npx tsc -b` — Expected: PASS; tsc as above.
- [ ] **Step 5: Commit** `git add src/server/actions.ts tests/api/api.test.ts && git commit -m "feat(api): setPlanVendor"`

---

### Task 3: Plan table column, plan dialog vendor select, purchase form default

**Files:**
- Modify: `src/app/pages/stock/StepPlan.tsx` (table ≈ lines 128–178, dialog ≈ lines 211–224, `savePlanQty` ≈ line 83)
- Modify: `src/app/pages/stock/StepPurchases.tsx` (lines 53 and 211)

**Interfaces:**
- Consumes: `plannedVendor`, `VendorSource` (Task 1); action `setPlanVendor` (Task 2); `NativeSelect` from `./common`.

- [ ] **Step 1: Implement** per spec mockup:
  - Table: new column `ร้าน` after `แผนซื้อ`. Cell = vendor name + tag below: `source === 'plan'` → bold name, tag `แผนรอบนี้` (`bg-primary-tint border-primary-border`); `'bill'`/`'default'` → muted name, tag `บิลล่าสุด`/`ประจำ`; `null` → `—` + tag `ยังไม่ระบุ`. Raise table `min-w` so it scrolls instead of squeezing.
  - Dialog: under quantity, `Label` `ร้านที่ตั้งใจไปซื้อ` + `NativeSelect` (`h-12 text-base`), value `''` = auto. First option text from the resolver **ignoring the plan** (bill → default): `อัตโนมัติ — <name> (บิลล่าสุด|ประจำ)` or `อัตโนมัติ — ยังไม่ระบุ`; then every vendor. Initial value = `round.planVendor?.[id] ?? ''`. "ใช้แผนนี้": `setPlanQty`; if the select changed, `setPlanVendor { date, productIds: [id], vendorId: value || null }`; close only if both succeed.
  - Expose the "ignoring the plan" fallback from Task 1 by calling `plannedVendor(s, { ...round, planVendor: {} }, id)` — no new domain API.
  - `StepPurchases`: both prefill sites use `plannedVendor(state, round, p.id)?.vendorId` before the existing fallbacks.
- [ ] **Step 2: Run** `npx tsc -b && npx vitest run` — Expected: PASS; tsc as above.
- [ ] **Step 3: Commit** `git add src/app/pages/stock && git commit -m "feat(stock): plan vendor in plan table and dialog"`

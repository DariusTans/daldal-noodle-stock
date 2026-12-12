# Shopping Route Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store lat/lng for our shop and every vendor (set by Nominatim search, map pin, GPS or pasted link) and show each round's shopping trip as an ordered route on a Leaflet map with a Google Maps hand-off.

**Architecture:** Optional `geo` fields on the existing v7 `shop_state` document (no version bump), three catalog mutations + actions, a pure route module (haversine, nearest-neighbour + 2-opt), pure parsing/URL helpers, a throttled Nominatim client, and two Leaflet-backed React components (`GeoPicker`, `RouteSheet`) wired into Settings and the plan step.

**Tech Stack:** TypeScript, React 19, zod 4, Vitest 5, Tailwind v4/shadcn, Leaflet 1.9.4 (`leaflet` + `@types/leaflet`), OpenStreetMap tiles, Nominatim.

**Spec:** `docs/superpowers/specs/2026-12-07-shopping-route-design.md`

## Global Constraints

- Leaflet **1.9.4** from npm `leaflet`; no Leaflet 2.x, no react-leaflet.
- Tiles `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, `maxZoom: 19`, attribution `&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>` always shown.
- Markers are `L.divIcon` (CSS + number), never Leaflet's default PNG icon.
- `schemaVersion` stays `7`; new fields are optional; a document without them must load (`home: null`, vendor without `geo` = no coordinates).
- Coordinates rounded to 6 decimals; lat ∈ [-90, 90], lng ∈ [-180, 180], finite.
- Nominatim: search only on button/Enter, at most 1 request per second, same query not re-sent (in-memory cache), `countrycodes=th`, `accept-language=th`, show "ข้อมูลค้นหา © OpenStreetMap".
- Vendors without coordinates never block purchases, requests or any existing flow.
- All UI copy Thai; touch targets ≥ 48px (`h-12`) and inputs `text-base` in new mobile screens.
- Tests: Vitest unit + api only. No e2e (owner tests by hand).
- Distances are labelled "ระยะเส้นตรง โดยประมาณ".

## Review Focus

1. **GPS on a phone over plain http (LAN IP)** — `navigator.geolocation` is unavailable on insecure origins; the button must explain "ใช้ตำแหน่งได้เฉพาะเมื่อเปิดผ่าน https" instead of failing silently (Task 7, `geoErrorMessage` test).
2. **Nominatim returns nothing, errors, or 429** — show "ไม่พบ ลองชื่ออื่น หรือลากหมุดเอง" / "ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง"; never throw into React (Task 6 tests).
3. **Round where no stop has coordinates, or our shop has none** — route sheet still lists every vendor and its items, map shows what it can, no crash (Task 4 `roundStops` + Task 3 `planRoute` 0-stop tests).
4. **More stops than Google Maps accepts** — `googleDirectionsUrl` caps waypoints at 9 and reports the overflow so the UI can warn (Task 5 test).
5. **Pasted coordinates in the wrong order or out of range** (`100.56, 13.81`) — reject with a message, do not save a point in the sea (Task 5 test).

---

### Task 1: Geo fields and catalog mutations (domain)

**Files:**
- Modify: `src/domain/types.ts` (add `Geo`, `Vendor.geo?`, `ShopState.home`)
- Modify: `src/domain/empty.ts` (`home: null` in `emptyShop()`; `migrate` keeps stored `home` if valid object else `null`)
- Modify: `src/domain/validate.ts` (check `home` and every `vendor.geo`)
- Modify: `src/domain/catalog.ts`, `src/domain/index.ts`
- Test: `tests/domain/catalog.test.ts`, `tests/domain/empty.test.ts`

**Interfaces:**
- Produces:
  - `interface Geo { lat: number; lng: number }`
  - `Vendor { id; name; geo?: Geo | null }`, `ShopState.home: Geo | null`
  - `isGeo(x: unknown): x is Geo` and `roundGeo(g: Geo): Geo` in new `src/domain/geo.ts`
  - `addVendor(s, { name: string; geo?: Geo | null }, actor)`
  - `updateVendor(s, { id: string; name: string; geo: Geo | null }, actor)`
  - `setHome(s, { geo: Geo | null }, actor)`

- [ ] **Step 1: Write failing tests** in `tests/domain/catalog.test.ts`:
  - `addVendor stores rounded geo`: `addVendor(base(), { name: 'B', geo: { lat: 13.81234567, lng: 100.5612345 } }, 'u').vendors.at(-1)!.geo` equals `{ lat: 13.812346, lng: 100.561235 }`.
  - `updateVendor renames, sets and clears geo`: rename `v1` → `'V2'` with geo then with `geo: null` → `geo` is `null`; unknown id throws `'ไม่พบผู้ขาย'`; renaming to another vendor's name (case-insensitive) throws; empty name throws.
  - `rejects out-of-range geo`: `{ lat: 100.5, lng: 13.8 }` throws for `addVendor`, `updateVendor`, `setHome`; `NaN` throws.
  - `setHome sets and clears`: `setHome(base(), { geo: { lat: 13.8, lng: 100.5 } }, 'u').home` equals that; `{ geo: null }` → `null`.
  - in `tests/domain/empty.test.ts`: `migrate({ ...emptyShop(), home: undefined })` (v7 doc without `home`) → `home === null`; `emptyShop().home === null`.

- [ ] **Step 2: Run** `npx vitest run tests/domain/catalog.test.ts tests/domain/empty.test.ts` — Expected: FAIL (`updateVendor`/`setHome` not exported, `home` undefined).

- [ ] **Step 3: Implement.** `src/domain/geo.ts`: `isGeo` (finite numbers in range), `roundGeo` (6 dp). In `catalog.ts`: a shared `checkGeo(g)` that `fail('พิกัดไม่ถูกต้อง')` when not `isGeo`; reuse existing duplicate-name rule for `updateVendor` (exclude self). `validate.ts`: `fail('พิกัดไม่ถูกต้อง')` for bad `home`/`vendor.geo` (null/undefined allowed). Export `updateVendor`, `setHome`, `isGeo`, `roundGeo`, type `Geo` from `index.ts`.

- [ ] **Step 4: Run** `npx vitest run tests/domain` — Expected: all PASS (existing tests unchanged).

- [ ] **Step 5: Commit** `git add src/domain tests/domain && git commit -m "feat(domain): shop and vendor coordinates"`

---

### Task 2: Actions for coordinates (server)

**Files:**
- Modify: `src/server/actions.ts` (≈ line 151)
- Test: `tests/api/api.test.ts`

**Interfaces:**
- Consumes: `D.addVendor`, `D.updateVendor`, `D.setHome` (Task 1)
- Produces: action types `addVendor { name, geo? }`, `updateVendor { id, name, geo }`, `setHome { geo }` (client `act.run` names)

- [ ] **Step 1: Write failing test** `it('vendor and shop coordinates via actions')` inside the existing `describe`: `addVendor { name: 'บิ๊กซี', geo: { lat: 13.8, lng: 100.56 } }` → 200 and stored geo; `updateVendor { id, name: 'บิ๊กซี ลาดพร้าว', geo: null }` → 200, `geo` null; `setHome { geo: { lat: 13.75, lng: 100.5 } }` → 200, `state.home` equals it; `setHome { geo: { lat: 91, lng: 0 } }` → 400; `updateVendor` with extra key `by` → 400.
- [ ] **Step 2: Run** `npx vitest run tests/api` — Expected: FAIL (unknown action).
- [ ] **Step 3: Implement** in `actions.ts`: `const geo = obj({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });` `addVendor: obj({ name: str(200), geo: geo.nullable().optional() })`, `updateVendor: obj({ id, name: str(200), geo: geo.nullable() })`, `setHome: obj({ geo: geo.nullable() })`. No role gate (same as `addVendor`).
- [ ] **Step 4: Run** `npx vitest run tests/api && npx tsc -b` — Expected: PASS; tsc shows only the 3 pre-existing `tests/app-test-kit` errors.
- [ ] **Step 5: Commit** `git commit -am "feat(api): updateVendor, setHome, addVendor geo"`

---

### Task 3: Route ordering (pure)

**Files:**
- Create: `src/domain/route.ts` (export from `index.ts`)
- Test: `tests/domain/route.test.ts`

**Interfaces:**
- Consumes: `Geo` (Task 1)
- Produces:
  - `haversineKm(a: Geo, b: Geo): number` (R = 6371)
  - `planRoute(start: Geo, stops: { id: string; geo: Geo }[], opts: { returnToStart: boolean }): { order: string[]; legsKm: number[]; totalKm: number }` — `legsKm[i]` is the leg arriving at `order[i]`; when `returnToStart`, one extra final leg back to start.

- [ ] **Step 1: Write failing tests:**
  - `haversineKm`: Bangkok `{13.7563,100.5018}` → Chiang Mai `{18.7883,98.9853}` ≈ 581.5 km (`toBeCloseTo(581.5, 0)` ±1); same point → 0.
  - `0 stops` → `{ order: [], legsKm: [], totalKm: 0 }`.
  - `1 stop, return` → `legsKm.length === 2`, `totalKm` = 2 × distance.
  - `collinear stops are visited in line`: start `{0,0}`, stops at lng 3, 1, 2 (lat 0) → order `['s1','s2','s3']` by lng, no return.
  - `2-opt removes a crossing`: square corners where nearest-neighbour yields a crossing (start `{0,0}`, stops A`{0,1}` B`{1,1.05}` C`{1,0}` D`{0.5, 2}`…) — assert `totalKm` ≤ total of every permutation (brute force in the test for ≤ 6 stops) + 1e-9.
  - `deterministic ties`: two stops at the same point `b` and `a` → `'a'` before `'b'`.
  - `brute-force optimal for random 6-stop sets` (seeded, 20 cases) with `returnToStart` true and false: `totalKm` ≤ brute force × 1.0001.
- [ ] **Step 2: Run** `npx vitest run tests/domain/route.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** Nearest-neighbour from `start` (tie → smaller id), then 2-opt over the stop sequence (open path when `!returnToStart`, closed back to start otherwise), repeat until no improvement or 50 passes; if 2-opt still misses brute force for ≤ 8 stops in the test, use exact search for `stops.length <= 8` (permutations) and NN+2-opt above.
- [ ] **Step 4: Run** test — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(domain): planRoute"`

---

### Task 4: Stops of a round (shared with the plan step)

**Files:**
- Modify: `src/domain/route.ts`
- Modify: `src/app/pages/stock/StepPlan.tsx` (replace local `byVendor` memo with `roundStops`)
- Test: `tests/domain/route.test.ts`

**Interfaces:**
- Consumes: `planQty` (rounds.ts), `Vendor`, `Product`, `Round`, `ShopState`
- Produces:
  ```ts
  interface RoundStop { vendorId: string | null; name: string; geo: Geo | null;
    items: { productId: string; name: string; qty: number; unit: string }[] }
  roundStops(s: ShopState, round: Round): RoundStop[]
  ```
  `vendorId: null` / `name: 'ยังไม่ระบุร้าน'` groups products without a default vendor; `geo` from the vendor (null when missing). Order = first appearance in POS rows (same as today).

- [ ] **Step 1: Write failing test** `roundStops groups planned items by default vendor`: state with vendors `v1` (geo) and `v2` (no geo), products A(v1, planned 10), B(v2, planned 5), C(no vendor, planned 2), D(v1, planned 0) → 3 stops; `v1` has only A; `v2.geo === null`; last group `vendorId null` named `'ยังไม่ระบุร้าน'`; no round `posImport` → `[]`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `roundStops`; in `StepPlan.tsx` use it (items show `fmtQty(qty, unit)` as now). Leave the existing Sheet in place — Task 9 replaces it.
- [ ] **Step 4: Run** `npx vitest run tests/domain && npx tsc -b` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -am "refactor: roundStops shared by plan step"`

---

### Task 5: Paste parsing and Google Maps link (pure)

**Files:**
- Create: `src/app/lib/geo.ts`
- Test: `tests/app/geo.test.ts`

**Interfaces:**
- Consumes: `Geo`, `isGeo`, `roundGeo`
- Produces:
  - `parseLatLng(text: string): { ok: true; geo: Geo } | { ok: false; message: string }`
  - `googleDirectionsUrl(origin: Geo, points: Geo[], opts: { returnToStart: boolean }): { url: string; dropped: number }`
  - `formatGeo(g: Geo): string` → `'13.812300, 100.561200'`
  - `geoErrorMessage(code: 'insecure' | 'denied' | 'unavailable' | 'timeout'): string`

- [ ] **Step 1: Write failing tests** (`ok` value rounded to 6 dp):
  - `'13.81, 100.56'`, `'13.81 100.56'`, `' 13.81 ,100.56 '` → `{13.81,100.56}`.
  - `'https://www.google.com/maps/place/X/@13.8123,100.5612,17z/data=…'` → `{13.8123,100.5612}`.
  - `'https://www.google.com/maps?q=13.81,100.56'`, `'…?ll=13.81,100.56'` → ok.
  - `'https://www.google.com/maps/place/…!3d13.8123!4d100.5612'` → ok (prefer `!3d!4d` over `@` when both).
  - `'https://www.openstreetmap.org/#map=17/13.8123/100.5612'` → ok.
  - `'https://maps.app.goo.gl/abc'` → `ok: false`, message contains `'ลิงก์ย่อ'`.
  - `'100.56, 13.81'` → `ok: false` (lat out of range), message `'พิกัดไม่ถูกต้อง'`; `'hello'` → `ok: false`.
  - `googleDirectionsUrl(o, [p1,p2,p3], { returnToStart: true })` → `url` starts `https://www.google.com/maps/dir/?api=1&origin=`, `destination` = origin, `waypoints=p1|p2|p3` (URL-encoded `%7C`), `travelmode=driving`; `returnToStart: false` → destination = p3, waypoints p1|p2.
  - 12 points, return → `waypoints` has 9 entries and `dropped === 3`.
  - `geoErrorMessage('insecure')` contains `'https'`.
- [ ] **Step 2: Run** `npx vitest run tests/app/geo.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with regexes in that priority order: `maps.app.goo.gl|goo.gl/maps` → short-link message; `!3d(-?\d+\.?\d*)!4d(-?\d+\.?\d*)`; `@(-?\d+\.?\d*),(-?\d+\.?\d*)`; `[?&](q|ll)=(-?\d+\.?\d*),(-?\d+\.?\d*)`; `#map=\d+/(…)/(…)`; plain `^(-?\d+\.?\d*)[\s,]+(-?\d+\.?\d*)$`. Validate with `isGeo`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: parseLatLng, googleDirectionsUrl"`

---

### Task 6: Nominatim client

**Files:**
- Create: `src/app/lib/geocode.ts`
- Test: `tests/app/geocode.test.ts`

**Interfaces:**
- Consumes: `Geo`, `haversineKm`
- Produces:
  ```ts
  interface Place { name: string; detail: string; geo: Geo; km: number | null }
  createGeocoder(deps?: { fetch?: typeof fetch; now?: () => number }): {
    search(q: string, near: Geo | null): Promise<{ ok: true; places: Place[] } | { ok: false; message: string }>;
  }
  ```
  `name` = `result.name || first part of display_name`; `detail` = rest of `display_name`; `km` from `near` (null when no `near`); sorted by `km` when `near`.

- [ ] **Step 1: Write failing tests** with a fake `fetch` and fake `now`:
  - request URL has `format=jsonv2`, `q=Big%20C`, `countrycodes=th`, `limit=8`, `accept-language=th`, and with `near` a `viewbox` of ±0.27° around it (no `bounded`).
  - results sorted by distance from `near`, `km` filled.
  - same query twice → `fetch` called once (cache).
  - two different queries within 1000 ms (fake `now`) → second returns `{ ok: false, message: 'รอสักครู่แล้วค้นใหม่' }` without calling fetch.
  - `[]` → `{ ok: false, message: 'ไม่พบ ลองชื่ออื่น หรือลากหมุดเอง' }`.
  - fetch rejects or status 429/500 → `{ ok: false, message: 'ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง' }`.
  - blank query → `ok: false` without fetch.
- [ ] **Step 2: Run** `npx vitest run tests/app/geocode.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**; module also exports a default `geocoder = createGeocoder()` for the UI.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: Nominatim geocoder"`

---

### Task 7: Leaflet map + GeoPicker component

**Files:**
- Modify: `package.json` (`npm i leaflet@1.9.4 && npm i -D @types/leaflet`)
- Create: `src/app/components/map/LeafletMap.tsx`, `src/app/components/map/pins.ts`, `src/app/components/map/GeoPicker.tsx`
- Modify: `src/app/index.css` (pin styles)

**Interfaces:**
- Consumes: `parseLatLng`, `formatGeo`, `geoErrorMessage` (Task 5), `geocoder` (Task 6), `Geo`
- Produces:
  - `LeafletMap({ className, center: Geo, zoom: number, onReady: (map: L.Map) => void, touchPan?: boolean })` — creates the map once in a `div` ref, adds the OSM tile layer + attribution, imports `leaflet/dist/leaflet.css`, calls `map.remove()` on unmount, `invalidateSize()` after mount (dialogs). `touchPan: false` → on touch devices `dragging` off until the user taps "ขยายแผนที่" (spec: map must not steal page scroll).
  - `pins.ts`: `homePin(): L.DivIcon` (🏠), `numberPin(n: number): L.DivIcon`, `plainPin(): L.DivIcon`.
  - `GeoPicker({ value: Geo | null, near: Geo | null, onChange: (g: Geo | null) => void })` — layout per spec sketch: search box + ปุ่มค้นหา + result list (name, detail, km) + "ข้อมูลค้นหา © OpenStreetMap"; map 260px with draggable `plainPin` (dragend → `onChange(roundGeo(latlng))`, map click → move pin); "📍 ใช้ตำแหน่งตอนนี้" (`window.isSecureContext` false → `geoErrorMessage('insecure')`; else `getCurrentPosition` `{ enableHighAccuracy: true, timeout: 10000 }`, show ±accuracy m; map error codes 1/2/3 → `'denied'|'unavailable'|'timeout'`); paste field (on blur/Enter → `parseLatLng`, show message on failure); current value via `formatGeo` + "ลบพิกัด". Empty value → centre on `near` or Bangkok `{13.7563, 100.5018}`, zoom 11.

- [ ] **Step 1: Install** and run `npx tsc -b` — Expected: only the 3 pre-existing errors.
- [ ] **Step 2: Implement** the three files. Disable the search button for 1 s after a search (mirrors the geocoder throttle).
- [ ] **Step 3: Run** `npx tsc -b && npx vitest run` — Expected: PASS.
- [ ] **Step 4: Manual check** (`npm run dev`, phone width in DevTools): search "Big C ลาดพร้าว" lists results; tapping a result moves the pin; dragging the pin updates the text; page scrolls over the map with one finger.
- [ ] **Step 5: Commit** `git commit -am "feat: Leaflet map and GeoPicker"`

---

### Task 8: Settings — edit vendors, our shop's location

**Files:**
- Modify: `src/app/pages/settings/Settings.tsx` (`VendorsTab` ≈ line 160; new `HomeCard` at the top of the ร้านค้า tab)

**Interfaces:**
- Consumes: `GeoPicker` (Task 7), actions `updateVendor`, `setHome`, `addVendor` (Task 2)

- [ ] **Step 1: Implement.**
  - Top of ร้านค้า tab: card "ตำแหน่งร้านเรา" — `formatGeo(home)` or "ยังไม่ได้ตั้ง" + button "ตั้งตำแหน่ง" → dialog with `GeoPicker` (`near: null`) → "บันทึก" runs `setHome`, toast `'บันทึกตำแหน่งร้านแล้ว'`.
  - Vendor list rows become buttons: name + badge "มีพิกัด" (plenty colours) / "ยังไม่มีพิกัด" (muted); tap → dialog "แก้ร้าน" with ชื่อร้าน input + `GeoPicker` (`near: state.home`) → "บันทึก" runs `updateVendor`, toast `'บันทึกร้านแล้ว'`.
  - "เพิ่มร้าน" dialog also gets `GeoPicker` (optional) → `addVendor { name, geo }`.
  - Dialogs full-screen on phones (same `SHEET` classes as `ScanBill.tsx`; move that constant to `src/app/lib/utils.ts` as `SHEET_DIALOG` and import it in both).
  - Support deep link `?tab=vendors&vendor=<id>` (opens that vendor's dialog) — used by Task 9.
- [ ] **Step 2: Run** `npx tsc -b && npx vitest run` — Expected: PASS.
- [ ] **Step 3: Manual check:** set home, edit a vendor's pin, reload → values persist; vendor without pin still selectable in "กรอกของที่ซื้อ".
- [ ] **Step 4: Commit** `git commit -am "feat(settings): vendor and shop coordinates"`

---

### Task 9: Route sheet in the plan step

**Files:**
- Create: `src/app/pages/stock/RouteSheet.tsx`
- Modify: `src/app/pages/stock/StepPlan.tsx` (replace the `Sheet` at ≈ line 240; button label stays `ลำดับร้านแนะนำ`)

**Interfaces:**
- Consumes: `roundStops` (Task 4), `planRoute`, `haversineKm` (Task 3), `googleDirectionsUrl` (Task 5), `LeafletMap`, `homePin`, `numberPin` (Task 7)
- Produces: `RouteSheet({ round, open, onOpenChange })`

- [ ] **Step 1: Implement** per spec sketch, full-screen on phones (`SHEET_DIALOG`):
  - stops with geo → `planRoute(start, …, { returnToStart })`; `start` = `state.home`, or when null the first stop of `planRoute` from the centroid with a warning "ยังไม่ได้ตั้งตำแหน่งร้านเรา" + link `/s/:shopId/settings?tab=vendors`.
  - map: `homePin` at start, `numberPin(i+1)` per ordered stop, `L.polyline` through them (+ back to start when returning), `fitBounds` with padding 24.
  - header: "รวม ~{totalKm.toFixed(1)} กม. (ระยะเส้นตรง โดยประมาณ)" + switch "กลับร้าน" persisted in `localStorage['daldal.route.return']` (default true).
  - ordered list: number, vendor name, leg km, items `name · fmtQty(qty, unit)`.
  - "ยังไม่มีพิกัด" section: vendor names with link "ตั้งพิกัด" → `settings?tab=vendors&vendor=<id>`.
  - "ยังไม่ระบุร้าน": item count + names.
  - button "นำทางใน Google Maps" (`h-12 w-full`, opens `url` in new tab); hidden when 0 located stops or no start; if `dropped > 0` show "Google Maps แสดงได้ 9 จุด อีก {dropped} ร้านต้องเปิดต่อเอง".
- [ ] **Step 2: Run** `npx tsc -b && npx vitest run` — Expected: PASS.
- [ ] **Step 3: Manual check** with the demo shop (Task 10) and with a shop whose vendors have no coordinates.
- [ ] **Step 4: Commit** `git commit -am "feat(stock): route sheet with Leaflet and Google Maps hand-off"`

---

### Task 10: Demo coordinates

**Files:**
- Modify: `src/domain/demo.ts` (≈ lines 14–19, 55–56)
- Test: `tests/domain/demo.test.ts` (create if missing, else add a case)

- [ ] **Step 1: Write failing test** `demo shop has home and vendor coordinates`: `demoShop(...)`.home is a valid `Geo`; every vendor has `geo`; `validate(s)` does not throw.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement:** `home` ≈ `{ lat: 13.8160, lng: 100.5600 }` (Lat Phrao); 7 demo vendors spread 2–12 km around it (fixed values in a `DEMO_GEO: Record<string, Geo>` map keyed by the existing `VENDORS` names).
- [ ] **Step 4: Run** `npx vitest run` — Expected: all PASS. Record the tf-kit verify run: `npx vitest run --reporter=default --reporter=json --outputFile.json=.tf-kit/report-vitest.json && node .claude/tf-kit/scripts/record-results.mjs --kind verify --vitest .tf-kit/report-vitest.json --note "shopping route"`.
- [ ] **Step 5: Commit** `git commit -am "feat(demo): sample coordinates"`

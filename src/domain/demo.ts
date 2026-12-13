import type { FundId, Geo, ShopState } from './types.js';
import { emptyShop } from './empty.js';
import { withRuntime } from './runtime.js';
import { parseCsv, toCsv } from './csv.js';
import { parsePosExport, applyPosImport } from './pos.js';
import { createRound, setPlanQty, savePlan, savePurchase, saveOpening, recordExport, planQty } from './rounds.js';
import { adjustFund, recordFundEntry, type EntryKind } from './funds.js';
import { createRequest, approveRequest, returnRequest, payRequest } from './requests.js';
import { saveProduct, addVendor, setHome } from './catalog.js';
import { DEMO_POS_CSV } from './demo-pos.js';

const ACTOR = 'เจ้าของร้าน (ตัวอย่าง)';
const DATES = ['2026-11-04', '2026-11-07', '2026-11-10', '2026-11-13', '2026-11-16', '2026-11-18', '2026-11-20', '2026-11-22', '2026-11-24', '2026-11-25'];
const VENDORS = ['ร้านเส้นตัวอย่าง', 'ฟาร์มไข่ตัวอย่าง', 'ตลาดสดตัวอย่าง', 'แผงผักตัวอย่าง', 'ร้านค้าส่งตัวอย่าง', 'ร้านวัตถุดิบเกาหลีตัวอย่าง', 'ร้านบรรจุภัณฑ์ตัวอย่าง'];
const BY_CATEGORY: Record<string, string> = {
  'มาม่าเกาหลี': 'ร้านวัตถุดิบเกาหลีตัวอย่าง', 'มาม่าไทย': 'ร้านเส้นตัวอย่าง', 'ของสด': 'ตลาดสดตัวอย่าง', 'ท็อปปิ้ง': 'ตลาดสดตัวอย่าง',
  'ของสดแปรรูป': 'ฟาร์มไข่ตัวอย่าง', 'ผัก': 'แผงผักตัวอย่าง', 'เมนูข้าว': 'ร้านเส้นตัวอย่าง', 'เดลิเวอรี่': 'ร้านบรรจุภัณฑ์ตัวอย่าง',
};
const FALLBACK_VENDOR = 'ร้านค้าส่งตัวอย่าง';
/** Sample locations (Lat Phrao, Bangkok): our shop and each sample vendor 2–12 km around it. */
const DEMO_HOME: Geo = { lat: 13.816, lng: 100.56 };
const DEMO_GEO: Record<string, Geo> = {
  'ร้านเส้นตัวอย่าง': { lat: 13.846, lng: 100.585 },
  'ฟาร์มไข่ตัวอย่าง': { lat: 13.771, lng: 100.62 },
  'ตลาดสดตัวอย่าง': { lat: 13.836, lng: 100.545 },
  'แผงผักตัวอย่าง': { lat: 13.841, lng: 100.55 },
  'ร้านค้าส่งตัวอย่าง': { lat: 13.756, lng: 100.59 },
  'ร้านวัตถุดิบเกาหลีตัวอย่าง': { lat: 13.746, lng: 100.52 },
  'ร้านบรรจุภัณฑ์ตัวอย่าง': { lat: 13.871, lng: 100.63 },
};
const EVIDENCE = { evidenceId: 'demo-evidence', evidenceName: 'GT-ตัวอย่างหลักฐาน.jpg' };

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The embedded POS text with a per-round, deterministic In stock column (first round keeps the original). */
function roundCsv(rand: () => number, first: boolean): string {
  const table = parseCsv(DEMO_POS_CSV);
  const col = table[0].findIndex((h) => /^In stock \[/.test(h));
  const track = table[0].indexOf('Track stock');
  if (!first)
    for (const row of table.slice(1)) {
      if (row[track] !== 'Y') continue;
      const base = Math.max(0, Number(row[col]) || 0);
      const roll = rand();
      row[col] = (roll < 0.12 ? 0 : Math.round(base * (0.3 + rand() * 1.2))).toFixed(3);
    }
  return toCsv(table);
}

function build(): ShopState {
  const rand = mulberry32(20261125);
  let base = 0;
  let tick = 0;
  const clock = { now: () => new Date(base + 1000 * tick++), random: rand };
  return withRuntime(clock, () => {
    const at = (date: string, hour = 9) => { base = Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00+07:00`); tick = 0; };
    at(DATES[0]);
    let s: ShopState = { ...emptyShop(), demo: true, location: 'DALDAL.NOODLEHOUSE' };
    s = setHome(s, { geo: DEMO_HOME }, ACTOR);
    for (const v of VENDORS) s = addVendor(s, { name: v, geo: DEMO_GEO[v] }, ACTOR);
    // Opening balances sit before the shown weeks so the money in/out chart starts flat.
    at('2026-10-20');
    for (const [fundId, balance] of [['working', 245000], ['capital', 800000], ['profit', 360000]] as const)
      s = adjustFund(s, { fundId, balance, from: s.funds.find((f) => f.id === fundId)!.balance, reason: 'ยอดตั้งต้นตัวอย่าง' }, ACTOR);
    at(DATES[0]);
    const vid = (name: string) => s.vendors.find((v) => v.name === name)!.id;

    DATES.forEach((date, i) => {
      const last = i === DATES.length - 1;
      at(date);
      s = createRound(s, { date }, ACTOR);
      s = applyPosImport(s, date, parsePosExport(roundCsv(rand, i === 0)), `export_items_${date}.csv`, ACTOR);
      if (i === 0)
        for (const p of s.products.filter((x) => x.tracked)) {
          const left = Math.max(0, Number(p.posRow[`In stock [${s.location}]`]) || 0);
          s = saveProduct(s, { id: p.id, goal: Math.max(8, Math.ceil((left + 6) / 5) * 5), posUnit: 'ชิ้น', buyUnit: 'ชิ้น', ratio: 1,
            defaultVendorId: vid(BY_CATEGORY[p.category] ?? FALLBACK_VENDOR) }, ACTOR);
        }
      if (last) return;
      const rows = s.rounds[date].posImport!.rows;
      const picks: { productId: string; qty: number }[] = [];
      rows.forEach((row, k) => {
        const p = s.products.find((x) => x.id === row.productId)!;
        const q = planQty(s.rounds[date], p, row.left);
        if (q > 0 && picks.length < 6 && (i + k) % 7 === 0) picks.push({ productId: p.id, qty: q });
      });
      if (picks.length === 0) picks.push({ productId: rows[0].productId, qty: 1 });
      s = setPlanQty(s, { date, productId: picks[0].productId, qty: picks[0].qty }, ACTOR);
      s = savePlan(s, { date }, ACTOR);
      for (const pk of picks) {
        const p = s.products.find((x) => x.id === pk.productId)!;
        s = savePurchase(s, { date, productId: p.id, vendorId: p.defaultVendorId ?? vid(FALLBACK_VENDOR), qty: pk.qty,
          amount: Math.max(100, Math.round(pk.qty * p.cost)), ...EVIDENCE, ...(i >= 6 ? { fundId: 'working' as const } : {}) }, ACTOR);
      }
      s = saveOpening(s, { date }, ACTOR);
      s = recordExport(s, { date }, ACTOR);
    });

    at(DATES[DATES.length - 1], 10);
    const mk = (title: string, payee: string, amount: number, due: string, purchaseRef?: { round: string; purchaseId: string }) => {
      s = createRequest(s, { title, payee, amount, due, purchaseRef }, ACTOR);
      return s.requests[s.requests.length - 1].id;
    };
    const pay = (id: string, date: string, fundId: FundId = 'working') => {
      at(date, 12);
      s = payRequest(s, { id, date, fundId, ...EVIDENCE }, ACTOR);
    };
    const gt1 = mk('ค่ากล่องและถุงใส่อาหาร', 'ร้านบรรจุภัณฑ์ตัวอย่าง', 20000, '2026-11-25');
    s = approveRequest(s, { id: gt1 }, ACTOR);
    mk('เปลี่ยนชั้นเก็บวัตถุดิบ', 'ร้านอุปกรณ์ครัว', 180000, '2026-11-30');
    const gt3 = mk('ค่าของใช้ทำความสะอาด', 'ร้านค้าส่ง', 35000, '2026-11-20');
    s = approveRequest(s, { id: gt3 }, ACTOR);
    pay(gt3, '2026-11-21');

    const fate = ['paid', 'returned', 'due', 'review', 'paid'] as const;
    DATES.slice(1, 6).forEach((date, k) => {
      const pu = s.rounds[date].purchases[0];
      const name = s.products.find((p) => p.id === pu.productId)!.name;
      const payee = s.vendors.find((v) => v.id === pu.vendorId)!.name;
      const id = mk(`ซื้อ ${name}`, payee, pu.amount, date, { round: date, purchaseId: pu.id });
      if (fate[k] === 'review') return;
      if (fate[k] === 'returned') { s = returnRequest(s, { id, reason: 'แนบหลักฐานไม่ชัด ขอรูปใหม่' }, ACTOR); return; }
      s = approveRequest(s, { id }, ACTOR);
      if (fate[k] === 'paid') pay(id, date);
    });

    // Three weeks of money in and out: takings most evenings, a top-up on Mondays, a few small costs.
    const entry = (fundId: FundId, kind: EntryKind, amount: number, note: string) => {
      s = recordFundEntry(s, { fundId, kind, amount, from: s.funds.find((f) => f.id === fundId)!.balance, note }, ACTOR);
    };
    const tens = (lo: number, hi: number) => Math.round((lo + rand() * (hi - lo)) / 10) * 1000;
    const costs = ['ค่าน้ำแข็ง', 'ค่าแก๊ส', 'ค่าขนส่ง', 'ค่าของใช้ในครัว'];
    for (let d = Date.parse('2026-11-05T00:00:00Z'); d <= Date.parse('2026-11-25T00:00:00Z'); d += 86_400_000) {
      const date = new Date(d).toISOString().slice(0, 10);
      const dow = new Date(d).getUTCDay();
      if (dow === 1) { at(date, 8); entry('working', 'topup', tens(2000, 4000), 'เติมเงินหมุนต้นสัปดาห์'); }
      if (rand() < 0.3) { at(date, 15); entry(rand() < 0.7 ? 'working' : 'capital', 'other', tens(200, 800), costs[Math.floor(rand() * costs.length)]); }
      if (dow !== 3) { at(date, 21); entry('working', 'storefront', tens(1000, 2500), 'รับเงินจากหน้าร้าน'); }
    }
    return s;
  });
}

let cached: ShopState | null = null;
/** Deterministic sample shop, built by running the real domain operations. */
export function demoShop(): ShopState {
  cached ??= build();
  return structuredClone(cached);
}

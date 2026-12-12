/**
 * API integration: the real app (src/server/app.ts) + real migrations/RPCs in PGlite (and the
 * in-memory repo). One shop, owner + staff, exercised through the HTTP contract.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '../../src/server/evidence';
import { normalizeReceiptDocs, ocrErrorText } from '../../src/domain';
import { OcrError } from '../../src/server/http';
import { BILL_SCAN_MAX_BYTES } from '../../src/server/app';
import type { ReceiptReader } from '../../src/server/ports';
import { LIVE } from '../fixtures/receipt-live';
import { harness, type Harness } from './harness';

const POS_CSV = readFileSync('docs/export_items.csv', 'utf8');
const DATE = '2026-12-02';
const png = (seed: number) =>
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seed, 1, 2, 3, 4, 5, 6, 7]);

for (const kind of ['pglite', 'memory'] as const)
  describe(`API v2 (${kind} backend)`, () => {
    let h: Harness;
    let owner: { userId: string; token: string };
    let staff: { userId: string; token: string };
    let outsider: { userId: string; token: string };
    let shopId: string;
    let n = 0;
    const key = () => `test-key-${++n}-${Date.now()}`;

    const state = async (as: string) =>
      (await h.call('GET', `/api/state?shop=${shopId}`, { as })).body;
    async function act(
      as: string,
      type: string,
      payload: unknown,
      opts: { baseRevision?: number; idempotencyKey?: string } = {},
    ) {
      const baseRevision = opts.baseRevision ?? (await state(owner.token)).revision;
      return h.call('POST', '/api/action', {
        as,
        body: { shopId, type, payload, baseRevision, idempotencyKey: opts.idempotencyKey ?? key() },
      });
    }
    async function uploadEvidence(as: string, seed: number) {
      const bytes = png(seed);
      const r = await h.call('POST', '/api/evidence', {
        as,
        body: {
          shopId,
          name: `bill-${seed}.png`,
          type: 'image/png',
          size: bytes.length,
          sha256: await sha256Hex(bytes),
        },
      });
      expect(r.status).toBe(201);
      h.upload(r.body.upload.token, bytes);
      return r.body.evidenceId as string;
    }

    beforeAll(async () => {
      h = await harness(kind);
      owner = await h.signUp('owner@daldal.test');
      staff = await h.signUp('staff@daldal.test');
      outsider = await h.signUp('outsider@daldal.test');
    }, 60_000);

    it('creates a blank shop: schemaVersion 7 with 3 funds', async () => {
      const r = await h.call('POST', '/api/shops', {
        as: owner.token,
        body: { name: 'ดัลดัล', displayName: 'พี่เจ' },
      });
      expect(r.status).toBe(201);
      shopId = r.body.shopId;
      expect(r.body).toMatchObject({ role: 'owner', redacted: false });
      expect(r.body.state.schemaVersion).toBe(7);
      expect(r.body.state.funds).toHaveLength(3);
      const old = await h.call('POST', '/api/shops', {
        as: owner.token,
        body: { name: 'x', displayName: 'y', template: 'starter' },
      });
      expect(old.status).toBe(400);
    });

    it('only the owner invites members', async () => {
      const invite = (as: string, email: string, displayName: string) =>
        h.call('POST', '/api/members', {
          as,
          body: { shopId, email, displayName, role: 'staff' },
        });
      expect((await invite(owner.token, 'staff@daldal.test', 'ต้น')).status).toBe(201);
      expect((await invite(staff.token, 'x@daldal.test', 'X')).status).toBe(403);
      expect(
        (await h.call('GET', `/api/state?shop=${shopId}`, { as: outsider.token })).status,
      ).toBe(403);
    });

    it('staff can create rounds and approve requests (no role gate)', async () => {
      const r = await act(staff.token, 'createRound', { date: '2026-12-01' });
      expect(r.status).toBe(200);
      expect(r.body.state.rounds['2026-12-01'].createdBy).toBe('ต้น');
      const q = await act(staff.token, 'createRequest', {
        title: 'ค่าน้ำ',
        payee: 'การประปา',
        amount: 10000,
        due: DATE,
      });
      expect(q.status).toBe(200);
      const id = q.body.state.requests.at(-1).id;
      const a = await act(staff.token, 'approveRequest', { id });
      expect(a.status).toBe(200);
      expect(a.body.state.requests.at(-1).status).toBe('due');
    });

    it('rejects actor/by smuggled into payloads and unknown actions', async () => {
      expect((await act(owner.token, 'createRound', { date: DATE, actor: 'x' })).status).toBe(400);
      expect((await act(owner.token, 'createRound', { date: DATE, by: 'x' })).status).toBe(400);
      expect((await act(owner.token, 'noSuch', {})).status).toBe(400);
    });

    it('vendor and shop coordinates via actions', async () => {
      const add = await act(staff.token, 'addVendor', { name: 'บิ๊กซี', geo: { lat: 13.8, lng: 100.56 } });
      expect(add.status).toBe(200);
      const v = add.body.state.vendors.at(-1);
      expect(v).toMatchObject({ name: 'บิ๊กซี', geo: { lat: 13.8, lng: 100.56 } });
      const up = await act(owner.token, 'updateVendor', { id: v.id, name: 'บิ๊กซี ลาดพร้าว', geo: null });
      expect(up.status).toBe(200);
      expect(up.body.state.vendors.find((x: { id: string }) => x.id === v.id)).toMatchObject({ name: 'บิ๊กซี ลาดพร้าว', geo: null });
      const home = await act(owner.token, 'setHome', { geo: { lat: 13.75, lng: 100.5 } });
      expect(home.status).toBe(200);
      expect(home.body.state.home).toEqual({ lat: 13.75, lng: 100.5 });
      expect((await act(owner.token, 'setHome', { geo: { lat: 91, lng: 0 } })).status).toBe(400);
      expect((await act(owner.token, 'updateVendor', { id: v.id, name: 'x', geo: null, by: 'x' })).status).toBe(400);
    });

    it('full journey: round, POS import, plan, purchase with evidence, opening, export', async () => {
      expect((await act(owner.token, 'createRound', { date: DATE })).status).toBe(200);
      const imp = await act(owner.token, 'importPos', {
        date: DATE,
        fileName: 'export_items.csv',
        csv: POS_CSV,
      });
      expect(imp.status).toBe(200);
      const round = imp.body.state.rounds[DATE];
      expect(round.posImport.rows).toHaveLength(159);

      expect((await act(owner.token, 'savePlan', { date: DATE })).status).toBe(200);
      const productId = round.posImport.rows[0].productId;
      const vendor = await act(owner.token, 'addVendor', { name: 'แม็คโคร' });
      const vendorId = vendor.body.state.vendors.at(-1).id;

      const evidenceId = await uploadEvidence(owner.token, 1);
      const pu = await act(owner.token, 'savePurchase', {
        date: DATE,
        productId,
        vendorId,
        qty: 2,
        amount: 12000,
        evidenceId,
      });
      expect(pu.status).toBe(200);
      expect(pu.body.state.rounds[DATE].purchases[0]).toMatchObject({
        evidenceId,
        evidenceName: 'bill-1.png',
        by: 'พี่เจ',
      });
      expect((await act(owner.token, 'saveOpening', { date: DATE })).status).toBe(200);
      const ex = await act(owner.token, 'recordExport', { date: DATE });
      expect(ex.body.state.rounds[DATE].exports).toHaveLength(1);
    });

    it('plans a vendor per product via actions', async () => {
      const st = await state(owner.token);
      const [p1, p2] = st.state.rounds[DATE].posImport.rows.map((r: { productId: string }) => r.productId);
      const add = await act(staff.token, 'addVendor', { name: 'แม็คโคร ลาดพร้าว' });
      const vendorId = add.body.state.vendors.at(-1).id;
      const set = await act(staff.token, 'setPlanVendor', { date: DATE, productIds: [p1, p2], vendorId });
      expect(set.status).toBe(200);
      expect(set.body.state.rounds[DATE].planVendor).toMatchObject({ [p1]: vendorId, [p2]: vendorId });
      const clear = await act(owner.token, 'setPlanVendor', { date: DATE, productIds: [p1], vendorId: null });
      expect(clear.status).toBe(200);
      expect(p1 in clear.body.state.rounds[DATE].planVendor).toBe(false);
      expect((await act(owner.token, 'setPlanVendor', { date: DATE, productIds: [], vendorId })).status).toBe(400);
      expect((await act(owner.token, 'setPlanVendor', { date: DATE, productIds: [p1], vendorId, by: 'x' })).status).toBe(400);
      expect((await act(owner.token, 'setPlanVendor', { date: DATE, productIds: [p1], vendorId: 'nope' })).status).toBe(422);
    });

    it('TC-065 | saveBill records the lines with verified evidence and pays from a fund in one change (capital: other tests own working)', async () => {
      const st = await state(owner.token);
      const [p1, p2] = st.state.rounds[DATE].posImport.rows.map((r: { productId: string }) => r.productId);
      const vendorId = st.state.vendors.at(-1).id;
      const before = st.state.funds.find((f: { id: string }) => f.id === 'capital').balance;
      const evidenceId = await uploadEvidence(staff.token, 31);
      const res = await act(staff.token, 'saveBill', {
        date: DATE, vendorId, fundId: 'capital', evidenceId,
        lines: [{ productId: p1, qty: 1, amount: 5000 }, { productId: p2, qty: 2, amount: 2550 }],
      });
      expect(res.status).toBe(200);
      const added = res.body.state.rounds[DATE].purchases.slice(-2);
      expect(added).toMatchObject([
        { productId: p1, paidFund: 'capital', evidenceId, evidenceName: 'bill-31.png', by: 'ต้น' },
        { productId: p2, paidFund: 'capital', evidenceId },
      ]);
      expect(res.body.state.funds.find((f: { id: string }) => f.id === 'capital').balance).toBe(before - 7550);
      expect(res.body.state.fundHistory.at(-1)).toMatchObject({
        reason: expect.stringMatching(/^จ่ายบิล .+ · 2 รายการ$/),
        bill: { round: DATE, purchaseIds: added.map((p: { id: string }) => p.id) },
      });
      expect((await act(staff.token, 'saveBill', { date: DATE, vendorId, fundId: 'capital', lines: [] })).status).toBe(400);
      expect((await act(staff.token, 'saveBill', { date: DATE, vendorId, fundId: 'cash', lines: [{ productId: p1, qty: 1, amount: 1 }] })).status).toBe(400);
    });

    it('TC-060 | saveBill edits a whole bill (number, lines, fund difference) and deleteBill refunds it (capital)', async () => {
      const st = await state(owner.token);
      const [p1, p2] = st.state.rounds[DATE].posImport.rows.map((r: { productId: string }) => r.productId);
      const vendorId = st.state.vendors.at(-1).id;
      const capital = (s: { funds: { id: string; balance: number }[] }) => s.funds.find((f) => f.id === 'capital')!.balance;
      const made = await act(staff.token, 'saveBill', {
        date: DATE, vendorId, fundId: 'capital', billNo: 'INV-9', lines: [{ productId: p1, qty: 1, amount: 1000 }],
      });
      expect(made.status).toBe(200);
      const start = capital(made.body.state) + 1000;
      const line = made.body.state.rounds[DATE].purchases.at(-1);
      expect(line).toMatchObject({ billNo: 'INV-9', billId: expect.any(String) });
      const edited = await act(staff.token, 'saveBill', {
        date: DATE, vendorId, fundId: 'capital', replaces: [line.id],
        lines: [{ id: line.id, productId: p1, qty: 2, amount: 1500 }, { productId: p2, qty: 1, amount: 500 }],
      });
      expect(edited.status).toBe(200);
      const bill = edited.body.state.rounds[DATE].purchases.filter((p: { billId?: string }) => p.billId === line.billId);
      expect(bill.map((p: { amount: number; billNo: string }) => [p.amount, p.billNo])).toEqual([[1500, 'INV-9'], [500, 'INV-9']]);
      expect(capital(edited.body.state)).toBe(start - 2000);
      const gone = await act(staff.token, 'deleteBill', { date: DATE, purchaseIds: bill.map((p: { id: string }) => p.id) });
      expect(gone.status).toBe(200);
      expect(capital(gone.body.state)).toBe(start);
      expect(gone.body.state.rounds[DATE].purchases.some((p: { billId?: string }) => p.billId === line.billId)).toBe(false);
      expect((await act(staff.token, 'deleteBill', { date: DATE, purchaseIds: [] })).status).toBe(400);
    });

    it('pay with evidence reduces the fund; idempotent replay and stale revision', async () => {
      await act(owner.token, 'adjustFund', {
        fundId: 'working',
        balance: 100000,
        from: 0,
        reason: 'เริ่มต้น',
      });
      const q = await act(owner.token, 'createRequest', {
        title: 'ค่าไฟ',
        payee: 'การไฟฟ้า',
        amount: 30000,
        due: DATE,
      });
      const id = q.body.state.requests.at(-1).id;
      await act(owner.token, 'approveRequest', { id });

      const ghost = crypto.randomUUID();
      expect(
        (
          await act(owner.token, 'payRequest', {
            id,
            date: DATE,
            fundId: 'working',
            evidenceId: ghost,
          })
        ).status,
      ).toBe(422);
      expect(
        (await act(owner.token, 'payRequest', { id, date: DATE, fundId: 'working' })).status,
      ).toBe(400);

      const evidenceId = await uploadEvidence(owner.token, 2);
      const idem = key();
      const pay = { id, date: DATE, fundId: 'working', evidenceId };
      const base = (await state(owner.token)).revision;
      const first = await act(owner.token, 'payRequest', pay, {
        baseRevision: base,
        idempotencyKey: idem,
      });
      expect(first.status).toBe(200);
      const bal = (b: any) => b.state.funds.find((f: any) => f.id === 'working').balance;
      expect(bal(first.body)).toBe(70000);
      expect(first.body.state.requests.find((r: any) => r.id === id).paid.evidenceName).toBe(
        'bill-2.png',
      );

      const again = await act(owner.token, 'payRequest', pay, {
        baseRevision: base,
        idempotencyKey: idem,
      });
      expect(again.status).toBe(200);
      expect(again.body.replayed).toBe(true);
      expect(bal(again.body)).toBe(70000);

      const stale = await act(
        owner.token,
        'adjustFund',
        { fundId: 'profit', balance: 1, from: 0, reason: 'x' },
        { baseRevision: base },
      );
      expect(stale.status).toBe(409);
    });

    it('evidence upload/download work for staff', async () => {
      const id = await uploadEvidence(staff.token, 3);
      const r = await h.call('GET', `/api/evidence?shop=${shopId}&id=${id}`, { as: staff.token });
      expect(r.status).toBe(200);
      expect(typeof r.body.url).toBe('string');
    });

    it('adjustFund refuses a stale balance (from)', async () => {
      const r = await act(owner.token, 'adjustFund', { fundId: 'working', balance: 5, from: 1, reason: 'x' });
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(r.status).toBeLessThan(500);
      expect(JSON.stringify(r.body)).toContain('ยอดกองเงินเปลี่ยนไปแล้ว');
      expect((await act(owner.token, 'adjustFund', { fundId: 'working', balance: 5, reason: 'x' })).status).toBe(400);
    });

    it("evidence of another shop is rejected (422)", async () => {
      const b = await h.call('POST', '/api/shops', { as: owner.token, body: { name: 'อีกร้าน', displayName: 'พี่เจ' } });
      const bytes = png(90);
      const up = await h.call('POST', '/api/evidence', {
        as: owner.token,
        body: { shopId: b.body.shopId, name: 'b.png', type: 'image/png', size: bytes.length, sha256: await sha256Hex(bytes) },
      });
      expect(up.status).toBe(201);
      h.upload(up.body.upload.token, bytes);
      const foreign = up.body.evidenceId as string;
      const q = await act(owner.token, 'createRequest', { title: 'x', payee: 'y', amount: 100, due: DATE });
      const id = q.body.state.requests.at(-1).id;
      await act(owner.token, 'approveRequest', { id });
      expect((await act(owner.token, 'payRequest', { id, date: DATE, fundId: 'working', evidenceId: foreign })).status).toBe(422);
      expect(
        (await act(owner.token, 'savePurchase', { date: '2026-12-01', productId: 'p', vendorId: 'v', qty: 1, amount: 1, evidenceId: foreign })).status,
      ).toBe(422);
    });

    it('removed endpoints are gone', async () => {
      expect((await h.call('GET', `/api/report?shop=${shopId}`, { as: owner.token })).status).toBe(
        404,
      );
      expect((await h.call('POST', '/api/import', { as: owner.token, body: {} })).status).toBe(404);
    });

    it('a stored v1 document (schemaVersion 6) loads as an empty v7 doc with the stored revision', async () => {
      const r = await h.call('POST', '/api/shops', {
        as: owner.token,
        body: { name: 'เก่า', displayName: 'พี่เจ' },
      });
      const old = r.body.shopId as string;
      await h.setRawState(old, { schemaVersion: 6, revision: 9, ingredients: [] });
      const s = await h.call('GET', `/api/state?shop=${old}`, { as: owner.token });
      expect(s.status).toBe(200);
      expect(s.body.revision).toBe(9);
      expect(s.body.state).toMatchObject({ schemaVersion: 7, revision: 9 });
      expect(s.body.state.funds).toHaveLength(3);
    });
  });

for (const kind of ['pglite', 'memory'] as const)
  describe(`bill-scan (${kind} backend)`, () => {
    const calls: { bytes: Uint8Array; type: string; productNames: string[] }[] = [];
    let behave: () => Promise<ReturnType<typeof normalizeReceiptDocs>>;
    const reader: ReceiptReader = {
      async read(file, ctx) {
        calls.push({ bytes: file.bytes, type: file.type, productNames: ctx.productNames });
        return behave();
      },
    };
    let h: Harness;
    let owner: { userId: string; token: string };
    let staff: { userId: string; token: string };
    let outsider: { userId: string; token: string };
    let shopId: string;
    const form = (id: string, file: Blob | null, name = 'bill.png') => {
      const f = new FormData();
      f.set('shopId', id);
      if (file) f.set('file', file, name);
      return f;
    };
    const scan = (as: string | undefined, f: FormData) =>
      h.call('POST', '/api/bill-scan', { as, form: f });
    const pngBlob = () => new Blob([png(9)], { type: 'image/png' });

    beforeAll(async () => {
      h = await harness(kind, { receipts: reader });
      owner = await h.signUp('o@daldal.test');
      staff = await h.signUp('s@daldal.test');
      outsider = await h.signUp('x@daldal.test');
      const r = await h.call('POST', '/api/shops', {
        as: owner.token,
        body: { name: 'ดัลดัล', displayName: 'พี่เจ', template: 'demo' },
      });
      shopId = r.body.shopId;
      await h.call('POST', '/api/members', {
        as: owner.token,
        body: { shopId, email: 's@daldal.test', displayName: 'ต้น', role: 'staff' },
      });
    }, 60_000);

    it('owner scans a bill; reader gets bytes and active product names', async () => {
      behave = async () => normalizeReceiptDocs(LIVE);
      const r = await scan(owner.token, form(shopId, pngBlob()));
      expect(r.status).toBe(200);
      expect(r.body.bill.lines).toHaveLength(5);
      expect(r.body.pages).toBe(1);
      const c = calls.at(-1)!;
      expect(Array.from(c.bytes)).toEqual(Array.from(png(9)));
      expect(c.type).toBe('image/png');
      const st = (await h.call('GET', `/api/state?shop=${shopId}`, { as: owner.token })).body;
      const names = st.state.products.filter((p: { active: boolean }) => p.active).map((p: { name: string }) => p.name);
      expect(names.length).toBeGreaterThan(0);
      expect(c.productNames).toEqual(names);
    });

    it('auth: staff 200, outsider 403, anonymous 401', async () => {
      behave = async () => normalizeReceiptDocs(LIVE);
      expect((await scan(staff.token, form(shopId, pngBlob()))).status).toBe(200);
      expect((await scan(outsider.token, form(shopId, pngBlob()))).status).toBe(403);
      expect((await scan(undefined, form(shopId, pngBlob()))).status).toBe(401);
    });

    it('rejects bad type (400) and oversize (413)', async () => {
      expect((await scan(owner.token, form(shopId, new Blob(['x'], { type: 'text/plain' })))).status).toBe(400);
      expect((await scan(owner.token, form(shopId, new Blob(['%PDF'], { type: 'application/pdf' }), 'b.pdf'))).status).toBe(400);
      const big = new Blob([new Uint8Array(BILL_SCAN_MAX_BYTES + 1)], { type: 'image/png' });
      const r = await scan(owner.token, form(shopId, big));
      expect(r.status).toBe(413);
      expect(r.body.error).toBe('too_large');
    });

    it('no reader configured: 503 not_configured', async () => {
      const h2 = await harness(kind, { receipts: null });
      const o = await h2.signUp('o2@daldal.test');
      const s = await h2.call('POST', '/api/shops', { as: o.token, body: { name: 'a', displayName: 'b' } });
      const r = await h2.call('POST', '/api/bill-scan', { as: o.token, form: form(s.body.shopId, pngBlob()) });
      expect(r.status).toBe(503);
      expect(r.body.error).toBe('not_configured');
    }, 60_000);

    it('maps provider errors and empty results', async () => {
      behave = async () => { throw new OcrError(504, 'PROCESSING_TIMEOUT', 'x'); };
      let r = await scan(owner.token, form(shopId, pngBlob()));
      expect(r.status).toBe(504);
      expect(r.body.message).toBe('อ่านบิลนานเกินไป ลองใหม่');
      behave = async () => { throw new OcrError(402, null, 'x'); };
      r = await scan(owner.token, form(shopId, pngBlob()));
      expect(r.status).toBe(502);
      expect(r.body.error).toBe('ocr_failed');
      expect(r.body.message).toBe(ocrErrorText(402));
      behave = async () => { throw new OcrError(503, 'PROCESSING_BUSY', 'x'); };
      r = await scan(owner.token, form(shopId, pngBlob()));
      expect(r.status).toBe(503);
      expect(r.body.error).toBe('busy');
      expect(r.body.message).toBe(ocrErrorText(503, 'PROCESSING_BUSY'));
      behave = async () => { throw new OcrError(502, 'bad_response', 'x'); };
      r = await scan(owner.token, form(shopId, pngBlob()));
      expect(r.status).toBe(502);
      expect(r.body.error).toBe('ocr_failed');
      expect(r.body.message).toBe('อ่านผลจากระบบ OCR ไม่ได้ ลองใหม่อีกครั้ง');
      behave = async () => [];
      r = await scan(owner.token, form(shopId, pngBlob()));
      expect(r.status).toBe(422);
      expect(r.body.message).toBe('อ่านบิลไม่ออก ลองถ่ายใหม่ให้เห็นทั้งใบ');
    });
  });

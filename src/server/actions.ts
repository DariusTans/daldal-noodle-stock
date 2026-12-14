/**
 * Action registry: every state change a client can request.
 *
 * Clients send `{ type, payload }`. The payload never contains who is acting — the actor's
 * display name comes from shop_members, so nobody can act as someone else. Evidence is sent
 * as an uploaded `evidenceId`; the server verifies the file and fills in its name.
 */
import { z } from 'zod';
import * as D from '../domain/index.js';
import type { ShopState } from '../domain/index.js';
import { sha256Hex, sniffType } from './evidence.js';
import { HttpError } from './http.js';
import type { Deps, Member } from './ports.js';

export interface ActionContext {
  shopId: string;
  actor: Member;
  deps: Deps;
}

type Run<T> = (state: ShopState, input: T, ctx: ActionContext) => ShopState | Promise<ShopState>;
interface ActionDef<S extends z.ZodType> {
  schema: S;
  run: Run<z.infer<S>>;
}
const def = <S extends z.ZodType>(schema: S, run: Run<z.infer<S>>): ActionDef<S> => ({
  schema,
  run,
});

// ── payload building blocks ──
const id = z.string().min(1).max(100);
const uuid = z.uuid();
const str = (max: number) => z.string().max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Money is integer satang; the UI converts from baht. */
const satang = z.number().int();
const fundId = z.enum(['working', 'capital', 'profit']);
const obj = z.strictObject;
/** WGS84 point; the domain re-checks and rounds to 6 decimals. */
const geo = obj({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const requestFields = {
  title: str(200),
  payee: str(200),
  amount: satang,
  due: date,
};

/** Turn an uploaded evidence id into a verified stored attachment. */
async function storedAttachment(ctx: ActionContext, evidenceId: string): Promise<{ evidenceId: string; name: string }> {
  const { repo, storage } = ctx.deps;
  const row = await repo.findEvidence(ctx.shopId, evidenceId);
  if (!row) throw new HttpError(422, 'evidence', 'ไม่พบไฟล์หลักฐาน กรุณาอัปโหลดใหม่');
  if (!row.verified_at) {
    const bytes = await storage.read(row.object_path);
    if (!bytes) throw new HttpError(422, 'evidence', 'ยังอัปโหลดไฟล์หลักฐานไม่เสร็จ');
    if (
      bytes.length !== row.size_bytes ||
      (await sha256Hex(bytes)) !== row.sha256 ||
      sniffType(bytes) !== row.mime
    )
      throw new HttpError(422, 'evidence', 'ไฟล์หลักฐานไม่ตรงกับที่แจ้งไว้ กรุณาอัปโหลดใหม่');
    await repo.markEvidenceVerified(row.id);
  }
  return { evidenceId: row.id, name: row.original_name };
}

export const actions = {
  createRound: def(obj({ date }), (s, p, c) => D.createRound(s, p, c.actor.displayName)),
  importPos: def(
    obj({ date, fileName: str(160), csv: str(2_000_000) }),
    (s, p, c) =>
      D.applyPosImport(s, p.date, D.parsePosExport(p.csv), p.fileName, c.actor.displayName),
  ),
  setPlanQty: def(obj({ date, productId: id, qty: z.number() }), (s, p, c) =>
    D.setPlanQty(s, p, c.actor.displayName),
  ),
  setPlanVendor: def(obj({ date, productIds: z.array(id).min(1).max(500), vendorId: id.nullable() }), (s, p, c) =>
    D.setPlanVendor(s, p, c.actor.displayName),
  ),
  savePlan: def(obj({ date }), (s, p, c) => D.savePlan(s, p, c.actor.displayName)),
  toggleCheck: def(obj({ date, productId: id, checked: z.boolean() }), (s, p, c) =>
    D.toggleCheck(s, p, c.actor.displayName),
  ),
  savePurchase: def(
    obj({
      date,
      id: id.optional(),
      productId: id,
      vendorId: id,
      qty: z.number(),
      amount: satang,
      evidenceId: uuid.nullable().optional(),
      fundId: fundId.nullable().optional(),
    }),
    async (s, p, c) => {
      const { evidenceId, ...rest } = p;
      const att = evidenceId ? await storedAttachment(c, evidenceId) : null;
      return D.savePurchase(
        s,
        att ? { ...rest, evidenceId: att.evidenceId, evidenceName: att.name } : rest,
        c.actor.displayName,
      );
    },
  ),
  saveBill: def(
    obj({
      date,
      vendorId: id,
      fundId: fundId.nullable(),
      billNo: str(60).nullable().optional(),
      source: z.enum(['manual', 'scan']).optional(),
      replaces: z.array(id).max(200).optional(),
      evidenceId: uuid.nullable().optional(),
      lines: z.array(obj({ id: id.optional(), productId: id, qty: z.number(), amount: satang })).min(1).max(200),
    }),
    async (s, p, c) => {
      const { evidenceId, ...rest } = p;
      const att = evidenceId ? await storedAttachment(c, evidenceId) : null;
      return D.saveBill(
        s,
        att ? { ...rest, evidenceId: att.evidenceId, evidenceName: att.name } : rest,
        c.actor.displayName,
      );
    },
  ),
  deleteBill: def(obj({ date, purchaseIds: z.array(id).min(1).max(200) }), (s, p, c) =>
    D.deleteBill(s, p, c.actor.displayName),
  ),
  deletePurchase: def(obj({ date, purchaseId: id }), (s, p, c) =>
    D.deletePurchase(s, p, c.actor.displayName),
  ),
  setOverride: def(
    obj({ date, productId: id, qty: z.number().nullable(), reason: str(1000) }),
    (s, p, c) => D.setOverride(s, p, c.actor.displayName),
  ),
  saveOpening: def(obj({ date }), (s, p, c) => D.saveOpening(s, p, c.actor.displayName)),
  recordExport: def(obj({ date }), (s, p, c) => D.recordExport(s, p, c.actor.displayName)),

  createRequest: def(
    obj({
      ...requestFields,
      purchaseRef: obj({ round: date, purchaseId: id, purchaseIds: z.array(id).min(1).max(200).optional() }).optional(),
    }),
    (s, p, c) => D.createRequest(s, p, c.actor.displayName),
  ),
  updateRequest: def(obj({ id, ...requestFields }), (s, p, c) =>
    D.updateRequest(s, p, c.actor.displayName),
  ),
  submitRequest: def(obj({ id }), (s, p, c) => D.submitRequest(s, p, c.actor.displayName)),
  approveRequest: def(obj({ id }), (s, p, c) => D.approveRequest(s, p, c.actor.displayName)),
  returnRequest: def(obj({ id, reason: str(1000) }), (s, p, c) =>
    D.returnRequest(s, p, c.actor.displayName),
  ),
  payRequest: def(
    obj({ id, date, fundId, evidenceId: uuid }),
    async (s, p, c) => {
      const att = await storedAttachment(c, p.evidenceId);
      return D.payRequest(
        s,
        { id: p.id, date: p.date, fundId: p.fundId, evidenceId: att.evidenceId, evidenceName: att.name },
        c.actor.displayName,
      );
    },
  ),
  adjustFund: def(obj({ fundId, balance: satang, from: satang, reason: str(1000) }), (s, p, c) =>
    D.adjustFund(s, p, c.actor.displayName),
  ),
  recordFundEntry: def(
    obj({ fundId, kind: z.enum(['topup', 'storefront', 'other']), amount: satang, from: satang, note: str(1000) }),
    (s, p, c) => D.recordFundEntry(s, p, c.actor.displayName),
  ),

  saveProduct: def(
    obj({
      id,
      goal: z.number(),
      posUnit: str(60),
      buyUnit: str(60),
      ratio: z.number(),
      defaultVendorId: id.nullable(),
    }),
    (s, p, c) => D.saveProduct(s, p, c.actor.displayName),
  ),
  addVendor: def(obj({ name: str(200), geo: geo.nullable().optional() }), (s, p, c) =>
    D.addVendor(s, p, c.actor.displayName),
  ),
  updateVendor: def(obj({ id, name: str(200), geo: geo.nullable() }), (s, p, c) =>
    D.updateVendor(s, p, c.actor.displayName),
  ),
  setHome: def(obj({ geo: geo.nullable() }), (s, p, c) => D.setHome(s, p, c.actor.displayName)),
} satisfies Record<string, ActionDef<z.ZodType>>;

export type ActionType = keyof typeof actions;
export type ActionPayload<T extends ActionType> = z.input<(typeof actions)[T]['schema']>;
export const actionTypes = Object.keys(actions) as ActionType[];

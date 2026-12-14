import type { Geo } from './geo.js';
export type { Geo } from './geo.js';
export type Satang = number;
export interface PosRow { [column: string]: string }
export type FundId = 'working' | 'capital' | 'profit';
export interface Product { id: string; sku: string; handle: string; name: string; category: string;
  cost: Satang; tracked: boolean; posRow: PosRow; goal: number; posUnit: string; buyUnit: string;
  ratio: number; defaultVendorId: string | null; active: boolean }
export interface Vendor { id: string; name: string; geo?: Geo | null }
export interface Purchase { id: string; productId: string; vendorId: string; qty: number; amount: Satang;
  evidenceId: string | null; evidenceName: string | null; requestId: string | null; at: string; by: string;
  /** Fund this line was paid from when it was recorded; absent/null = not paid yet (pay via a request). */
  paidFund?: FundId | null;
  /** Lines saved together as one bill share this id. Absent on older lines: they are grouped by evidence and vendor. */
  billId?: string;
  /** Number printed on the bill, if known. */
  billNo?: string | null;
  /** How the line was entered: typed in, or read from a scanned bill. Absent on older lines = typed in. */
  source?: PurchaseSource }
export type PurchaseSource = 'manual' | 'scan';
export interface Override { qty: number; reason: string; at: string; by: string }
export interface Round { date: string; createdAt: string; createdBy: string;
  posImport: { fileName: string; location: string; importedAt: string; by: string;
               rows: { productId: string; left: number }[] } | null;
  plan: Record<string, number>;
  /** Vendor each product is meant to be bought from this round (productId → vendorId). Optional: older rounds lack it. */
  planVendor?: Record<string, string>;
  planSaved: { at: string; by: string } | null;
  checks: Record<string, boolean>; purchases: Purchase[]; overrides: Record<string, Override>;
  opening: { at: string; by: string; rows: { productId: string; qty: number }[] } | null;
  openingStale: boolean; exports: { at: string; by: string }[] }
/** Purchase lines a request pays for: one line, or every line of a bill (`purchaseIds`, which includes `purchaseId`). */
export interface PurchaseRef { round: string; purchaseId: string; purchaseIds?: string[] }
export type RequestStatus = 'review' | 'due' | 'paid' | 'returned';
export interface RequestEvent { at: string; by: string; action: string; note: string }
export interface PayRequest { id: string; code: string; title: string; payee: string; amount: Satang;
  due: string; status: RequestStatus; purchaseRef: PurchaseRef | null;
  returnReason: string | null;
  paid: { date: string; fundId: FundId; evidenceId: string | null; evidenceName: string; by: string; at: string } | null;
  events: RequestEvent[] }
export interface Fund { id: FundId; name: string; use: string; balance: Satang }
/** The purchase lines a fund change paid for or refunded. */
export interface BillRef { round: string; purchaseIds: string[] }
/** What a fund change was for: เติมเงิน / รับเงินหน้าร้าน (money in), จ่ายตามบิล / จ่ายอื่น ๆ (money out). */
export type FundKind = 'topup' | 'storefront' | 'bill' | 'other';
export interface FundChange { fundId: FundId; from: Satang; to: Satang; reason: string; at: string; by: string; requestId: string | null;
  bill?: BillRef;
  /** Absent on older rows: read them through fundKind(). */
  kind?: FundKind }
export interface ShopState { schemaVersion: 7; revision: number; location: string;
  products: Product[]; vendors: Vendor[]; rounds: Record<string, Round>;
  requests: PayRequest[]; nextRequestNo: number; funds: Fund[]; fundHistory: FundChange[]; demo: boolean;
  /** Our own shop's location (start of the shopping route). */
  home: Geo | null }

// Shared helpers for App Test Kit specs (DALDAL v2, cloud mode on `npm run dev` + local Supabase).
// Secrets never live in this file: Supabase keys are read from .env.development.local at runtime
// and the test-account password is generated per run in _setup.ts (process.env.ATK_PASSWORD).
import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';

export const BASE = process.env.APP_TEST_KIT_BASE_URL || 'http://localhost:5173';
const CTX_FILE = path.resolve('.app-test-kit/auth/ctx.json');
export const BILL = 'e2e/fixtures/bill.png';
export const POS_FILE = 'docs/export_items.csv';

export type Who = 'owner' | 'manager' | 'staff' | 'outsider' | 'ops';
export interface Ctx {
  run: string;
  shopA: string; // demo-template shop: owner / manager / staff
  shopAName: string;
  shopB: string; // the outsider's own shop
  shopBName: string;
  users: Record<Who, { email: string; name: string }>;
}

function isLocal(u: string) {
  const h = new URL(u).hostname;
  return h === '127.0.0.1' || h === 'localhost';
}

export function localEnv() {
  const env: Record<string, string> = {};
  for (const line of fs.readFileSync(path.resolve('.env.development.local'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, '');
  }
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const anon = env.VITE_SUPABASE_ANON_KEY;
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) throw new Error('.env.development.local ขาดค่า Supabase');
  // Safety: this kit only ever creates users in a local Supabase.
  if (!isLocal(url) || !isLocal(BASE))
    throw new Error(`ปฏิเสธการรัน: Supabase (${url}) หรือแอป (${BASE}) ไม่ใช่ localhost`);
  return { url, anon, service };
}

export const password = () => {
  const p = process.env.ATK_PASSWORD;
  if (!p) throw new Error('ไม่มี ATK_PASSWORD (ต้องรันผ่าน globalSetup)');
  return p;
};

export async function adminCreateUser(email: string) {
  const { url, service } = localEnv();
  const r = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: service, authorization: `Bearer ${service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: password(), email_confirm: true }),
  });
  if (!r.ok) throw new Error(`สร้างผู้ใช้ ${email} ไม่ได้: ${r.status} ${await r.text()}`);
  return ((await r.json()) as { id: string }).id;
}

export async function signIn(email: string): Promise<string> {
  const { url, anon } = localEnv();
  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anon, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: password() }),
  });
  if (!r.ok) throw new Error(`login ${email} ไม่ได้: ${r.status}`);
  return ((await r.json()) as { access_token: string }).access_token;
}

export async function api(token: string | null, p: string, init: { method?: string; body?: unknown } = {}) {
  const r = await fetch(BASE + p, {
    method: init.method ?? 'GET',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await r.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* text */
  }
  return { status: r.status, body: body as Record<string, any> };
}

export const ctx = (): Ctx => JSON.parse(fs.readFileSync(CTX_FILE, 'utf8'));
export const writeCtx = (c: Ctx) => {
  fs.mkdirSync(path.dirname(CTX_FILE), { recursive: true });
  fs.writeFileSync(CTX_FILE, JSON.stringify(c, null, 2));
};

export const nav = (page: Page) => page.getByRole('navigation', { name: 'เมนูหลัก' });

/** Log in through the real login form. */
export async function login(page: Page, email: string, pw = password()) {
  await page.goto('/login');
  await page.getByLabel('อีเมล', { exact: true }).fill(email);
  await page.getByLabel('รหัสผ่าน').fill(pw);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
}

/** Log in and open a shop (default: shop A). Waits for the shop shell. */
export async function loginAs(page: Page, who: Who, shop?: string) {
  const c = ctx();
  await login(page, c.users[who].email);
  await page.waitForURL((u) => u.pathname !== '/login');
  const id = shop ?? (who === 'outsider' ? c.shopB : c.shopA);
  await page.goto(`/s/${id}`);
  await expect(nav(page)).toBeVisible();
}

/** A fresh shop owned by the `ops` account so a test never collides with another test's data. */
export async function freshShop(template: 'demo' | 'blank' = 'demo', name?: string) {
  const c = ctx();
  const token = await signIn(c.users.ops.email);
  const shopName = name ?? `ATK ${template} ${Date.now().toString(36)}`;
  const r = await api(token, '/api/shops', {
    method: 'POST',
    body: { name: shopName, displayName: c.users.ops.name, template },
  });
  if (r.status !== 201) throw new Error('สร้างร้านทดสอบไม่ได้: ' + JSON.stringify(r.body));
  return { shopId: r.body.shopId as string, shopName, token };
}

/** Unique far-future date per call so rounds never collide with seed data. */
let dateSeq = 0;
export function uniqueDate() {
  const d = new Date(Date.UTC(2028, 0, 1) + ((Date.now() / 1000) % 3000 | 0) * 86400000 + dateSeq++ * 86400000);
  return d.toISOString().slice(0, 10);
}

export const alert = (page: Page) => page.getByRole('alert').filter({ hasNotText: /^$/ });
export const toast = (page: Page, text: string | RegExp) =>
  expect(page.locator('[data-sonner-toast]').filter({ hasText: text }).first()).toBeVisible();

/** Render real API responses on a page so the evidence screenshot shows them. */
export async function showApiResults(
  page: Page,
  title: string,
  rows: Array<{ call: string; who: string; status: number; body: unknown }>,
) {
  const esc = (s: string) =>
    s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
  const body = rows
    .map(
      (r) =>
        `<tr><td>${esc(r.who)}</td><td><code>${esc(r.call)}</code></td><td class="s${Math.floor(r.status / 100)}"><b>${r.status}</b></td><td><code>${esc(JSON.stringify(r.body).slice(0, 220))}</code></td></tr>`,
    )
    .join('');
  await page.setContent(
    `<meta charset="utf-8"><style>body{font:14px system-ui;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px;text-align:left;vertical-align:top}.s2{background:#e6ffed}.s4{background:#fff1f0}code{word-break:break-all}</style>
     <h2>${esc(title)}</h2><p>ผลจริงจาก ${esc(BASE)}/api (App Test Kit)</p>
     <table><tr><th>ผู้เรียก</th><th>คำขอ</th><th>สถานะ</th><th>คำตอบ (ตัด 220 ตัว)</th></tr>${body}</table>`,
  );
}

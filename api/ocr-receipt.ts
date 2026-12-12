// /api/ocr-receipt — dev-only proxy to iApp Receipt OCR v3 so the API key never reaches the browser.
// POST multipart/form-data: file (required), return_ocr ("true" | "false").
// Refuses on Vercel until the receipt feature gets real auth and limits.
const IAPP_URL = 'https://api.iapp.co.th/ocr/v3/receipt/file';
const MAX_BYTES = 50 * 1024 * 1024;

const log = (msg: string, extra?: unknown) =>
  console.info(`[ocr-receipt] ${new Date().toISOString().slice(11, 19)} ${msg}`, extra ?? '');

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });

export async function POST(req: Request): Promise<Response> {
  if (process.env.VERCEL) return json({ error: 'not_found' }, 404);
  const key = process.env.IAPP_API_KEY;
  if (!key) return json({ error: 'not_configured', message: 'ยังไม่ได้ตั้งค่า IAPP_API_KEY' }, 503);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: 'bad_request', message: 'ต้องส่งแบบ multipart/form-data' }, 400);
  }
  const file = form.get('file');
  if (!(file instanceof Blob) || file.size === 0) return json({ error: 'bad_request', message: 'ไม่มีไฟล์' }, 400);
  if (file.size > MAX_BYTES) return json({ error: 'too_large', message: 'ไฟล์ใหญ่เกิน 50 MB' }, 413);

  const name = file instanceof File ? file.name : 'receipt';
  log(`→ iApp  file=${name} type=${file.type || '?'} size=${file.size}B return_ocr=${form.get('return_ocr') === 'true'}`);
  const out = new FormData();
  out.set('file', file, file instanceof File ? file.name : 'receipt');
  out.set('return_ocr', form.get('return_ocr') === 'true' ? 'true' : 'false');

  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(IAPP_URL, { method: 'POST', headers: { apikey: key }, body: out, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    log(`✗ fetch failed after ${Date.now() - started}ms`, String(e));
    const timeout = e instanceof Error && e.name === 'TimeoutError';
    return json({ error: timeout ? 'timeout' : 'upstream_unreachable', message: String(e) }, timeout ? 504 : 502);
  }
  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = { message: text.slice(0, 500) };
  }
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const docs = Array.isArray(b.docs) ? b.docs : null;
  log(
    `← iApp  ${res.status} in ${Date.now() - started}ms  keys=[${Object.keys(b).join(',')}]` +
      (docs ? `  docs=${docs.length}` : '') +
      (docs?.[0] && typeof docs[0] === 'object' ? `  items=${(((docs[0] as Record<string, unknown>).processed as Record<string, unknown> | undefined)?.items as unknown[] | undefined)?.length ?? '?'}` : ''),
  );
  if (!res.ok) log('  error body:', text.slice(0, 1000));
  const retry = res.headers.get('retry-after');
  return json(
    { upstreamStatus: res.status, roundTripMs: Date.now() - started, body },
    res.ok ? 200 : res.status,
    retry ? { 'retry-after': retry } : {},
  );
}

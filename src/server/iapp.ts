/** iApp Receipt OCR v3 adapter (server-only; the API key never leaves the server or the logs). */
import { normalizeReceiptDocs } from '../domain/index.js';
import { OcrError } from './http.js';
import type { ReceiptReader } from './ports.js';

const IAPP_URL = 'https://api.iapp.co.th/ocr/v3/receipt/file';

export function iappReceiptReader(
  apiKey: string,
  opts: { fetch?: typeof fetch; timeoutMs?: number; log?: (m: string) => void } = {},
): ReceiptReader {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 25_000;
  const log = (m: string) => opts.log?.(m.split(apiKey).join('***'));

  return {
    async read(file) {
      const form = new FormData();
      form.set('file', new Blob([file.bytes as unknown as ArrayBuffer], { type: file.type }), file.name || 'bill');
      form.set('return_ocr', 'false');
      const started = Date.now();
      let res: Response;
      try {
        res = await doFetch(IAPP_URL, {
          method: 'POST',
          headers: { apikey: apiKey },
          body: form,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        const name = e instanceof Error ? e.name : '';
        const timeout = name === 'TimeoutError' || name === 'AbortError';
        log(`iapp ${timeout ? 'timeout' : 'unreachable'} after ${Date.now() - started}ms`);
        throw timeout
          ? new OcrError(504, 'timeout', 'ระบบอ่านบิลตอบช้าเกินไป')
          : new OcrError(502, 'unreachable', 'เชื่อมต่อระบบอ่านบิลไม่ได้');
      }
      const text = await res.text();
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        /* handled below */
      }
      if (!res.ok) {
        const code =
          body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string'
            ? (body as { code: string }).code
            : null;
        log(`iapp ${res.status} code=${code ?? '-'} in ${Date.now() - started}ms`);
        throw new OcrError(res.status, code, `ระบบอ่านบิลตอบกลับ ${res.status}`);
      }
      if (body === null || typeof body !== 'object') {
        log(`iapp 200 non-JSON body in ${Date.now() - started}ms`);
        throw new OcrError(502, 'bad_response', 'ระบบอ่านบิลตอบกลับผิดรูปแบบ');
      }
      try {
        const docs = normalizeReceiptDocs(body);
        log(`iapp 200 docs=${docs.length} in ${Date.now() - started}ms`);
        return docs;
      } catch {
        log('iapp 200 unparseable docs');
        throw new OcrError(502, 'bad_response', 'ระบบอ่านบิลตอบกลับผิดรูปแบบ');
      }
    },
  };
}

import { describe, it, expect } from 'vitest';
import { iappReceiptReader } from '../../../src/server/iapp.js';
import { OcrError } from '../../../src/server/http.js';
import { LIVE } from '../../fixtures/receipt-live.js';

const file = { bytes: new Uint8Array([1, 2, 3]), name: 'bill.jpg', type: 'image/jpeg' };
const ctx = { productNames: [] };
const res = (body: string, status = 200) => new Response(body, { status });

describe('TC-048 | iappReceiptReader', () => {
  it('posts to iApp with apikey, file and return_ocr=false', async () => {
    let url = '';
    let init: RequestInit | undefined;
    const fake = (async (u: string, i: RequestInit) => {
      url = u;
      init = i;
      return res(JSON.stringify(LIVE));
    }) as unknown as typeof fetch;
    const out = await iappReceiptReader('k', { fetch: fake }).read(file, ctx);
    expect(url).toBe('https://api.iapp.co.th/ocr/v3/receipt/file');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>).apikey).toBe('k');
    const form = init?.body as FormData;
    const f = form.get('file') as Blob;
    expect(f).toBeInstanceOf(Blob);
    expect(new Uint8Array(await f.arrayBuffer())).toEqual(file.bytes);
    expect(form.get('return_ocr')).toBe('false');
    expect(out).toHaveLength(1);
    expect(out[0].number).toBe('RCKSG001261210170');
  });

  it('maps upstream error status and code', async () => {
    const fake = (async () => res(JSON.stringify({ code: 'PROCESSING_BUSY' }), 503)) as unknown as typeof fetch;
    await expect(iappReceiptReader('k', { fetch: fake }).read(file, ctx)).rejects.toMatchObject({
      status: 503,
      code: 'PROCESSING_BUSY',
    });
  });

  it('non-JSON 200 -> OcrError 502', async () => {
    const fake = (async () => res('<html>')) as unknown as typeof fetch;
    const p = iappReceiptReader('k', { fetch: fake }).read(file, ctx);
    await expect(p).rejects.toBeInstanceOf(OcrError);
    await expect(p).rejects.toMatchObject({ status: 502 });
  });

  it('times out -> OcrError 504', async () => {
    const fake = ((_u: string, i: RequestInit) =>
      new Promise((_r, rej) => {
        i.signal?.addEventListener('abort', () => rej(i.signal?.reason));
      })) as unknown as typeof fetch;
    await expect(
      iappReceiptReader('k', { fetch: fake, timeoutMs: 10 }).read(file, ctx),
    ).rejects.toMatchObject({ status: 504 });
  });

  it('never logs the key', async () => {
    const logs: string[] = [];
    const fakes = [
      (async () => res(JSON.stringify(LIVE))) as unknown as typeof fetch,
      (async () => res(JSON.stringify({ code: 'X', message: 'k-secret' }), 500)) as unknown as typeof fetch,
      (async () => {
        throw new Error('boom k-secret');
      }) as unknown as typeof fetch,
    ];
    for (const fake of fakes) {
      await iappReceiptReader('k-secret', { fetch: fake, log: (m) => logs.push(m) })
        .read(file, ctx)
        .catch(() => {});
    }
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join('\n')).not.toContain('k-secret');
  });
});

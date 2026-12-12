/// <reference lib="dom" />
// (the reference keeps this file type-checking when the node-side test project imports stitchLayout)
/** Joins several photos of one long bill, top to bottom, into one JPEG kept as the bill's evidence. */

const UNREADABLE = 'อ่านรูปนี้ไม่ได้ ลองถ่ายใหม่เป็น JPG';
const TOO_BIG = 'รูปบิลรวมกันใหญ่เกิน 5 MB ลองถ่ายให้น้อยภาพลง';
/** Width/quality tried in order until the result fits. */
const ATTEMPTS: [number, number][] = [[1600, 0.85], [1600, 0.7], [1200, 0.7], [900, 0.6]];
const MAX_PIXELS = 16_000_000;

/** Common width (the narrowest photo, at most `maxWidth`) and where each photo goes once scaled to it. */
export function stitchLayout(sizes: { width: number; height: number }[], maxWidth = 1600) {
  const width = Math.min(maxWidth, ...sizes.map((s) => s.width));
  let y = 0;
  const rows = sizes.map((s) => {
    const row = { y, height: Math.round((s.height * width) / s.width) };
    y += row.height;
    return row;
  });
  return { width, height: y, rows };
}

/** One JPEG named `bill-<n>-photos.jpg` of at most `maxBytes`; rejects with a Thai message. */
export async function stitchImages(files: File[], maxBytes = 5_242_880): Promise<File> {
  const bmps: ImageBitmap[] = [];
  try {
    for (const f of files) {
      try {
        bmps.push(await createImageBitmap(f));
      } catch {
        throw new Error(UNREADABLE);
      }
    }
    for (const [maxWidth, quality] of ATTEMPTS) {
      const { width, height, rows } = stitchLayout(bmps, maxWidth);
      // iOS Safari refuses canvases over ~16.7M pixels: go narrower instead
      if (width * height > MAX_PIXELS) continue;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error(UNREADABLE);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      bmps.forEach((b, i) => ctx.drawImage(b, 0, rows[i]!.y, width, rows[i]!.height));
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
      if (!blob) throw new Error(UNREADABLE);
      if (blob.size <= maxBytes) return new File([blob], `bill-${files.length}-photos.jpg`, { type: 'image/jpeg' });
    }
    throw new Error(TOO_BIG);
  } finally {
    for (const b of bmps) b.close();
  }
}

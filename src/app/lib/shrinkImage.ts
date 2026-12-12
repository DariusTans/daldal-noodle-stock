/** Shrinks a bill photo before it is sent to OCR (the original stays as evidence). */

const SMALL_ENOUGH = 1.5 * 1024 * 1024;
const UNREADABLE = 'อ่านรูปนี้ไม่ได้ ลองถ่ายใหม่เป็น JPG';

/**
 * Returns `file` untouched when its long edge ≤ `maxEdge` and it is ≤ 1.5 MB; otherwise a JPEG
 * scaled so the long edge is at most `maxEdge`. Rejects with a Thai message when the browser
 * cannot decode the image.
 */
export async function shrinkImage(file: File, maxEdge = 2000, quality = 0.85): Promise<File> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error(UNREADABLE);
  }
  try {
    const long = Math.max(bmp.width, bmp.height);
    if (long <= maxEdge && file.size <= SMALL_ENOUGH) return file;
    const scale = Math.min(1, maxEdge / long);
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(UNREADABLE);
    // JPEG has no alpha: paint white under transparent PNG/WebP areas
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
    if (!blob) throw new Error(UNREADABLE);
    const name = file.name.replace(/\.[^.]*$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg' });
  } finally {
    bmp.close();
  }
}

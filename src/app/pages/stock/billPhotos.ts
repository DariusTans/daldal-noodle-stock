/**
 * The photos of one bill in "ภาพบิล", as pure list updates. Each update returns the photos it dropped
 * so the caller can release their preview URLs. Read results are applied by key, so a photo added or
 * removed while others were being read is neither lost nor brought back.
 */
import type { ScannedBill } from '@/domain';

/** One photo of a bill: the original (kept as evidence), the shrunk copy sent to OCR, and its result. */
export interface BillPhoto {
  key: string;
  file: File;
  small: File;
  preview: string;
  /** Set once OCR read this photo: it is not sent again. */
  bill?: ScannedBill;
  /** Why this photo could not be read (shown on it). */
  error?: string;
}

export const MAX_PHOTOS = 4;

type Update = { photos: BillPhoto[]; dropped: BillPhoto[] };

/** Appends `p`, unless the bill already has MAX_PHOTOS. */
export function addBillPhoto(photos: BillPhoto[], p: BillPhoto): Update {
  return photos.length >= MAX_PHOTOS ? { photos, dropped: [p] } : { photos: [...photos, p], dropped: [] };
}

/** Puts `p` where the photo `key` was (it is read again); `p` is dropped when that photo is gone. */
export function replaceBillPhoto(photos: BillPhoto[], key: string, p: BillPhoto): Update {
  const old = photos.find((x) => x.key === key);
  if (!old) return { photos, dropped: [p] };
  return { photos: photos.map((x) => (x === old ? p : x)), dropped: [old] };
}

/** Results of one read, by photo key, applied to the photos as they are now. */
export function applyReads(
  photos: BillPhoto[],
  results: Map<string, { bill: ScannedBill } | { error: string }>,
): BillPhoto[] {
  return photos.map((p) => {
    const r = results.get(p.key);
    if (!r) return p;
    return 'bill' in r ? { ...p, bill: r.bill, error: undefined } : { ...p, bill: undefined, error: r.error };
  });
}

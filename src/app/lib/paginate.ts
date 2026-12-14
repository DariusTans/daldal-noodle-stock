export interface Paged<T> {
  items: T[];
  /** Current page, 1-based, clamped into 1..pages. */
  page: number;
  /** Always at least 1, even with no items. */
  pages: number;
  /** 1-based position of the first and last item shown; both 0 when empty. */
  from: number;
  to: number;
  total: number;
}

export function paginate<T>(all: T[], page: number, size: number): Paged<T> {
  const total = all.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.min(pages, Math.max(1, Math.floor(page) || 1));
  const start = (p - 1) * size;
  const items = all.slice(start, start + size);
  return { items, page: p, pages, from: items.length ? start + 1 : 0, to: start + items.length, total };
}

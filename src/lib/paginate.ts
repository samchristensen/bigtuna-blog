/** Posts per page in the writing list. */
export const PAGE_SIZE = 10;

/** Reads `?page=`: a whole number from 1 up, anything else is page 1. */
export function parsePage(raw: string | null | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/**
 * One page of `items`. A page past the end shows the last page (a shared `?page=4` still works after
 * posts are filtered or removed); there is always at least one page, even when `items` is empty.
 */
export function paginate<T>(items: T[], page: number, size = PAGE_SIZE): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(1, page), pages);
  return { items: items.slice((current - 1) * size, current * size), page: current, pages };
}

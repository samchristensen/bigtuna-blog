/** Pure helpers shared by server and client. */

export function slugify(input: string) {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

/** Lowercase, hyphenated, <= 32 chars. Empty string means "not a usable tag". */
export function normalizeTag(input: string) {
  return slugify(input).slice(0, 32).replace(/-+$/g, "");
}

export function normalizeTags(input: string[]) {
  return [...new Set(input.map(normalizeTag).filter(Boolean))].slice(0, 8);
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isValidSlug = (s: string) => s.length <= 80 && SLUG_RE.test(s);

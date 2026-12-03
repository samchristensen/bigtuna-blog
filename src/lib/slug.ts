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

/** Most tags a post keeps (normalizeTags drops the rest). */
export const MAX_TAGS = 8;

export function normalizeTags(input: string[]) {
  return [...new Set(input.map(normalizeTag).filter(Boolean))].slice(0, MAX_TAGS);
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const isValidSlug = (s: string) => s.length <= 80 && SLUG_RE.test(s);

/** Tech names keep their case ("Next.js"); trimmed, deduped ignoring case, <= 32 chars each, at most 12. */
export function normalizeStack(input: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const name = raw.trim().replace(/\s+/g, " ").slice(0, 32).trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out.slice(0, 12);
}

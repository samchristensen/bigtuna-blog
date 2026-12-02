const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const full = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "Nov 24" */
export const formatDay = (iso: string) => day.format(new Date(iso));
/** "Nov 24, 2026" */
export const formatDate = (iso: string) => full.format(new Date(iso));

const count = new Intl.NumberFormat("en-US");
/** "1,204" */
export const formatCount = (n: number) => count.format(n);
/** "64%" from a 0-1 share; "–" when there is nothing to divide. */
export const formatShare = (share: number | null) => (share === null || Number.isNaN(share) ? "–" : `${Math.round(share * 100)}%`);
/** "45s", "3m 05s", "1h 02m"; "–" for none. */
export function formatDuration(ms: number | null): string {
  if (ms === null || ms <= 0) return "–";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

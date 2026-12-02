const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const full = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "Nov 24" */
export const formatDay = (iso: string) => day.format(new Date(iso));
/** "Nov 24, 2026" */
export const formatDate = (iso: string) => full.format(new Date(iso));

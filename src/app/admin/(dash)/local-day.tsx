"use client";

import { useSyncExternalStore } from "react";
import { formatDay } from "@/lib/format";

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const subscribeNever = () => () => {};

/**
 * "Dec 3" in the viewer's time zone, the zone the editor schedules in. The server (and hydration) render
 * the UTC day; the browser then re-renders with its own zone. (A hydration mismatch would keep the
 * server's text, so this is a second render, not suppressHydrationWarning.)
 */
export function LocalDay({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    subscribeNever,
    () => day.format(new Date(iso)),
    () => formatDay(iso),
  );
  return <time dateTime={iso}>{text}</time>;
}

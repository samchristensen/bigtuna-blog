"use client";

import { useEffect, useRef } from "react";

/** Without input for this long, time stops counting as reading. */
const IDLE_MS = 60_000;
const TICK_MS = 5_000;

// Set once a post view was sent in this page load. In-site navigation keeps document.referrer at the
// page the visit started from, so only the first post, and only if the visit landed on it, uses it.
let viewedInSite = false;

function send(beacon: object) {
  const body = JSON.stringify(beacon);
  if (!navigator.sendBeacon?.("/api/views", body)) void fetch("/api/views", { method: "POST", body, keepalive: true }).catch(() => {});
}

/**
 * Counts a view of this post (see lib/views.ts) and reports reading time and how far the reader got.
 * Render it right after the post text: its position is where 100% read is.
 */
export function ViewBeacon({ slug }: { slug: string }) {
  const end = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const id = crypto.randomUUID();
    let started = false;
    let engaged = 0;
    let pct = 0;
    let sentPct = 0;
    let visible = document.visibilityState === "visible";
    let last = performance.now();
    let lastActive = last;

    const tick = () => {
      const now = performance.now();
      if (visible && now - lastActive < IDLE_MS) engaged += now - last;
      last = now;
    };
    const measure = () => {
      if (!end.current) return;
      const endY = end.current.getBoundingClientRect().top + window.scrollY;
      pct = Math.max(pct, Math.min(100, Math.round(((window.scrollY + window.innerHeight) / Math.max(endY, 1)) * 100)));
    };
    const active = () => {
      tick();
      lastActive = performance.now();
    };
    const onScroll = () => {
      active();
      measure();
    };
    const flush = () => {
      tick();
      measure();
      const ms = Math.round(engaged);
      if (ms === 0 && pct === sentPct) return;
      send({ type: "engage", id, ms, pct });
      engaged = 0;
      sentPct = pct;
    };
    const onVisibility = () => {
      tick();
      visible = document.visibilityState === "visible";
      if (!visible) flush();
    };

    // Deferred so React's dev double-mount (mount, cleanup, mount) sends one view, not two.
    const start = setTimeout(() => {
      started = true;
      const landing = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.name;
      const landed = !viewedInSite && !!landing && new URL(landing).pathname === location.pathname;
      viewedInSite = true;
      measure();
      send({ type: "view", id, slug, referrer: landed ? document.referrer : location.origin });
    }, 0);
    const interval = setInterval(tick, TICK_MS);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointerdown", active, { passive: true });
    window.addEventListener("pointermove", active, { passive: true });
    window.addEventListener("keydown", active);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(start);
      clearInterval(interval);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointerdown", active);
      window.removeEventListener("pointermove", active);
      window.removeEventListener("keydown", active);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      if (started) flush();
    };
  }, [slug]);

  return <span ref={end} aria-hidden className="block" />;
}

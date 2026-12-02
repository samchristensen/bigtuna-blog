"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Post } from "@/content/types";
import { Kbd } from "./kbd";
import { PostRow } from "./post-row";
import { ShortcutSectionRegistration } from "./shortcuts";
import { isTyping, type ShortcutSection } from "./shortcuts-store";
import { inputClass } from "./ui-classes";

type Chip = { key: string; label: string; match: (p: Post) => boolean };

const listShortcuts: ShortcutSection = {
  title: "This list",
  items: [
    { label: "Next / previous", keys: ["J", "K"] },
    { label: "Open", keys: ["Enter"] },
    { label: "Search", keys: ["/"] },
    { label: "Filter by tag", keys: ["1", "–", "9"] },
  ],
};

const subscribeHash = (cb: () => void) => {
  addEventListener("hashchange", cb);
  return () => removeEventListener("hashchange", cb);
};
const getHash = () => location.hash.slice(1);
const getServerHash = () => "";

function buildChips(posts: Post[]): Chip[] {
  const chips: Chip[] = [{ key: "all", label: "All", match: () => true }];
  if (posts.some((p) => p.project)) chips.push({ key: "projects", label: "Projects", match: (p) => !!p.project });
  if (posts.some((p) => p.visibility === "private")) chips.push({ key: "private", label: "private", match: (p) => p.visibility === "private" });
  const counts = new Map<string, number>();
  for (const p of posts) for (const t of p.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .forEach(([tag]) => chips.push({ key: `tag-${tag}`, label: tag, match: (p) => p.tags.includes(tag) }));
  return chips;
}

export function WritingList({ posts }: { posts: Post[] }) {
  const chips = useMemo(() => buildChips(posts), [posts]);
  const hash = useSyncExternalStore(subscribeHash, getHash, getServerHash);
  const [q, setQ] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // The hash is a chip key (`#projects`, `#tag-rust`), so a tag named like a built-in chip stays distinct.
  // A bare `#rust` (links shared before tags were prefixed) still finds the tag.
  const active = chips.find((c) => c.key === hash) ?? chips.find((c) => c.key === `tag-${hash}`) ?? chips[0];

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return posts.filter(
      (p) =>
        active.match(p) &&
        (!term || `${p.title} ${p.description} ${p.tags.join(" ")}`.toLowerCase().includes(term)),
    );
  }, [posts, active, q]);

  const byYear = useMemo(() => {
    const groups = new Map<string, Post[]>();
    for (const p of visible) {
      const y = p.date.slice(0, 4);
      groups.set(y, [...(groups.get(y) ?? []), p]);
    }
    return [...groups.entries()];
  }, [visible]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && e.target === search.current) {
        setQ("");
        search.current?.blur();
        return;
      }
      if (isTyping(e.target) || document.querySelector("dialog[open]")) return;
      if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if (/^[1-9]$/.test(e.key)) {
        const chip = chips[Number(e.key) - 1];
        if (chip) location.hash = chip.key;
      } else if (e.key === "j" || e.key === "k") {
        const links = [...(list.current?.querySelectorAll<HTMLAnchorElement>("[data-post] a") ?? [])];
        if (!links.length) return;
        const i = links.indexOf(document.activeElement as HTMLAnchorElement);
        const next = e.key === "j" ? Math.min(i + 1, links.length - 1) : Math.max(i < 0 ? 0 : i - 1, 0);
        links[next].focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [chips]);

  return (
    <>
      <div className="flex items-baseline justify-between gap-4 pt-9 sm:pt-12">
        <div>
          <h1 className="text-[30px] font-semibold leading-tight tracking-tight">Writing</h1>
          <p className="text-muted" aria-live="polite">
            {visible.length} {visible.length === 1 ? "post" : "posts"}
          </p>
        </div>
      </div>

      {posts.length === 0 ? (
        <p className="py-16 text-center text-muted">Nothing here yet. The first post is on its way.</p>
      ) : (
        <>
          <ShortcutSectionRegistration section={listShortcuts} />
          <div className="relative mt-5">
            <input
              ref={search}
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search posts"
              aria-label="Search posts"
              autoComplete="off"
              className={`${inputClass} w-full sm:pr-11`}
            />
            <Kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 max-sm:hidden pointer-coarse:hidden">/</Kbd>
          </div>

          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter posts">
            {chips.map((c, i) => (
              <a
                key={c.key}
                href={`#${c.key}`}
                aria-current={c === active ? "true" : undefined}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-0.5 text-[13px] text-muted no-underline hover:border-muted hover:text-fg aria-[current=true]:border-fg aria-[current=true]:bg-fg aria-[current=true]:text-bg"
              >
                {c.label}
                {i < 9 && (
                  <span className="font-mono text-[10px] opacity-60 max-sm:hidden pointer-coarse:hidden">{i + 1}</span>
                )}
              </a>
            ))}
          </div>

          <div ref={list} className="mt-2">
            {byYear.map(([year, items]) => (
              <section key={year}>
                <h2 className="mb-1 mt-8 flex items-center gap-3 font-mono text-xs font-normal tracking-wider text-muted after:h-px after:flex-1 after:bg-border">
                  {year}
                </h2>
                <ul>
                  {items.map((p) => (
                    <PostRow key={p.slug} post={p} />
                  ))}
                </ul>
              </section>
            ))}
            {visible.length === 0 && <p className="py-10 text-center text-muted">Nothing matches. Try a different tag or search.</p>}
          </div>
          <p className="mt-3.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted max-sm:hidden pointer-coarse:hidden">
            Press <Kbd>?</Kbd> for shortcuts · <Kbd>J</Kbd> <Kbd>K</Kbd> to move · <Kbd>/</Kbd> to search
          </p>
        </>
      )}
    </>
  );
}

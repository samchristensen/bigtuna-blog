"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Post } from "@/content/types";
import { paginate, parsePage } from "@/lib/paginate";
import { Kbd } from "./kbd";
import { PostRow } from "./post-row";
import { isTyping } from "./is-typing";
import { inputClass } from "./ui-classes";

type Chip = { key: string; label: string; match: (p: Post) => boolean };

const SORTS = {
  newest: { label: "Newest", compare: (a: Post, b: Post) => b.date.localeCompare(a.date) },
  oldest: { label: "Oldest", compare: (a: Post, b: Post) => a.date.localeCompare(b.date) },
  quick: { label: "Quickest read", compare: (a: Post, b: Post) => a.minutes - b.minutes || b.date.localeCompare(a.date) },
} as const;
type Sort = keyof typeof SORTS;

const subscribeHash = (cb: () => void) => {
  addEventListener("hashchange", cb);
  return () => removeEventListener("hashchange", cb);
};
const getHash = () => location.hash.slice(1);
const getServerHash = () => "";

/**
 * The list's address: `?page=` for the page (so a refresh or a shared link stays put; page 1 has
 * none) and the hash for the filter chip. The history calls below go through Next's router, so
 * useSearchParams follows them; the hash store needs its event fired by hand.
 */
const listUrl = (page: number, hash: string) => `/${page > 1 ? `?page=${page}` : ""}${hash ? `#${hash}` : ""}`;
function setUrl(url: string, mode: "push" | "replace") {
  if (mode === "push") history.pushState(null, "", url);
  else history.replaceState(null, "", url);
  dispatchEvent(new HashChangeEvent("hashchange"));
}
/** A new search, filter or sort starts again from page 1. */
function backToFirstPage() {
  if (new URLSearchParams(location.search).has("page")) setUrl(listUrl(1, location.hash.slice(1)), "replace");
}
const pickChip = (key: string) => setUrl(listUrl(1, key), "push");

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

/** The writing list on the home page. `posts` come newest first (listVisiblePosts); the first is marked Latest. */
export function WritingList({ posts }: { posts: Post[] }) {
  const chips = useMemo(() => buildChips(posts), [posts]);
  const hash = useSyncExternalStore(subscribeHash, getHash, getServerHash);
  const requestedPage = parsePage(useSearchParams().get("page"));
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // The hash is a chip key (`#projects`, `#tag-rust`), so a tag named like a built-in chip stays distinct.
  // A bare `#rust` (links shared before tags were prefixed) still finds the tag.
  const active = chips.find((c) => c.key === hash) ?? chips.find((c) => c.key === `tag-${hash}`) ?? chips[0];

  const filtered = active.key !== "all" || q.trim() !== "";

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return posts
      .filter(
        (p) =>
          active.match(p) &&
          (!term || `${p.title} ${p.description} ${p.tags.join(" ")}`.toLowerCase().includes(term)),
      )
      .sort(SORTS[sort].compare);
  }, [posts, active, q, sort]);

  const { items: shown, page, pages } = paginate(visible, requestedPage);

  const changeQuery = (value: string) => {
    setQ(value);
    backToFirstPage();
  };
  const goToPage = (n: number) => {
    setUrl(listUrl(n, location.hash.slice(1)), "push");
    document.getElementById("posts")?.scrollIntoView();
  };

  // Date sorts group by year; sorting by reading time is one flat list.
  const groups = useMemo(() => {
    if (sort === "quick") return [["", shown] as const];
    const byYear = new Map<string, Post[]>();
    for (const p of shown) {
      const y = p.date.slice(0, 4);
      byYear.set(y, [...(byYear.get(y) ?? []), p]);
    }
    return [...byYear.entries()];
  }, [shown, sort]);

  // Arriving from a tag link (`/#tag-rust` on a post) lands on the list, not the top of the home page.
  useEffect(() => {
    if (chips.some((c) => c.key !== "all" && c.key === location.hash.slice(1))) {
      document.getElementById("posts")?.scrollIntoView();
    }
  }, [chips]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && e.target === search.current) {
        setQ("");
        backToFirstPage();
        search.current?.blur();
        return;
      }
      if (isTyping(e.target) || document.querySelector("dialog[open]")) return;
      if (/^[1-9]$/.test(e.key)) {
        const chip = chips[Number(e.key) - 1];
        if (chip) pickChip(chip.key);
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
    <section id="posts" aria-label="Posts" className="scroll-mt-6">
      {posts.length === 0 ? (
        <p className="py-6 text-muted">Nothing here yet. The first post is on its way.</p>
      ) : (
        <>
          <div className="flex gap-2">
            <input
              ref={search}
              type="search"
              value={q}
              onChange={(e) => changeQuery(e.target.value)}
              placeholder={`Search ${posts.length} ${posts.length === 1 ? "post" : "posts"}`}
              aria-label="Search posts"
              autoComplete="off"
              className={`${inputClass} min-w-0 flex-1`}
            />
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as Sort);
                backToFirstPage();
              }}
              aria-label="Sort posts"
              className={`${inputClass} cursor-pointer pr-2 text-muted`}
            >
              {Object.entries(SORTS).map(([key, { label }]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter posts">
              {chips.map((c, i) => (
                <a
                  key={c.key}
                  href={listUrl(1, c.key)}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab or window
                    e.preventDefault();
                    pickChip(c.key);
                  }}
                  aria-current={c === active ? "true" : undefined}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-0.5 text-[13px] text-muted no-underline transition-colors hover:border-muted hover:text-fg aria-[current=true]:border-accent aria-[current=true]:bg-accent aria-[current=true]:font-medium aria-[current=true]:text-bg"
                >
                  {c.label}
                  {i < 9 && (
                    <span className="font-mono text-[10px] opacity-60 max-sm:hidden pointer-coarse:hidden">{i + 1}</span>
                  )}
                </a>
              ))}
            </div>
          </div>

          {/* Only while a filter or search narrows the list: how many match, and a way back to everything. */}
          <p className={filtered ? "mt-6 flex items-baseline gap-3 font-mono text-[12px] text-muted" : "sr-only"} aria-live="polite">
            <span>
              {visible.length} {visible.length === 1 ? "post" : "posts"}
            </span>
            {filtered && (
              <button
                type="button"
                onClick={() => {
                  setQ("");
                  setUrl(listUrl(1, ""), "replace");
                }}
                className="cursor-pointer underline decoration-border underline-offset-4 hover:text-fg hover:decoration-accent"
              >
                Show all
              </button>
            )}
          </p>

          <div ref={list} className="mt-4">
            {groups.map(([year, items]) => (
              <section key={year || "all"}>
                {year ? (
                  <h3 className="mb-3 mt-8 flex items-center gap-3 font-mono text-[12px] font-normal tracking-wider text-muted after:h-px after:flex-1 after:bg-border">
                    {year}
                  </h3>
                ) : (
                  <div className="mt-8" />
                )}
                <ul className="space-y-1.5">
                  {items.map((p) => (
                    <PostRow key={p.slug} post={p} latest={p.slug === posts[0].slug} />
                  ))}
                </ul>
              </section>
            ))}
            {visible.length === 0 && <p className="py-10 text-center text-muted">Nothing matches. Try a different tag or search.</p>}
          </div>

          {pages > 1 && (
            <nav aria-label="Pages" className="mt-8 grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-t border-border pt-5 text-[14px]">
              <PageLink page={page - 1} hash={hash} disabled={page === 1} onGo={goToPage}>
                ← {sort === "newest" ? "Newer" : "Previous"}
              </PageLink>
              <span className="font-mono text-[12px] text-muted">
                Page {page} of {pages}
              </span>
              <PageLink page={page + 1} hash={hash} disabled={page === pages} onGo={goToPage} className="justify-self-end">
                {sort === "newest" ? "Older" : "Next"} →
              </PageLink>
            </nav>
          )}
          <p className="mt-3.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted max-sm:hidden pointer-coarse:hidden">
            <Kbd>J</Kbd> <Kbd>K</Kbd> to move · <Kbd>1</Kbd>–<Kbd>9</Kbd> to filter
          </p>
        </>
      )}
    </section>
  );
}

/**
 * A real link (works without JavaScript, and `?page=` survives a refresh) that, with JavaScript,
 * changes page in place. At either end it stays in the grid as plain, dimmed text.
 */
function PageLink({
  page,
  hash,
  disabled,
  onGo,
  className = "",
  children,
}: {
  page: number;
  hash: string;
  disabled: boolean;
  onGo: (page: number) => void;
  className?: string;
  children: React.ReactNode;
}) {
  if (disabled) return <span className={`text-muted opacity-50 ${className}`}>{children}</span>;
  return (
    <a
      href={listUrl(page, hash)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab or window
        e.preventDefault();
        onGo(page);
      }}
      className={`font-medium no-underline transition-colors hover:text-accent ${className}`}
    >
      {children}
    </a>
  );
}

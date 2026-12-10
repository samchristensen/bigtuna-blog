import Link from "next/link";
import type { Post } from "@/content/types";
import { formatDay } from "@/lib/format";
import { Mark } from "./mark";

export function Badge({ children, variant = "default" }: { children: React.ReactNode; variant?: "default" | "accent" }) {
  return (
    <span
      className={
        variant === "accent"
          ? "whitespace-nowrap rounded-[5px] border border-accent/40 bg-accent-soft px-[7px] py-0.5 font-mono text-[11px] uppercase tracking-wide text-accent"
          : "whitespace-nowrap rounded-[5px] border border-border px-[7px] py-0.5 font-mono text-[11px] uppercase tracking-wide text-muted"
      }
    >
      {children}
    </span>
  );
}

function postBadge(post: Post) {
  if (post.visibility === "private") return <Badge>Private</Badge>;
  return post.project ? <Badge variant="accent">Project</Badge> : post.tags[0] ? <Badge>{post.tags[0]}</Badge> : null;
}

const rowClass =
  "swim-trigger group -mx-3 grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-1 rounded-xl px-3 py-3.5 no-underline transition-colors hover:bg-surface focus-visible:bg-surface sm:grid-cols-[6.5rem_1fr_auto]";

const titleClass =
  "font-display text-[18px] font-semibold leading-snug tracking-[-0.015em] transition-colors group-hover:text-accent";

/**
 * A little fish swims up after the title of the row under the pointer. It is zero-width so it never
 * changes where the title wraps; the column gap leaves it room before the badge.
 */
function RowFish() {
  return (
    <span aria-hidden className="inline-block w-0 whitespace-nowrap max-sm:hidden">
      <Mark
        size={16}
        variant="glyph"
        className="swim ml-1.5 inline-block -translate-y-px align-middle text-accent opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      />
    </span>
  );
}

/**
 * A row of the writing list (home page): date, title, badge, description and reading time.
 * `latest` marks the newest post: a green tint and a "Latest" label under its date.
 */
export function PostRow({ post, latest = false }: { post: Post; latest?: boolean }) {
  return (
    <li data-post>
      <Link
        href={`/writing/${post.slug}`}
        className={latest ? `${rowClass} bg-accent-soft hover:bg-accent-soft focus-visible:bg-accent-soft` : rowClass}
      >
        <span className="col-span-2 flex items-baseline gap-2 font-mono text-[13px] text-muted sm:col-span-1 sm:row-span-2 sm:flex-col sm:gap-0.5">
          <time dateTime={post.date}>{formatDay(post.date)}</time>
          {latest && <span className="text-[11px] uppercase tracking-wider text-accent">Latest</span>}
        </span>
        <span className={titleClass}>
          {post.title}
          <RowFish />
        </span>
        {postBadge(post)}
        <span className="col-span-2 text-[15px] leading-normal text-muted sm:col-start-2 sm:col-end-4">
          {post.description} <span className="whitespace-nowrap font-mono text-[12px]">· {post.minutes} min</span>
        </span>
      </Link>
    </li>
  );
}

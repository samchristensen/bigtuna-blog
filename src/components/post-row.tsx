import Link from "next/link";
import type { Post } from "@/content/types";
import { formatDate, formatDay } from "@/lib/format";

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
  "-mx-3 grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1 rounded-[10px] px-3 py-3.5 no-underline hover:bg-surface focus-visible:bg-surface sm:grid-cols-[7rem_1fr_auto]";

/** Compact row: date, title, badge. Used for "Fresh off the press". */
export function PostRowCompact({ post, className }: { post: Post; className?: string }) {
  return (
    <li className={className}>
      <Link href={`/writing/${post.slug}`} className={rowClass}>
        <time dateTime={post.date} className="col-span-2 font-mono text-[13px] text-muted sm:col-span-1">
          {formatDate(post.date)}
        </time>
        <span className="font-medium">{post.title}</span>
        {postBadge(post)}
      </Link>
    </li>
  );
}

/** Full row with description and reading time. Used on the writing list. */
export function PostRow({ post }: { post: Post }) {
  return (
    <li data-post>
      <Link href={`/writing/${post.slug}`} className={rowClass}>
        <time dateTime={post.date} className="col-span-2 font-mono text-[13px] text-muted sm:col-span-1">
          {formatDay(post.date)}
        </time>
        <span className="font-medium">{post.title}</span>
        {postBadge(post)}
        <span className="col-span-2 text-[14.5px] leading-normal text-muted sm:col-start-2 sm:col-end-4">
          {post.description} <span className="text-[13px]">· {post.minutes} min</span>
        </span>
      </Link>
    </li>
  );
}

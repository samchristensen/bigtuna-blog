import Link from "next/link";
import type { Viewer } from "@/lib/session";
import { formatDate } from "@/lib/format";
import { listVisiblePosts } from "@/lib/posts";
import { relatedPosts } from "@/lib/related";

/**
 * "Keep reading" under a post, kept quiet: three titles, the ones sharing its tags first, then the
 * newest. Built from listVisiblePosts, so a reader only sees posts they may read. Series parts are
 * left out (`exclude`): the series box lists those.
 */
export async function KeepReading({ post, viewer, exclude }: { post: { slug: string; tags: string[] }; viewer: Viewer | null; exclude: string[] }) {
  const next = relatedPosts(post, await listVisiblePosts(viewer), 3, exclude);
  if (next.length === 0) return null;
  return (
    <nav aria-labelledby="keep-reading" className="mt-14 border-t border-border pt-6">
      <h2 id="keep-reading" className="font-mono text-[12px] font-normal uppercase tracking-wider text-muted">
        Keep reading
      </h2>
      <ul className="mt-2">
        {next.map((p) => (
          <li key={p.slug}>
            <Link
              href={`/writing/${p.slug}`}
              className="group flex items-baseline justify-between gap-4 py-1.5 no-underline"
            >
              <span className="font-medium transition-colors group-hover:text-accent">{p.title}</span>
              <time dateTime={p.date} className="shrink-0 font-mono text-[12px] text-muted max-sm:hidden">
                {formatDate(p.date)}
              </time>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

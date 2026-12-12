import Link from "next/link";
import { WHY_POST_SLUG } from "@/content/site";

/** A quiet end to a published post: its tags, and a pointer to the first post, which says why I write. */
export function PostFooter({ slug, tags }: { slug: string; tags: string[] }) {
  const showWhy = slug !== WHY_POST_SLUG;
  if (tags.length === 0 && !showWhy) return null;
  return (
    <footer className="mt-10 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-border pt-4 font-mono text-[12px] text-muted">
      {tags.length > 0 && (
        <ul aria-label="Tags" className="flex flex-wrap gap-x-3 gap-y-1">
          {tags.map((t) => (
            <li key={t}>
              <Link href={`/#tag-${t}`} className="no-underline hover:text-accent">
                #{t}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {showWhy && (
        <Link href={`/writing/${WHY_POST_SLUG}`} className="ml-auto no-underline hover:text-accent">
          Why I write →
        </Link>
      )}
    </footer>
  );
}

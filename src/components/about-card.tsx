import Link from "next/link";
import { isEmptyDoc } from "@/lib/editor/schema";
import { getSiteContent } from "@/lib/site-content";
import { Mark } from "./mark";
import { PostContent } from "./post-content/post-content";

/**
 * The card that links to About, under the home intro: a heading ("Want to know who's behind the
 * tuna?") and a sentence or two, both edited at /admin/site ("About card"). The text is clamped to
 * two lines; the full story is on About.
 */
export async function AboutCard({ className = "" }: { className?: string }) {
  const { homeMore, aboutCardTitle } = await getSiteContent();
  // The heading's link stretches over the whole card (`after:inset-0`), so the card is one big target
  // without wrapping the teaser text, which may hold links of its own, in another link.
  return (
    <div
      className={`swim-trigger group relative flex items-center gap-4 rounded-2xl border border-dashed border-border p-4 transition-colors hover:border-accent/60 hover:bg-surface sm:p-5 ${className}`}
    >
      {/* The ring keeps the charcoal seal visible on the dark theme's charcoal background. */}
      <Mark size={48} className="shrink-0 rounded-[10px] ring-1 ring-border" />
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-[18px] font-bold leading-tight tracking-[-0.02em]">
          <Link
            href="/about"
            className="no-underline transition-colors after:absolute after:inset-0 after:rounded-2xl group-hover:text-accent"
          >
            {aboutCardTitle}
          </Link>
        </h2>
        {!isEmptyDoc(homeMore) && (
          <div className="mt-1 line-clamp-2 text-[15px] leading-snug text-muted">
            <PostContent doc={homeMore} className="post-content-intro [&_p]:mb-0 [&_p]:inline [&_p+p]:before:content-['_']" />
          </div>
        )}
      </div>
      <span aria-hidden className="shrink-0 text-[20px] text-muted transition-transform group-hover:translate-x-1 group-hover:text-accent">
        →
      </span>
    </div>
  );
}

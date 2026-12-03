import Link from "next/link";
import { Suspense } from "react";
import { PostContent } from "@/components/post-content/post-content";
import { PostRowCompact } from "@/components/post-row";
import { Tile } from "@/components/tile";
import type { Post } from "@/content/types";
import { isEmptyDoc } from "@/lib/editor/schema";
import { listVisiblePosts } from "@/lib/posts";
import { getViewer } from "@/lib/session";
import { getSiteContent } from "@/lib/site-content";

export default function Home() {
  return (
    <>
      <section className="pt-6 sm:pt-8">
        <div className="mb-3 flex items-center gap-4">
          <div className="size-12 shrink-0 rounded-full bg-linear-to-br from-accent to-accent/60" role="img" aria-label="Sam" />
          <h1 className="text-[30px] font-semibold leading-tight tracking-tight">Hey, I&apos;m Sam.</h1>
        </div>
        <Suspense fallback={<div className="h-28" aria-busy="true" />}>
          <Intro />
        </Suspense>
      </section>

      <Suspense fallback={<Tiles posts={null} />}>
        <Feed />
      </Suspense>
    </>
  );
}

/** The copy under the greeting, edited at /admin/site. Empty parts are left out. */
async function Intro() {
  const { homeIntro, homeMore } = await getSiteContent();
  return (
    <>
      {!isEmptyDoc(homeIntro) && <PostContent doc={homeIntro} className="post-content-intro mb-3" />}
      {!isEmptyDoc(homeMore) && (
        <details className="group">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-[15px] text-muted hover:text-accent">
            More about me
            <span aria-hidden className="group-open:hidden">＋</span>
            <span aria-hidden className="hidden group-open:inline">－</span>
          </summary>
          <div className="pb-4 pt-3.5">
            <PostContent doc={homeMore} className="post-content-intro" />
          </div>
        </details>
      )}
    </>
  );
}

async function Feed() {
  const posts = await listVisiblePosts(await getViewer());
  const recent = posts.slice(0, 3);
  return (
    <>
      <Tiles posts={posts} />
      {recent.length > 0 && (
        <section className="mt-6">
          <div className="mb-1.5 flex justify-between font-mono text-xs uppercase tracking-wider text-muted">
            <h2 className="font-normal">Fresh off the press</h2>
            <Link href="/writing" className="normal-case tracking-normal underline decoration-border underline-offset-4 hover:decoration-accent">
              All writing →
            </Link>
          </div>
          <ul>
            {/* Laptops keep the page to one screen: the last row drops out when the window is short. */}
            {recent.map((p, i) => (
              <PostRowCompact key={p.slug} post={p} className={i === 2 ? "[@media(min-width:640px)_and_(max-height:720px)]:hidden" : undefined} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** `posts === null` means still loading: the count stays blank. */
function Tiles({ posts }: { posts: Post[] | null }) {
  return (
    <>
      <nav aria-label="Sections" className="mt-5">
        <Tile
          href="/writing"
          path="~/writing"
          name="Writing"
          description="Essays, notes, projects, and rants. Engineering and otherwise."
          peek={posts?.[0] ? `Latest: ${posts[0].title}` : undefined}
          count={
            posts === null
              ? "\u00a0"
              : posts.length
                ? `${posts.length} ${posts.length === 1 ? "post" : "posts"}`
                : "first post coming soon"
          }
        />
      </nav>
    </>
  );
}

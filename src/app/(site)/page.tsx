import Link from "next/link";
import { Suspense } from "react";
import { Mark } from "@/components/mark";
import { PostContent } from "@/components/post-content/post-content";
import { PostRowCompact } from "@/components/post-row";
import { isEmptyDoc } from "@/lib/editor/schema";
import { listVisiblePosts } from "@/lib/posts";
import { getViewer } from "@/lib/session";
import { getSiteContent } from "@/lib/site-content";

export default function Home() {
  return (
    <>
      <section className="pt-6 sm:pt-8">
        <div className="mb-3 flex items-center gap-4">
          <span role="img" aria-label="Sam" className="shrink-0">
            <Mark size={48} />
          </span>
          <h1 className="text-[30px] font-semibold leading-tight tracking-tight">Hey, I&apos;m Sam.</h1>
        </div>
        <Suspense fallback={<div className="h-28" aria-busy="true" />}>
          <Intro />
        </Suspense>
      </section>

      <Suspense fallback={<div className="mt-6 h-40" aria-busy="true" />}>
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
    <section className="mt-8">
      <div className="mb-1.5 flex justify-between font-mono text-xs uppercase tracking-wider text-muted">
        <h2 className="font-normal">Fresh off the press</h2>
        <Link href="/writing" className="normal-case tracking-normal underline decoration-border underline-offset-4 hover:decoration-accent">
          All writing →
        </Link>
      </div>
      {recent.length > 0 ? (
        <ul>
          {/* Laptops keep the page to one screen: the last row drops out when the window is short. */}
          {recent.map((p, i) => (
            <PostRowCompact key={p.slug} post={p} className={i === 2 ? "[@media(min-width:640px)_and_(max-height:640px)]:hidden" : undefined} />
          ))}
        </ul>
      ) : (
        <p className="py-3.5 text-muted">First post coming soon.</p>
      )}
    </section>
  );
}

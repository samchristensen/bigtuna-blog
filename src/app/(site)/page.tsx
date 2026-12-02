import Link from "next/link";
import { Suspense } from "react";
import { Kbd } from "@/components/shortcuts";
import { PostRowCompact } from "@/components/post-row";
import { Tile } from "@/components/tile";
import type { Post } from "@/content/types";
import { listVisiblePosts } from "@/lib/posts";
import { getViewer } from "@/lib/session";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function Home() {
  return (
    <>
      <section className="pt-10 sm:pt-14">
        <div className="mb-5 size-14 rounded-full bg-linear-to-br from-amber-500 to-orange-700" role="img" aria-label="Sam" />
        <h1 className="mb-2 text-[30px] font-semibold leading-tight tracking-tight">Hey, I&apos;m Sam.</h1>
        <p className="mb-3">
          I&apos;m a software engineer who builds things and writes about them. This is my corner of the internet:
          projects, half-formed ideas, and whatever else I care about, sports included.
        </p>
        <details className="group">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-[15px] text-muted hover:text-accent">
            More about me
            <span aria-hidden className="group-open:hidden">＋</span>
            <span aria-hidden className="hidden group-open:inline">－</span>
          </summary>
          <div className="pt-3.5">
            <p className="mb-4">
              I grew up as <b>bigtuna</b> on every gamertag I ever made, a nod to <i>The Office</i>. It stuck, and now
              it&apos;s the front door.
            </p>
            <p className="mb-4">
              I write software for a living and build side projects for fun, mostly small tools I wish existed. Weekends
              are for sports.
            </p>
            <p className="mb-4">
              Some posts here are private, written for friends and family. If you got an invite, sign in and they&apos;ll
              show up in the feed.
            </p>
          </div>
        </details>
        <div className="mt-6 rounded-[10px] border border-dashed border-border px-4 py-3.5 text-sm text-muted">
          <b className="font-medium text-fg">Right now:</b> building this site from scratch.
        </div>
      </section>

      <Suspense fallback={<Tiles posts={null} />}>
        <Feed />
      </Suspense>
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
        <section className="mt-12">
          <div className="mb-1.5 flex justify-between font-mono text-xs uppercase tracking-wider text-muted">
            <h2 className="font-normal">Fresh off the press</h2>
            <Link href="/writing" className="normal-case tracking-normal underline decoration-border underline-offset-4 hover:decoration-accent">
              All writing →
            </Link>
          </div>
          <ul>
            {recent.map((p) => (
              <PostRowCompact key={p.slug} post={p} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** `posts === null` means still loading: counts stay blank. */
function Tiles({ posts }: { posts: Post[] | null }) {
  const projects = posts?.filter((p) => p.project) ?? [];
  return (
    <>
      <nav aria-label="Sections" className="mt-10 grid gap-3 sm:grid-cols-2">
        <Tile
          href="/writing"
          shortcut="W"
          path="~/writing"
          name="Writing"
          description="Essays, notes, and rants. Engineering and otherwise."
          peek={posts?.[0] ? `Latest: ${posts[0].title}` : undefined}
          count={posts === null ? "\u00a0" : posts.length ? plural(posts.length, "post") : "first post coming soon"}
        />
        <Tile
          href="/writing#projects"
          shortcut="P"
          path="~/projects"
          name="Projects"
          description="Things I built. Each one has a write-up."
          peek={projects[0] ? `Latest: ${projects[0].title}` : undefined}
          count={posts === null ? "\u00a0" : projects.length ? `${projects.length} shipped` : "first project coming soon"}
        />
      </nav>
      <p className="mt-3.5 flex items-center gap-1.5 text-[13px] text-muted max-sm:hidden pointer-coarse:hidden">
        Press <Kbd>?</Kbd> for all shortcuts, or just hit a key.
      </p>
    </>
  );
}

import { Suspense } from "react";
import { AboutCard } from "@/components/about-card";
import { PostContent } from "@/components/post-content/post-content";
import { UseWithAi } from "@/components/use-with-ai";
import { WritingList } from "@/components/writing-list";
import { isEmptyDoc } from "@/lib/editor/schema";
import { listVisiblePosts } from "@/lib/posts";
import { getViewer } from "@/lib/session";
import { getSiteContent } from "@/lib/site-content";
import { siteOrigin } from "@/lib/site-url";

/**
 * Home is also the writing list (/writing redirects here): a short hello, the way to About, the
 * "read along with your AI" line (MCP setup), then every post with search, tag filters and sorting.
 */
export default function Home() {
  return (
    <>
      <section className="pt-10 sm:pt-14">
        <Suspense fallback={<div className="h-72" aria-busy="true" />}>
          <Hello />
          <AboutCard className="mt-6" />
        </Suspense>
        <UseWithAi origin={siteOrigin()} className="mt-4" />
      </section>

      <Suspense fallback={<div className="mt-10 h-96" aria-busy="true" />}>
        <Posts />
      </Suspense>
    </>
  );
}

/** A word with a hand-drawn accent underline, drawn once when the page loads. */
function Scribbled({ children }: { children: React.ReactNode }) {
  return (
    <span className="relative whitespace-nowrap">
      {children}
      <svg
        aria-hidden="true"
        viewBox="0 0 120 14"
        preserveAspectRatio="none"
        className="scribble absolute -bottom-[0.14em] left-[-4%] h-[0.24em] w-[108%] text-accent"
      >
        <path
          d="M3 9.5 C 25 4, 52 3.5, 70 5.5 S 104 9, 117 4"
          pathLength={1}
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

const headingClass = "mb-4 font-display text-[44px] font-extrabold leading-[1.02] tracking-[-0.04em] sm:text-[58px]";

/**
 * The greeting and the line or two under it, both edited at /admin/site. The greeting's last word
 * (trailing punctuation aside) gets the hand-drawn underline: "Hey, I'm Sam." underlines "Sam".
 */
async function Hello() {
  const { greeting, homeIntro } = await getSiteContent();
  const [, before, word, after] = /^(.*?)(\S+?)([.!?…,]*)$/.exec(greeting.trim()) ?? [];
  return (
    <>
      {/* Labelled: the underline's SVG makes Chrome read "Sam ." with a stray space. */}
      <h1 aria-label={greeting} className={headingClass}>
        {word ? (
          <>
            {before}
            <Scribbled>{word}</Scribbled>
            {after}
          </>
        ) : (
          greeting
        )}
      </h1>
      {!isEmptyDoc(homeIntro) && (
        <PostContent doc={homeIntro} className="post-content-intro max-w-[60ch] text-[18px] leading-relaxed text-muted" />
      )}
    </>
  );
}

/** Every post the viewer may read, newest first (the newest is marked Latest in the list). */
async function Posts() {
  return (
    <div className="mt-10">
      <WritingList posts={await listVisiblePosts(await getViewer())} />
    </div>
  );
}

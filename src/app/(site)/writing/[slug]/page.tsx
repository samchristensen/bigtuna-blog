import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Comments } from "@/components/comments";
import { InviteGate } from "@/components/invite-gate";
import { KeepReading } from "@/components/keep-reading";
import { PostContent } from "@/components/post-content/post-content";
import { PostFooter } from "@/components/post-footer";
import { Badge } from "@/components/post-row";
import { ProjectCard } from "@/components/project-card";
import { SeriesBox } from "@/components/series-box";
import { ViewBeacon } from "@/components/view-beacon";
import { feedAlternates } from "@/content/site";
import { isLive } from "@/lib/access";
import { formatDate } from "@/lib/format";
import { getPostBySlug } from "@/lib/posts";
import { getViewer } from "@/lib/session";
import { siteOrigin } from "@/lib/site-url";

export async function generateMetadata({ params }: PageProps<"/writing/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  // Metadata is computed for anonymous viewers, so private posts never leak a title or description.
  const post = await getPostBySlug(slug, null);
  if (!post) return { title: "Post", robots: { index: false } };
  return {
    title: post.title,
    description: post.description || undefined,
    // Only public posts reach this line (metadata is computed for anonymous viewers), so the Markdown link leaks nothing.
    alternates: { canonical: `/writing/${post.slug}`, types: { ...feedAlternates, "text/markdown": `/writing/${post.slug}.md` } },
    openGraph: { type: "article", title: post.title, description: post.description || undefined, publishedTime: post.date, url: `/writing/${post.slug}` },
    twitter: { card: "summary_large_image", title: post.title, description: post.description || undefined },
  };
}

export default function PostPage({ params }: PageProps<"/writing/[slug]">) {
  return (
    // The fallback is a viewport tall so the footer starts below the fold and the streamed post does not shift it (CLS).
    <Suspense fallback={<div className="min-h-dvh pt-14 text-muted">Loading…</div>}>
      <PostView params={params} />
    </Suspense>
  );
}

async function PostView({ params }: { params: PageProps<"/writing/[slug]">["params"] }) {
  const { slug } = await params;
  const viewer = await getViewer();
  const post = await getPostBySlug(slug, viewer);
  // Same screen for "private" and "does not exist" so a private post is never confirmed to exist.
  if (!post) return <InviteGate viewerEmail={viewer?.email ?? null} callbackURL={`/writing/${slug}`} />;

  const live = isLive(post);
  const banner =
    post.status === "draft"
      ? "Draft: only you can see this."
      : !live && post.publishAt
        ? `Scheduled for ${post.publishAt.toUTCString().replace(" GMT", " UTC")}: only you can see this until then.`
        : post.visibility === "private"
        ? viewer?.isOwner
          ? "Private: only you and the readers you invited can see this."
          : "Shared with you privately."
        : null;

  const isPublic = live && post.visibility === "public";
  const eyebrow = [post.project && "Project", post.series && `Series: ${post.series.title} (${post.series.index + 1}/${post.series.parts.length})`].filter(Boolean).join(" · ");

  return (
    <article>
      {isPublic && (
        <script
          type="application/ld+json"
          // `<` is escaped so post text can never close the script tag.
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Article",
              headline: post.title,
              description: post.description || undefined,
              datePublished: post.date,
              url: `${siteOrigin()}/writing/${post.slug}`,
              author: { "@type": "Person", name: "Sam", url: siteOrigin() },
            }).replace(/</g, "\\u003c"),
          }}
        />
      )}
      {banner && (
        <div className="mt-6 rounded-[10px] border border-dashed border-accent/50 bg-accent-soft px-4 py-2.5 text-sm">{banner}</div>
      )}
      <header className="pb-2 pt-12 sm:pt-14">
        {eyebrow && <p className="mb-2.5 font-mono text-xs uppercase tracking-wider text-muted">{eyebrow}</p>}
        <h1 className="text-[36px] font-extrabold leading-[1.08] tracking-[-0.035em] text-balance sm:text-[46px]">{post.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 font-mono text-[13px] text-muted">
          {/* Most readers land on a post first, so it says whose it is, and the name leads to About. */}
          <Link href="/about" className="text-fg no-underline hover:text-accent">
            Sam
          </Link>
          <span aria-hidden>·</span>
          <time dateTime={post.date}>{formatDate(post.date)}</time>
          <span aria-hidden>·</span>
          <span>{post.minutes} min read</span>
          {post.tags.map((t) => (
            <Link key={t} href={`/#tag-${t}`} className="no-underline">
              <Badge>{t}</Badge>
            </Link>
          ))}
          {viewer?.isOwner && (
            <>
              <Link href={`/admin/posts/${post.id}`} className="text-accent no-underline hover:text-fg">
                Edit
              </Link>
              <Link href={`/admin/stats/${post.id}`} className="text-accent no-underline hover:text-fg">
                View statistics
              </Link>
            </>
          )}
        </div>
      </header>
      {post.project && <ProjectCard project={post.project} />}
      {post.project?.cover && (
        // eslint-disable-next-line @next/next/no-img-element -- same-origin gated upload; no dimensions stored yet
        <img src={post.project.cover} alt="" className="mb-2 aspect-video w-full rounded-xl border border-border object-cover" />
      )}
      <div className="mt-8">
        <PostContent doc={post.content} />
        {live && <ViewBeacon slug={post.slug} />}
      </div>
      {live && <PostFooter slug={post.slug} tags={post.tags} />}
      {post.series && <SeriesBox series={post.series} />}
      <Suspense fallback={<div className="mt-14 h-32" aria-busy="true" />}>
        <KeepReading post={post} viewer={viewer} exclude={post.series?.parts.map((p) => p.slug) ?? []} />
      </Suspense>
      <Suspense fallback={<p className="mt-14 text-sm text-muted">Loading comments…</p>}>
        <Comments slug={post.slug} viewer={viewer} live={live} />
      </Suspense>
    </article>
  );
}

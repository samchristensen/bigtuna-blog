import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PostContent } from "@/components/post-content/post-content";
import { Badge } from "@/components/post-row";
import { formatDate } from "@/lib/format";
import { getPostBySlug } from "@/lib/posts";
import { getViewer } from "@/lib/session";

export async function generateMetadata({ params }: PageProps<"/writing/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPostBySlug(slug, { owner: false });
  if (!post) return { title: "Post" };
  return {
    title: post.title,
    description: post.description || undefined,
    openGraph: { type: "article", title: post.title, description: post.description || undefined, publishedTime: post.date },
  };
}

export default function PostPage({ params }: PageProps<"/writing/[slug]">) {
  return (
    <Suspense fallback={<div className="pt-14 text-muted">Loading…</div>}>
      <PostView params={params} />
    </Suspense>
  );
}

async function PostView({ params }: { params: PageProps<"/writing/[slug]">["params"] }) {
  const { slug } = await params;
  const viewer = await getViewer();
  const post = await getPostBySlug(slug, { owner: !!viewer?.isOwner });
  if (!post) notFound();

  return (
    <article>
      {post.status === "draft" || post.visibility === "private" ? (
        <div className="mt-6 flex items-center justify-between gap-3 rounded-[10px] border border-dashed border-accent/50 bg-accent-soft px-4 py-2.5 text-sm">
          <span>{post.status === "draft" ? "Draft: only you can see this." : "Private: only you can see this."}</span>
        </div>
      ) : null}
      <header className="pb-2 pt-12 sm:pt-14">
        <h1 className="text-[34px] font-semibold leading-tight tracking-tight sm:text-4xl">{post.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-sm text-muted">
          <time dateTime={post.date}>{formatDate(post.date)}</time>
          <span aria-hidden>·</span>
          <span>{post.minutes} min read</span>
          {post.tags.map((t) => (
            <Link key={t} href={`/writing#${t}`} className="no-underline">
              <Badge>{t}</Badge>
            </Link>
          ))}
        </div>
      </header>
      <div className="mt-8">
        <PostContent doc={post.content} />
      </div>
    </article>
  );
}

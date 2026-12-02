import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { getPostById, listTagNames } from "@/lib/posts";
import { requireOwner } from "@/lib/session";
import { EditorShell } from "./editor-shell";

export default function EditPostPage({ params }: PageProps<"/admin/posts/[id]">) {
  return (
    <Suspense fallback={<p className="p-10 text-muted">Loading…</p>}>
      <Editor params={params} />
    </Suspense>
  );
}

async function Editor({ params }: { params: PageProps<"/admin/posts/[id]">["params"] }) {
  await requireOwner();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [post, tagSuggestions] = await Promise.all([getPostById(id), listTagNames()]);
  if (!post) notFound();
  return (
    <EditorShell
      post={{
        id: post.id,
        title: post.title,
        description: post.description,
        slug: post.slug,
        visibility: post.visibility,
        tags: post.tags,
        invites: post.invites,
        content: post.content,
        status: post.status,
        publishedAt: post.publishedAt?.toISOString() ?? null,
      }}
      tagSuggestions={tagSuggestions}
    />
  );
}

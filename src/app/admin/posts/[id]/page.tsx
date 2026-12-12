import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { getPostById, listSeries, listTagNames } from "@/lib/posts";
import { pendingEdits } from "@/lib/revisions";
import { getViewer } from "@/lib/session";
import { writerConfig } from "@/lib/writer-models";
import { EditorShell } from "./editor-shell";

export default function EditPostPage({ params }: PageProps<"/admin/posts/[id]">) {
  return (
    <Suspense fallback={<p className="p-10 text-muted">Loading…</p>}>
      <Editor params={params} />
    </Suspense>
  );
}

async function Editor({ params }: { params: PageProps<"/admin/posts/[id]">["params"] }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  // Signed in but not the owner (a reader holding an editor link): same hand-off as signed out.
  if (!(await getViewer())?.isOwner) redirect(`/api/open-post/${id}`);
  const [post, tagSuggestions, seriesList, pending] = await Promise.all([getPostById(id), listTagNames(), listSeries(), pendingEdits(id)]);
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
        isProject: post.isProject,
        repoUrl: post.repoUrl ?? "",
        liveUrl: post.liveUrl ?? "",
        stack: post.stack,
        coverImage: post.coverImage,
        seriesId: post.seriesId,
        seriesPosition: post.seriesPosition,
        content: post.content,
        status: post.status,
        publishedAt: post.publishedAt?.toISOString() ?? null,
        publishAt: post.publishAt?.toISOString() ?? null,
        version: post.version,
      }}
      tagSuggestions={tagSuggestions}
      seriesList={seriesList}
      pendingEdits={pending}
      writer={writerConfig()}
    />
  );
}

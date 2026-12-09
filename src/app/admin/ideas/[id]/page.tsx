import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { getBrainstorm } from "@/lib/brainstorms";
import { requireOwner } from "@/lib/session";
import { writerConfig } from "@/lib/writer-models";
import { IdeaShell } from "./idea-shell";

export const metadata: Metadata = { title: "Idea" };

export default function IdeaPage({ params }: PageProps<"/admin/ideas/[id]">) {
  return (
    <Suspense fallback={<p className="p-10 text-muted">Loading…</p>}>
      <Idea params={params} />
    </Suspense>
  );
}

async function Idea({ params }: { params: PageProps<"/admin/ideas/[id]">["params"] }) {
  await requireOwner();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const idea = await getBrainstorm(id);
  if (!idea) notFound();
  // Already a draft: the conversation lives in that post's editor now.
  if (idea.postId) redirect(`/admin/posts/${idea.postId}`);
  return <IdeaShell idea={{ id: idea.id, title: idea.title, messages: idea.messages, outline: idea.outline }} writer={writerConfig()} />;
}

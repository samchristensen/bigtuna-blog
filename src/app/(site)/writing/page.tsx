import type { Metadata } from "next";
import { Suspense } from "react";
import { WritingList } from "@/components/writing-list";
import { listPublishedPosts } from "@/lib/posts";

export const metadata: Metadata = { title: "Writing" };

export default function WritingPage() {
  return (
    <Suspense
      fallback={
        <div className="pt-9 sm:pt-12">
          <h1 className="text-[30px] font-semibold leading-tight tracking-tight">Writing</h1>
          <p className="text-muted">&nbsp;</p>
        </div>
      }
    >
      <WritingData />
    </Suspense>
  );
}

async function WritingData() {
  return <WritingList posts={await listPublishedPosts()} />;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { PostContent } from "@/components/post-content/post-content";
import { getSiteContent } from "@/lib/site-content";

export const metadata: Metadata = { title: "About" };

export default function About() {
  return (
    <>
      <h1 className="pt-12 text-[40px] font-extrabold leading-tight tracking-[-0.04em]">About</h1>
      <div className="mt-6">
        <Suspense fallback={<div className="h-48" aria-busy="true" />}>
          <AboutContent />
        </Suspense>
      </div>
    </>
  );
}

/** Edited at /admin/site. */
async function AboutContent() {
  return <PostContent doc={(await getSiteContent()).about} />;
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { requireOwner } from "@/lib/session";
import { getSiteContent } from "@/lib/site-content";
import { Loading, PageHeader } from "../ui";
import { SiteContentForm } from "./site-content-form";

export const metadata: Metadata = { title: "Site" };

export default function AdminSitePage() {
  return (
    <>
      <PageHeader title="Site" description="The words around your posts: the home page greeting and intro, the About card, the About page and the footer line. Changes go live when you save." />
      <div className="max-w-3xl">
        <Suspense fallback={<Loading />}>
          <Form />
        </Suspense>
      </div>
    </>
  );
}

async function Form() {
  await requireOwner();
  return <SiteContentForm initial={await getSiteContent()} />;
}

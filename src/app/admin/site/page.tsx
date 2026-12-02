import type { Metadata } from "next";
import { Suspense } from "react";
import { requireOwner } from "@/lib/session";
import { getSiteContent } from "@/lib/site-content";
import { AdminHeader } from "../admin-header";
import { SiteContentForm } from "./site-content-form";

export const metadata: Metadata = { title: "Site" };

export default function AdminSitePage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 pb-20">
      <AdminHeader current="/admin/site" />
      <main>
        <h1 className="pt-6 text-[26px] font-semibold tracking-tight">Site</h1>
        <p className="mt-2 pb-5 text-muted">The words around your posts: the home page intro and the About page. Changes go live when you save.</p>
        <Suspense fallback={<p className="py-10 text-muted">Loading…</p>}>
          <Form />
        </Suspense>
      </main>
    </div>
  );
}

async function Form() {
  await requireOwner();
  return <SiteContentForm initial={await getSiteContent()} />;
}

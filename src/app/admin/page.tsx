import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/post-row";
import { ThemeToggle } from "@/components/theme-toggle";
import { formatDate } from "@/lib/format";
import { listAllPosts } from "@/lib/posts";
import { requireOwner } from "@/lib/session";
import { createPostAction } from "./actions";
import { SignOutButton } from "@/components/sign-out-button";

export default function AdminHome() {
  return (
    <div className="mx-auto w-full max-w-3xl px-6">
      <header className="flex items-center justify-between py-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight no-underline">
          <i className="inline-block size-[18px] rounded-[50%_50%_50%_4px] bg-accent" aria-hidden />
          bigtuna
          <span className="font-normal text-muted">/ admin</span>
        </Link>
        <div className="flex items-center gap-4">
          <SignOutButton />
          <ThemeToggle />
        </div>
      </header>
      <Suspense fallback={<p className="py-10 text-muted">Loading…</p>}>
        <Posts />
      </Suspense>
    </div>
  );
}

async function Posts() {
  await requireOwner();
  const posts = await listAllPosts();
  return (
    <>
      <div className="flex items-center justify-between pb-4 pt-6">
        <h1 className="text-[26px] font-semibold tracking-tight">Posts</h1>
        <form action={createPostAction}>
          <button type="submit" className="cursor-pointer rounded-lg border border-fg bg-fg px-3.5 py-2 text-sm font-medium text-bg">
            New post
          </button>
        </form>
      </div>
      {posts.length === 0 ? (
        <p className="py-16 text-center text-muted">No posts yet. Write the first one.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {posts.map((p) => (
            <li key={p.id}>
              <Link
                href={`/admin/posts/${p.id}`}
                className="-mx-3 grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-[10px] px-3 py-3.5 no-underline hover:bg-surface"
              >
                <span className="truncate font-medium">{p.title || "Untitled"}</span>
                <span className="flex items-center gap-1.5">
                  {p.visibility === "private" && <Badge>private</Badge>}
                  <Badge variant={p.status === "published" ? "project" : "default"}>{p.status}</Badge>
                </span>
                <span className="col-span-2 flex flex-wrap items-center gap-x-3 text-[13px] text-muted">
                  <span>Updated {formatDate(p.updatedAt.toISOString())}</span>
                  {p.tags.length > 0 && <span className="font-mono">{p.tags.join(" · ")}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

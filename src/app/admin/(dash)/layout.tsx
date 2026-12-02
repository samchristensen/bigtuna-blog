import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { createPostAction } from "../actions";
import { AdminNav } from "./admin-nav";
import { primaryButton } from "./ui";

/**
 * The admin's dashboard shell: a sidebar on wide screens, a top bar with one scrolling row of
 * sections on phones. The post editor is outside this group and keeps its own full-width layout.
 * Pages check the owner themselves (requireOwner); this shell holds no data.
 */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[14.5rem_minmax(0,1fr)]">
      <aside className="border-b border-border bg-surface md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:border-b-0 md:border-r">
        <div className="flex items-center gap-3 px-4 pb-2 pt-3 md:px-5 md:pb-5 md:pt-5">
          <Link href="/admin" className="mr-auto flex items-center gap-2 font-semibold tracking-tight no-underline">
            <i className="inline-block size-[18px] rounded-[50%_50%_50%_4px] bg-accent" aria-hidden />
            bigtuna.dev
            <span className="rounded-[5px] border border-border px-1.5 py-px font-mono text-[10.5px] font-normal uppercase tracking-wide text-muted">admin</span>
          </Link>
          <Link href="/" className="text-sm text-muted no-underline hover:text-fg md:hidden">
            Site ↗
          </Link>
          <span className="md:hidden">
            <ThemeToggle />
          </span>
        </div>
        <form action={createPostAction} className="hidden px-5 md:block">
          <button type="submit" className={`${primaryButton} w-full`}>
            + New post
          </button>
        </form>
        <AdminNav />
        <div className="mt-auto hidden items-center gap-3 border-t border-border px-5 py-4 text-sm md:flex">
          <Link href="/" className="mr-auto text-muted no-underline hover:text-fg">
            View site ↗
          </Link>
          <SignOutButton />
          <ThemeToggle />
        </div>
      </aside>
      <main className="min-w-0 px-4 pb-24 pt-6 sm:px-8 md:pt-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}

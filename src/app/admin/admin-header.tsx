import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";

const pages = [
  { href: "/admin", label: "Posts" },
  { href: "/admin/comments", label: "Comments" },
  { href: "/admin/account", label: "Account" },
] as const;

/** Header for the admin's list pages (the post editor has its own top bar). */
export function AdminHeader({ current }: { current: (typeof pages)[number]["href"] }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-6">
      <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight no-underline">
        <i className="inline-block size-[18px] rounded-[50%_50%_50%_4px] bg-accent" aria-hidden />
        bigtuna
        <span className="font-normal text-muted">/ admin</span>
      </Link>
      <div className="flex items-center gap-4 text-sm">
        <nav aria-label="Admin" className="flex items-center gap-3.5">
          {pages.map((p) => (
            <Link
              key={p.href}
              href={p.href}
              aria-current={p.href === current ? "page" : undefined}
              className="text-muted no-underline hover:text-fg aria-[current=page]:text-fg"
            >
              {p.label}
            </Link>
          ))}
        </nav>
        <SignOutButton />
        <ThemeToggle />
      </div>
    </header>
  );
}

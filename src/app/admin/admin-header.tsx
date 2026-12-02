import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";

const pages = [
  { href: "/admin", label: "Posts" },
  { href: "/admin/site", label: "Site" },
  { href: "/admin/people", label: "People" },
  { href: "/admin/comments", label: "Comments" },
  { href: "/admin/account", label: "Account" },
] as const;

/**
 * Header for the admin's list pages (the post editor has its own top bar). On phones the section
 * links drop to their own row under the logo, sign out and theme toggle.
 */
export function AdminHeader({ current }: { current: (typeof pages)[number]["href"] }) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 py-6 text-sm">
      <Link href="/" className="mr-auto flex items-center gap-2 text-base font-semibold tracking-tight no-underline">
        <i className="inline-block size-[18px] rounded-[50%_50%_50%_4px] bg-accent" aria-hidden />
        bigtuna.dev
        <span className="font-normal text-muted">/ admin</span>
      </Link>
      <nav aria-label="Admin" className="order-last flex w-full items-center gap-3.5 sm:order-none sm:w-auto">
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
      <div className="flex items-center gap-4">
        <SignOutButton />
        <ThemeToggle />
      </div>
    </header>
  );
}

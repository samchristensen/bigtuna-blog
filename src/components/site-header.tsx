import Link from "next/link";
import { Suspense } from "react";
import { getViewer } from "@/lib/session";
import { AccountMenu } from "./account-menu";
import { NavLink } from "./nav-link";
import { ThemeToggle } from "./theme-toggle";
import { Mark } from "./mark";

export function SiteHeader() {
  return (
    <header className="flex items-center justify-between gap-3 pb-2 pt-6">
      <Link
        href="/"
        className="swim-trigger flex shrink-0 items-center gap-1.5 font-display text-[19px] font-bold tracking-[-0.03em] no-underline"
      >
        <Mark size={30} variant="glyph" className="swim text-accent" />
        <span>
          bigtuna<span className="text-muted">.dev</span>
        </span>
      </Link>
      <nav className="flex items-center gap-4 text-[15px] font-medium sm:gap-5" aria-label="Primary">
        {/* Home is also the writing list. */}
        <NavLink href="/">Writing</NavLink>
        <NavLink href="/about">About</NavLink>
        <Suspense fallback={<ThemeToggle />}>
          <ViewerControls />
        </Suspense>
      </nav>
    </header>
  );
}

/**
 * Signed out: the theme toggle. Signed in: the account menu too, and for the owner an Admin link.
 * Phones have no room for all of it, so Admin and the theme toggle move into the account menu there.
 */
async function ViewerControls() {
  const viewer = await getViewer();
  if (!viewer) return <ThemeToggle />;
  return (
    <>
      {viewer.isOwner && (
        <Link href="/admin" className="text-accent no-underline transition-colors hover:text-fg max-sm:hidden">
          Admin
        </Link>
      )}
      <span className="flex max-sm:hidden">
        <ThemeToggle />
      </span>
      <AccountMenu email={viewer.email} isOwner={viewer.isOwner} />
    </>
  );
}

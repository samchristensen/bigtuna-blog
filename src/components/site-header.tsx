import Link from "next/link";
import { Suspense } from "react";
import { getViewer } from "@/lib/session";
import { AccountMenu } from "./account-menu";
import { NavLink } from "./nav-link";
import { ThemeToggle } from "./theme-toggle";
import { Mark } from "./mark";

export function SiteHeader() {
  return (
    <header className="flex items-center justify-between gap-3 pb-2 pt-7">
      <Link
        href="/"
        className="flex shrink-0 items-center gap-2 font-mono text-[15px] font-semibold tracking-tight no-underline"
      >
        <Mark size={22} variant="glyph" className="text-accent" />
        <span className="flex items-center">
          bigtuna.dev
          <span aria-hidden className="ml-1 inline-block h-[0.85em] w-[0.45em] bg-accent" />
        </span>
      </Link>
      <nav className="flex items-center gap-4 text-[15px] sm:gap-5" aria-label="Primary">
        {/* The logo already links home, so phones drop the redundant link to make room. */}
        <NavLink href="/" className="max-sm:hidden">
          Home
        </NavLink>
        <NavLink href="/writing">Writing</NavLink>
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

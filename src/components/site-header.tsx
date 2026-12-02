import Link from "next/link";
import { NavLink } from "./nav-link";
import { ThemeToggle } from "./theme-toggle";

export function SiteHeader() {
  return (
    <header className="flex items-center justify-between pb-2 pt-7">
      <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight no-underline">
        <i className="inline-block size-[18px] rounded-[50%_50%_50%_4px] bg-accent" aria-hidden />
        bigtuna
      </Link>
      <nav className="flex items-center gap-4 text-[15px] sm:gap-5" aria-label="Primary">
        <NavLink href="/">Home</NavLink>
        <NavLink href="/writing">Writing</NavLink>
        <NavLink href="/about">About</NavLink>
        <ThemeToggle />
      </nav>
    </header>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

const linkClass = "font-mono text-muted transition-colors hover:text-fg aria-[current=page]:text-fg";

function ActiveLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={className ? `${linkClass} ${className}` : linkClass}>
      {children}
    </Link>
  );
}

/**
 * The pathname is request-time data on dynamic routes, so the active state streams in behind a
 * Suspense boundary; the plain link in the shell is identical apart from the highlight.
 */
export function NavLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <Link href={href} className={className ? `${linkClass} ${className}` : linkClass}>
          {children}
        </Link>
      }
    >
      <ActiveLink href={href} className={className}>
        {children}
      </ActiveLink>
    </Suspense>
  );
}

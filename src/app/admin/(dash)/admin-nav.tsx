"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

const sections = [
  {
    label: "",
    links: [
      { href: "/admin", label: "Overview" },
      { href: "/admin/posts", label: "Posts" },
      { href: "/admin/ideas", label: "Ideas" },
      { href: "/admin/stats", label: "Stats" },
    ],
  },
  {
    label: "Audience",
    links: [
      { href: "/admin/people", label: "People" },
      { href: "/admin/comments", label: "Comments" },
    ],
  },
  {
    label: "Settings",
    links: [
      { href: "/admin/site", label: "Site" },
      { href: "/admin/account", label: "Account" },
    ],
  },
] as const;

const isActive = (pathname: string | null, href: string) =>
  !!pathname && (href === "/admin" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));

/** Sections in a sidebar on wide screens; one scrolling row of links on phones. */
function Links({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto px-3 pb-2.5 md:block md:overflow-visible md:pb-0 md:pt-5">
      {sections.map((s) => (
        <div key={s.label} className="contents md:mb-6 md:block">
          {s.label && <p className="hidden px-2.5 pb-1.5 font-mono text-[11px] uppercase tracking-wider text-muted md:block">{s.label}</p>}
          {s.links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isActive(pathname, l.href) ? "page" : undefined}
              className="block shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm text-muted no-underline transition-colors hover:bg-bg hover:text-fg aria-[current=page]:bg-bg aria-[current=page]:font-medium aria-[current=page]:text-fg md:aria-[current=page]:shadow-[inset_2px_0_0_var(--accent)]"
            >
              {l.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

function ActiveLinks() {
  return <Links pathname={usePathname()} />;
}

/** The pathname is request-time data, so the highlight streams in; the fallback is the same nav without it. */
export function AdminNav() {
  return (
    <Suspense fallback={<Links pathname={null} />}>
      <ActiveLinks />
    </Suspense>
  );
}

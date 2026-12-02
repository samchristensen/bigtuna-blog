import Link from "next/link";
import { SiteChrome } from "@/components/site-chrome";

export default function NotFound() {
  return (
    <SiteChrome>
      <div className="pt-24 text-center">
        <p className="font-mono text-sm text-accent">404</p>
        <h1 className="mt-2 text-[30px] font-semibold tracking-tight">This page got away.</h1>
        <p className="mt-3 text-muted">I bet you&apos;re sick of tuna, right? Let&apos;s get you back home.</p>
        <Link href="/" className="mt-6 inline-block rounded-lg border border-border px-3.5 py-2 text-sm font-medium no-underline hover:border-muted">
          Go home
        </Link>
      </div>
    </SiteChrome>
  );
}

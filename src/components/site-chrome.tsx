import { Suspense } from "react";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { Shortcuts } from "./shortcuts";
import { ViewerBar } from "./viewer-bar";

/** The public site frame: narrow column with header and footer, plus global keyboard shortcuts. */
export function SiteChrome({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a
        href="#content"
        className="sr-only z-50 rounded-lg border border-border bg-bg px-3 py-2 text-sm focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-6">
        <SiteHeader />
        <Suspense fallback={null}>
          <ViewerBar />
        </Suspense>
        <main id="content" tabIndex={-1} className="flex-1 outline-none">
          {children}
        </main>
        <SiteFooter />
      </div>
      <Shortcuts />
    </>
  );
}

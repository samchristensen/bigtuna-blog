import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { Shortcuts } from "./shortcuts";

/** The public site frame: narrow column with header and footer, plus global keyboard shortcuts. */
export function SiteChrome({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-6">
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <SiteFooter />
      </div>
      <Shortcuts />
    </>
  );
}

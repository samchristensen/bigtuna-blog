import { Suspense } from "react";
import { email } from "@/content/site";
import { getSiteContent } from "@/lib/site-content";

const link = "underline decoration-border underline-offset-4 hover:decoration-accent";

export function SiteFooter() {
  return (
    <footer className="mt-14 pb-6 text-sm text-muted">
      <div aria-hidden className="waterline" />
      <div className="flex flex-wrap justify-between gap-4 pt-5">
        <span>
          © 2026 bigtuna.dev
          <Suspense fallback={null}>
            <Tagline />
          </Suspense>
        </span>
        <span>
          <a href="/feed.xml" className={link}>
            RSS
          </a>
          {" · "}
          <a href="/privacy" className={link}>
            Privacy
          </a>
          {" · "}
          <a href={`mailto:${email}`} className={link}>
            {email}
          </a>
        </span>
      </div>
    </footer>
  );
}

/** The joke after the copyright, edited at /admin/site ("Footer line"). */
async function Tagline() {
  const { footerTagline } = await getSiteContent();
  return <> · {footerTagline}</>;
}

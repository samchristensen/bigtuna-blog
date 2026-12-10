import { email } from "@/content/site";

const link = "underline decoration-border underline-offset-4 hover:decoration-accent";

export function SiteFooter() {
  return (
    <footer className="mt-14 pb-6 text-sm text-muted">
      <div aria-hidden className="waterline" />
      <div className="flex flex-wrap justify-between gap-4 pt-5">
        <span>© 2026 bigtuna.dev · I bet you&apos;re sick of tuna, right?</span>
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

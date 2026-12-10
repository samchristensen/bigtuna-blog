import { email } from "@/content/site";

const link = "underline decoration-border underline-offset-4 hover:decoration-accent";

export function SiteFooter() {
  return (
    <footer className="mt-12 flex flex-wrap justify-between gap-4 border-t border-border pb-6 pt-5 text-sm text-muted">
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
    </footer>
  );
}

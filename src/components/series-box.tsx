import Link from "next/link";
import type { SeriesNav } from "@/content/types";

/** Series parts the viewer can read, with the current one marked, plus previous/next within them. */
export function SeriesBox({ series }: { series: SeriesNav }) {
  const { parts, index } = series;
  const prev = parts[index - 1];
  const next = parts[index + 1];
  const card = "block rounded-[10px] border border-border px-3.5 py-3 text-sm no-underline hover:bg-surface";
  return (
    <>
      <nav aria-label={`Series: ${series.title}`} className="mt-10 rounded-xl border border-border px-[18px] py-4">
        <b>{series.title}</b> <span className="text-sm text-muted">· {parts.length} parts</span>
        <ol className="mt-2 list-decimal pl-5 text-[15px] marker:text-muted">
          {parts.map((p, i) =>
            i === index ? (
              <li key={p.slug} aria-current="page" className="font-semibold marker:text-accent">
                {p.title}
              </li>
            ) : (
              <li key={p.slug}>
                <Link href={`/writing/${p.slug}`} className="underline decoration-border underline-offset-4 hover:decoration-accent">
                  {p.title}
                </Link>
              </li>
            ),
          )}
        </ol>
      </nav>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {prev ? (
          <Link href={`/writing/${prev.slug}`} className={card}>
            <small className="block text-muted">← Previous</small>
            {prev.title}
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link href={`/writing/${next.slug}`} className={`${card} sm:text-right`}>
            <small className="block text-muted">Next →</small>
            {next.title}
          </Link>
        )}
      </div>
    </>
  );
}

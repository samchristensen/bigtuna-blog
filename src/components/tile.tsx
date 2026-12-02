import Link from "next/link";
import { Kbd } from "./shortcuts";

type TileProps = {
  href: string;
  shortcut: string;
  path: string;
  name: string;
  description: string;
  /** Shown instead of the description on hover, e.g. the latest post. */
  peek?: string;
  count: string;
};

export function Tile({ href, shortcut, path, name, description, peek, count }: TileProps) {
  return (
    <Link
      href={href}
      data-shortcut={shortcut.toLowerCase()}
      className="group relative flex min-h-28 flex-col gap-0.5 rounded-xl border border-border px-[18px] py-4 no-underline transition duration-150 hover:-translate-y-0.5 hover:border-accent hover:bg-surface focus-visible:-translate-y-0.5 focus-visible:border-accent focus-visible:bg-surface focus-visible:outline-none data-pressed:translate-y-0 data-pressed:scale-[.985] data-pressed:border-accent data-pressed:bg-accent-soft max-sm:min-h-0"
    >
      <Kbd className="absolute right-3.5 top-3.5 max-sm:hidden pointer-coarse:hidden">{shortcut}</Kbd>
      <span className="font-mono text-[12.5px] text-accent">{path}</span>
      <span className="mt-0.5 text-[17px] font-semibold tracking-tight">{name}</span>
      <span className={`text-sm leading-snug text-muted ${peek ? "group-hover:hidden group-focus-visible:hidden" : ""}`}>
        {description}
      </span>
      {peek ? <span className="hidden text-sm leading-snug text-muted group-hover:block group-focus-visible:block">{peek}</span> : null}
      <span className="mt-auto pt-2 font-mono text-xs text-muted">{count}</span>
    </Link>
  );
}

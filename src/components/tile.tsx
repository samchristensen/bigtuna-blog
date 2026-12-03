import Link from "next/link";

type TileProps = {
  href: string;
  path: string;
  name: string;
  description: string;
  /** Shown instead of the description on hover, e.g. the latest post. */
  peek?: string;
  count: string;
};

export function Tile({ href, path, name, description, peek, count }: TileProps) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-0.5 rounded-xl border border-border px-[18px] py-3.5 no-underline transition duration-150 hover:-translate-y-0.5 hover:border-accent hover:bg-surface focus-visible:-translate-y-0.5 focus-visible:border-accent focus-visible:bg-surface focus-visible:outline-none"
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className="flex items-baseline gap-2.5">
          <span className="text-[17px] font-semibold tracking-tight">{name}</span>
          <span className="font-mono text-[12.5px] text-accent">{path}</span>
        </span>
        <span className="font-mono text-xs text-muted">{count}</span>
      </span>
      <span className={`text-sm leading-snug text-muted ${peek ? "group-hover:hidden group-focus-visible:hidden" : ""}`}>
        {description}
      </span>
      {peek ? <span className="hidden text-sm leading-snug text-muted group-hover:block group-focus-visible:block">{peek}</span> : null}
    </Link>
  );
}

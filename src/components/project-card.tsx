import type { Project } from "@/content/types";

const link = "underline decoration-border underline-offset-4 hover:decoration-accent";

export function ProjectCard({ project }: { project: Project }) {
  const { repo, live, stack } = project;
  if (!repo && !live && stack.length === 0) return null;
  return (
    <aside aria-label="Project details" className="my-7 grid gap-x-5 gap-y-2 rounded-xl border border-border bg-surface px-[18px] py-4 sm:grid-cols-[1fr_auto]">
      {stack.length > 0 && (
        <ul className="flex flex-wrap content-start gap-1.5">
          {stack.map((s) => (
            <li key={s} className="rounded-[5px] border border-border bg-bg px-2 py-px font-mono text-xs text-muted">
              {s}
            </li>
          ))}
        </ul>
      )}
      {(repo || live) && (
        <div className="flex flex-col gap-1 text-sm sm:text-right">
          {repo && (
            <a href={repo} target="_blank" rel="noopener noreferrer" className={link}>
              GitHub ↗
            </a>
          )}
          {live && (
            <a href={live} target="_blank" rel="noopener noreferrer" className={link}>
              Live site ↗
            </a>
          )}
        </div>
      )}
    </aside>
  );
}

import { listComments, type CommentView } from "@/lib/comments";
import { listGroups } from "@/lib/groups";
import type { Viewer } from "@/lib/session";
import { CommentActions, CommentForm, CommentSignIn } from "./comment-form";

const full = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "2 days ago". Server-rendered per request (the page is dynamic), so "now" is the request time. */
function ago(d: Date) {
  const s = Math.round((d.getTime() - Date.now()) / 1000);
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3_600], ["minute", 60]];
  for (const [unit, secs] of steps) if (Math.abs(s) >= secs) return relative.format(Math.round(s / secs), unit);
  return "just now";
}

const initials = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/**
 * Comments under a post. Only rendered for viewers who can read the post (listComments re-checks the
 * read rule and returns null otherwise). `live` is false for drafts and not-yet-live scheduled posts,
 * which only the owner can see; comments are closed on those.
 */
export async function Comments({ slug, viewer, live }: { slug: string; viewer: Viewer | null; live: boolean }) {
  const list = await listComments(slug, viewer);
  if (!list) return null;
  const groups = viewer?.isOwner ? (await listGroups()).map((g) => ({ id: g.id, name: g.name })) : [];
  // Anyone signed in may comment; addComment turns a banned address away.
  return (
    <section id="comments" aria-labelledby="comments-heading" className="mt-14 scroll-mt-6">
      <h2 id="comments-heading" className="text-xl font-semibold tracking-tight">
        Comments {list.length > 0 && <span className="text-sm font-normal text-muted">· {list.length}</span>}
      </h2>
      {list.length > 0 && (
        <ol className="mt-2">
          {list.map((c) => (
            <Comment key={c.id} c={c} viewer={viewer} groups={groups} />
          ))}
        </ol>
      )}
      <div className="mt-2 border-t border-border pt-4">
        {!live ? (
          <p className="text-sm text-muted">Comments open once the post is live.</p>
        ) : !viewer ? (
          <CommentSignIn callbackURL={`/writing/${slug}#comments`} />
        ) : (
          <CommentForm slug={slug} name={viewer.name} />
        )}
      </div>
    </section>
  );
}

function Comment({ c, viewer, groups }: { c: CommentView; viewer: Viewer | null; groups: { id: string; name: string }[] }) {
  // Only the owner is ever told a comment is hidden; its author sees it like any other.
  const sharedWith = groups.filter((g) => c.groupIds?.includes(g.id)).map((g) => g.name);
  return (
    // The id is the target of links from /account ("Your comments").
    <li id={`comment-${c.id}`} className="grid scroll-mt-6 grid-cols-[32px_1fr] gap-3 border-t border-border py-4 text-[15px]">
      <div aria-hidden className="grid size-8 place-items-center rounded-full border border-border bg-surface text-xs text-muted">
        {initials(c.authorName)}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <b className="font-semibold">{c.authorName}</b>
          {c.byOwner && <span className="rounded-[5px] border border-accent/40 bg-accent-soft px-1.5 font-mono text-[10px] uppercase tracking-wide text-accent">author</span>}
          <time dateTime={c.createdAt.toISOString()} title={`${full.format(c.createdAt)} UTC`} className="text-sm text-muted">
            · {ago(c.createdAt)}
          </time>
          {c.authorEmail && <span className="truncate text-xs text-muted">{c.authorEmail}</span>}
          {c.restricted && (
            <span className="rounded-[5px] border border-border px-1.5 font-mono text-[10px] uppercase tracking-wide text-muted">
              hidden{sharedWith.length > 0 ? ` · ${sharedWith.join(", ")}` : ""}
            </span>
          )}
        </div>
        <p className="mt-0.5 whitespace-pre-wrap break-words">{c.body}</p>
        {(c.mine || viewer?.isOwner) && (
          <CommentActions
            id={c.id}
            canBan={!!viewer?.isOwner && !c.byOwner}
            visibility={viewer?.isOwner ? { restricted: !!c.restricted, groupIds: c.groupIds ?? [], groups } : undefined}
          />
        )}
      </div>
    </li>
  );
}

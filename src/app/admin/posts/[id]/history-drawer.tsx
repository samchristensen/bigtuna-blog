"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { PostContent } from "@/components/post-content/post-content";
import { callAction } from "@/lib/action-result";
import { diffSegments, type EditRecord } from "@/lib/edits";
import type { JSONContent } from "@/lib/editor/schema";
import { diffDocs, type DiffRow, type VersionText } from "@/lib/version-diff";
import { getRevisionAction, listRevisionsAction, restoreRevisionAction } from "../../actions";
import { primaryButton, secondaryButton } from "../../classes";

/** A version as the list actions return it (dates are ISO strings). */
type Summary = {
  id: string;
  number: number | null;
  author: "human" | "agent";
  reason: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  edits: EditRecord[] | null;
};
type Detail = { revision: Summary & { description: string; content: JSONContent }; previous: VersionText | null };

const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Short relative time for the last day, the date after that. */
function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
  return when.format(new Date(iso));
}

// Labels of the reasons older rows carry (before versions had authors), plus the new ones.
const REASON: Partial<Record<string, string>> = {
  autosave: "Autosave",
  publish: "Published",
  unpublish: "Unpublished",
  schedule: "Scheduled",
  "before restore": "Before a restore",
  "before agent edit": "Before an agent edit",
  restore: "Restored",
  baseline: "Before editing",
  edit: "Edited",
  proposal: "Assistant's edits",
  mcp: "Edited by an agent over MCP",
};

/** The second line of a version in the list. */
function summaryLine(r: Summary): string {
  if (r.author === "agent" && r.edits && r.edits.length > 0) {
    const accepted = r.edits.filter((e) => e.status === "accepted").length;
    const pending = r.edits.filter((e) => e.status === "pending").length;
    return `${accepted} of ${r.edits.length} edit${r.edits.length === 1 ? "" : "s"} accepted${pending ? ` · ${pending} pending` : ""}`;
  }
  return REASON[r.reason] ?? r.reason;
}

// Reds for removed text, in both color schemes (the theme has no red token).
const RED: CSSProperties = { color: "light-dark(#b91c1c, #fca5a5)" };
const RED_BG: CSSProperties = { ...RED, backgroundColor: "light-dark(#fef2f2, #2a1717)" };

const authorName = (a: Summary["author"]) => (a === "agent" ? "Assistant" : "You");

function AuthorMark({ author }: { author: Summary["author"] }) {
  return (
    <span
      aria-hidden
      className={`inline-block size-2 shrink-0 rounded-full ${author === "agent" ? "bg-accent" : "border border-fg bg-fg"}`}
    />
  );
}

/**
 * The versions of a post in a modal <dialog> (focus is trapped while open and returns to the button that
 * opened it). The list is a roving-focus listbox-like column (↑/↓ move the selection); the detail shows the
 * selected version's changes against the one before it, or its whole text. Restoring first saves pending
 * edits via `flush`, then reloads the editor with the result.
 */
export function HistoryDrawer({ postId, flush, onClose }: { postId: string; flush: () => Promise<boolean>; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [list, setList] = useState<Summary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [view, setView] = useState<"changes" | "text">("changes");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map<string, Detail>());
  const latest = useRef<string | null>(null);

  async function select(id: string) {
    latest.current = id;
    setSelected(id);
    setError(null);
    const hit = cache.current.get(id);
    if (hit) return setDetail(hit);
    const res = await callAction(getRevisionAction(postId, id));
    if (latest.current !== id) return; // a newer selection won the race
    if (res.ok) {
      const d: Detail = { revision: res.revision, previous: res.previous };
      cache.current.set(id, d);
      setDetail(d);
    } else setError(res.error);
  }

  useEffect(() => {
    ref.current?.showModal();
    void (async () => {
      // Save first so the list includes the latest changes, if a save was due.
      await flush();
      const res = await callAction(listRevisionsAction(postId));
      if (!res.ok) return setError(res.error);
      setList(res.revisions);
      if (res.revisions[0]) void select(res.revisions[0].id);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once per post
  }, [postId, flush]);

  function onListKey(e: KeyboardEvent<HTMLUListElement>) {
    if (!list || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    const at = Math.max(0, list.findIndex((r) => r.id === selected));
    const next = Math.min(list.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)));
    void select(list[next].id);
    listRef.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  }

  async function restore() {
    if (!detail || !confirm("Replace the current title, description and content with this version? The current version is kept in history.")) return;
    setBusy(true);
    setError(null);
    const failure = !(await flush())
      ? "Couldn't save your current changes, so nothing was restored."
      : await callAction(restoreRevisionAction(postId, detail.revision.id)).then((res) => (res.ok ? null : res.error));
    // On success the button stays busy until the page has reloaded with the restored version.
    if (failure === null) return location.reload();
    setBusy(false);
    setError(failure);
  }

  const shown = detail && detail.revision.id === selected ? detail.revision : null;
  const isCurrent = !!list && !!shown && list[0]?.id === shown.id;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="history-title"
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-4xl border-l border-border bg-bg p-0 text-fg backdrop:bg-black/40"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 id="history-title" className="font-semibold">
            Versions
          </h2>
          <button type="button" onClick={() => ref.current?.close()} className={secondaryButton}>
            Close
          </button>
        </div>
        {error && (
          <p role="alert" className="border-b border-accent/40 bg-accent-soft px-5 py-2 text-sm text-accent">
            {error}
          </p>
        )}
        <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] sm:grid-cols-[250px_1fr] sm:grid-rows-1">
          <ul
            ref={listRef}
            onKeyDown={onListKey}
            className="max-h-60 overflow-y-auto border-b border-border p-2 text-sm sm:max-h-none sm:border-b-0 sm:border-r"
            aria-label="Versions"
          >
            {list === null ? (
              <li className="p-3 text-muted" aria-live="polite">
                Loading…
              </li>
            ) : list.length === 0 ? (
              <li className="p-3 text-muted">No versions yet. They appear as you write and when the assistant edits.</li>
            ) : (
              list.map((r, i) => (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-current={selected === r.id}
                    tabIndex={selected === r.id || (selected === null && i === 0) ? 0 : -1}
                    onClick={() => void select(r.id)}
                    className="w-full cursor-pointer rounded-lg px-3 py-2 text-left hover:bg-surface aria-[current=true]:bg-surface"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <AuthorMark author={r.author} />
                      <span>{r.number === null ? "—" : `v${r.number}`}</span>
                      <span className="text-muted">·</span>
                      <span>{authorName(r.author)}</span>
                      {i === 0 && <span className="ml-auto rounded-full border border-border px-1.5 text-[11px] font-normal text-muted">Current</span>}
                    </span>
                    <span className="block truncate text-[13px] text-muted" title={when.format(new Date(r.updatedAt))}>
                      {ago(r.updatedAt)}
                    </span>
                    <span className="block text-[13px] text-muted">
                      {summaryLine(r)}
                      {r.publishedAt && (
                        <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 text-[11px] font-medium text-accent">Published</span>
                      )}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
          <div className="min-h-0 overflow-y-auto px-5 py-4">
            {shown && detail ? (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted">
                    {shown.number === null ? "Version" : `v${shown.number}`} · {authorName(shown.author)} · {when.format(new Date(shown.updatedAt))}
                    {isCurrent && " · Current"}
                  </p>
                  {!isCurrent && (
                    <button type="button" disabled={busy} onClick={restore} className={primaryButton}>
                      {busy ? "Restoring…" : "Restore this version"}
                    </button>
                  )}
                </div>
                <div role="group" aria-label="View" className="mb-4 inline-flex rounded-lg border border-border p-0.5 text-sm">
                  {(["changes", "text"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={view === v}
                      onClick={() => setView(v)}
                      className="cursor-pointer rounded-md px-3 py-1 font-medium text-muted hover:text-fg aria-pressed:bg-surface aria-pressed:text-fg"
                    >
                      {v === "changes" ? "Changes" : "Text"}
                    </button>
                  ))}
                </div>
                {view === "changes" ? (
                  <>
                    <DiffView key={shown.id} rows={diffDocs(detail.previous, shown)} first={detail.previous === null} />
                    {shown.author === "agent" && shown.edits && shown.edits.length > 0 && <EditList edits={shown.edits} />}
                  </>
                ) : (
                  <>
                    <h3 className="text-2xl font-semibold tracking-tight">{shown.title || "Untitled"}</h3>
                    {shown.description && <p className="mt-1 text-muted">{shown.description}</p>}
                    <div className="mt-6">
                      <PostContent doc={shown.content} />
                    </div>
                  </>
                )}
              </>
            ) : (
              <p className="text-sm text-muted" aria-live="polite">
                {list && list.length === 0 ? "" : selected ? "Loading…" : "Pick a version to see what changed."}
              </p>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}

/* --------------------------------- the diff -------------------------------- */

const COLLAPSE_OVER = 2;

type Item = { type: "row"; row: DiffRow; at: number } | { type: "gap"; from: number; to: number };

/** Rows, with every run of more than two unchanged ones folded into a gap (unless expanded). */
function fold(rows: DiffRow[], open: Set<number>): Item[] {
  const items: Item[] = [];
  for (let i = 0; i < rows.length; ) {
    if (rows[i].kind !== "same") {
      items.push({ type: "row", row: rows[i], at: i });
      i++;
      continue;
    }
    let j = i;
    while (j < rows.length && rows[j].kind === "same") j++;
    if (j - i > COLLAPSE_OVER && !open.has(i)) items.push({ type: "gap", from: i, to: j });
    else for (let k = i; k < j; k++) items.push({ type: "row", row: rows[k], at: k });
    i = j;
  }
  return items;
}

function DiffView({ rows, first }: { rows: DiffRow[]; first: boolean }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  if (rows.every((r) => r.kind === "same")) return <p className="text-sm text-muted">No text changes.</p>;
  return (
    <div className="space-y-1.5" aria-label={first ? "The first version" : "Changes since the previous version"}>
      {fold(rows, open).map((it) =>
        it.type === "gap" ? (
          <button
            key={`gap${it.from}`}
            type="button"
            onClick={() => setOpen(new Set(open).add(it.from))}
            className="block w-full cursor-pointer rounded-md border border-dashed border-border px-3 py-1 text-center text-[13px] text-muted hover:border-muted hover:text-fg"
          >
            {it.to - it.from} unchanged
          </button>
        ) : (
          <Row key={it.at} row={it.row} />
        ),
      )}
    </div>
  );
}

const rowTextClass = (row: DiffRow): string => {
  switch (row.block) {
    case "title":
      return "text-2xl font-semibold tracking-tight";
    case "description":
      return "text-muted";
    case "heading":
      return row.level === 2 ? "text-xl font-semibold" : row.level === 3 ? "text-lg font-semibold" : "font-semibold";
    case "code":
      return "font-mono text-[13px]";
    case "quote":
      return "italic text-muted";
    case "media":
      return "text-sm italic text-muted";
    default:
      return "";
  }
};

function Row({ row }: { row: DiffRow }) {
  const removed = row.kind === "removed";
  const added = row.kind === "added";
  const prefix = row.block === "list" ? "• " : "";
  return (
    <div
      className={`grid grid-cols-[1.25rem_1fr] rounded-md py-0.5 pr-2 ${added ? "bg-accent-soft" : ""}`}
      style={removed ? RED_BG : undefined}
    >
      <span aria-hidden className={`select-none text-center font-mono text-sm ${added ? "text-accent" : ""}`}>
        {added ? "+" : removed ? "−" : row.kind === "changed" ? "~" : ""}
      </span>
      <p className={`min-w-0 whitespace-pre-wrap break-words ${rowTextClass(row)} ${row.block === "media" ? "rounded border border-dashed border-border px-2" : ""} ${removed ? "line-through" : ""}`}>
        {added && <span className="sr-only">Added: </span>}
        {removed && <span className="sr-only">Removed: </span>}
        {row.kind === "changed" && <span className="sr-only">Changed: </span>}
        {prefix}
        {row.kind === "changed" && row.segments ? <Segments segments={row.segments} /> : row.text}
        {row.was && (
          <span className="ml-2 align-middle text-[11px] font-normal not-italic text-muted">
            (was {row.was.block === "heading" ? `heading ${row.was.level}` : row.was.block})
          </span>
        )}
      </p>
    </div>
  );
}

function Segments({ segments }: { segments: ReturnType<typeof diffSegments> }) {
  return segments.map((s, i) =>
    s.kind === "del" ? (
      <del key={i} className="line-through" style={RED_BG}>
        {s.text}
      </del>
    ) : s.kind === "ins" ? (
      <ins key={i} className="rounded-sm bg-accent-soft text-accent no-underline">
        {s.text}
      </ins>
    ) : (
      <span key={i}>{s.text}</span>
    ),
  );
}

const STATUS: Record<EditRecord["status"], string> = {
  accepted: "Accepted",
  rejected: "Rejected",
  pending: "Pending",
  stale: "No longer applies",
};

/** What the assistant proposed in an agent version and what became of each edit. */
function EditList({ edits }: { edits: EditRecord[] }) {
  return (
    <section className="mt-6 border-t border-border pt-4" aria-label="The assistant's edits">
      <h4 className="mb-2 text-sm font-semibold">Proposed edits</h4>
      <ul className="space-y-2 text-sm">
        {edits.map((e) => (
          <li key={e.id} className="rounded-lg border border-border px-3 py-2">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 whitespace-pre-wrap break-words">
                <Segments segments={diffSegments(e.find, e.replace)} />
              </p>
              <span
                className={`shrink-0 rounded-full px-2 text-[11px] font-medium ${e.status === "accepted" ? "bg-accent-soft text-accent" : "border border-border text-muted"}`}
              >
                {STATUS[e.status]}
              </span>
            </div>
            {e.why && <p className="mt-0.5 text-[13px] text-muted">{e.why}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

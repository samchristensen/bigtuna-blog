"use client";

import { useEffect, useRef, useState } from "react";
import { PostContent } from "@/components/post-content/post-content";
import type { JSONContent } from "@/lib/editor/schema";
import { getRevisionAction, listRevisionsAction, restoreRevisionAction } from "../../actions";

type Summary = { id: string; reason: string; title: string; createdAt: string };
type Preview = Summary & { description: string; content: JSONContent };

const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const REASON: Record<string, string> = {
  autosave: "Autosave",
  publish: "Published",
  unpublish: "Unpublished",
  schedule: "Scheduled",
  "before restore": "Before a restore",
};

/**
 * Revision history in a modal <dialog> (focus is trapped while open and returns to the History button
 * on close). Restoring first saves pending edits via `flush`, then reloads the editor with the result.
 */
export function HistoryDrawer({ postId, flush, onClose }: { postId: string; flush: () => Promise<boolean>; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<Summary[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
    void (async () => {
      // Save first so the list includes the latest autosave revision, if one was due.
      await flush();
      const res = await listRevisionsAction(postId);
      if (res.ok) setList(res.revisions);
      else setError(res.error);
    })();
  }, [postId, flush]);

  async function open(id: string) {
    setError(null);
    const res = await getRevisionAction(postId, id);
    if (res.ok) setPreview(res.revision);
    else setError(res.error);
  }

  async function restore() {
    if (!preview || !confirm("Replace the current title, description and content with this revision? The current version is kept in history.")) return;
    setBusy(true);
    setError(null);
    if (!(await flush())) {
      setBusy(false);
      return setError("Couldn't save your current changes, so nothing was restored.");
    }
    const res = await restoreRevisionAction(postId, preview.id);
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    location.reload();
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="history-title"
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-3xl border-l border-border bg-bg p-0 text-fg backdrop:bg-black/40"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 id="history-title" className="font-semibold">
            History
          </h2>
          <button type="button" onClick={() => ref.current?.close()} className="cursor-pointer rounded-lg border border-border px-3 py-1 text-sm hover:border-muted">
            Close
          </button>
        </div>
        {error && (
          <p role="alert" className="border-b border-accent/40 bg-accent-soft px-5 py-2 text-sm text-accent">
            {error}
          </p>
        )}
        <div className="grid min-h-0 flex-1 sm:grid-cols-[230px_1fr]">
          <ul className="max-h-60 overflow-y-auto border-b border-border p-2 text-sm sm:max-h-none sm:border-b-0 sm:border-r" aria-label="Revisions">
            {list === null ? (
              <li className="p-3 text-muted" aria-live="polite">
                Loading…
              </li>
            ) : list.length === 0 ? (
              <li className="p-3 text-muted">No revisions yet. They are saved when you publish and every few minutes while you write.</li>
            ) : (
              list.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-current={preview?.id === r.id}
                    onClick={() => open(r.id)}
                    className="w-full cursor-pointer rounded-lg px-3 py-2 text-left hover:bg-surface aria-[current=true]:bg-surface"
                  >
                    <span className="block font-medium">{when.format(new Date(r.createdAt))}</span>
                    <span className="block truncate text-[13px] text-muted">
                      {REASON[r.reason] ?? r.reason} · {r.title || "Untitled"}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
          <div className="min-h-0 overflow-y-auto px-5 py-4">
            {preview ? (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted">
                    {REASON[preview.reason] ?? preview.reason}, {when.format(new Date(preview.createdAt))}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={restore}
                    className="cursor-pointer rounded-lg border border-fg bg-fg px-3.5 py-1.5 text-sm font-medium text-bg disabled:opacity-60"
                  >
                    {busy ? "Restoring…" : "Restore this version"}
                  </button>
                </div>
                <h3 className="text-2xl font-semibold tracking-tight">{preview.title || "Untitled"}</h3>
                {preview.description && <p className="mt-1 text-muted">{preview.description}</p>}
                <div className="mt-6">
                  <PostContent doc={preview.content} />
                </div>
              </>
            ) : (
              <p className="text-sm text-muted">Pick a revision to preview it.</p>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}

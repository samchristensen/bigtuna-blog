"use client";

import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { primaryButton, secondaryButton } from "@/app/admin/classes";
import { acceptAllProposals, currentProposal, focusProposal, pendingProposals, rejectAllProposals, type Hunk } from "./proposals";

const step = "inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-border text-muted hover:border-muted hover:text-fg";

/** The review bar for the assistant's proposed edits: count, previous / next, Reject all, Accept all. Nothing when none are pending. */
export function ProposalsBar({ editor }: { editor: Editor | null }) {
  const [hunks, setHunks] = useState<Hunk[]>([]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const read = () => {
      const next = pendingProposals(editor);
      // The state object is replaced only when something changed; compare by identity to skip typing re-renders.
      setHunks((prev) => (prev === next ? prev : next));
    };
    read();
    editor.on("transaction", read);
    return () => {
      editor.off("transaction", read);
    };
  }, [editor]);

  if (!editor || hunks.length === 0) return null;

  function go(dir: 1 | -1) {
    if (!editor) return;
    const list = pendingProposals(editor);
    if (list.length === 0) return;
    const at = list.findIndex((h) => h.id === currentProposal(editor));
    const next = at === -1 ? (dir === 1 ? 0 : list.length - 1) : (at + dir + list.length) % list.length;
    focusProposal(editor, list[next].id);
  }

  return (
    <div
      role="region"
      aria-label="Proposed edits"
      className="sticky top-14 z-10 -mx-1 mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-bg px-3 py-2 text-sm"
    >
      <span role="status" className="mr-auto font-medium">
        {hunks.length === 1 ? "1 proposed edit" : `${hunks.length} proposed edits`}
      </span>
      <span className="flex items-center gap-1">
        <button type="button" onClick={() => go(-1)} className={step} aria-label="Previous edit" title="Previous edit">
          ‹
        </button>
        <button type="button" onClick={() => go(1)} className={step} aria-label="Next edit" title="Next edit">
          ›
        </button>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => rejectAllProposals(editor)} className={secondaryButton}>
          Reject all
        </button>
        <button type="button" onClick={() => acceptAllProposals(editor)} className={primaryButton}>
          Accept all
        </button>
      </span>
    </div>
  );
}

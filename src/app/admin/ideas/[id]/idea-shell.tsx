"use client";

import { Mark } from "@/components/mark";
import Link from "next/link";
import { useState } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { WriterPanel, type BrainstormData } from "@/components/writer/writer-panel";
import { callAction } from "@/lib/action-result";
import type { WriterConfig } from "@/lib/writer-models";
import { deleteIdeaAction, renameIdeaAction, startDraftAction } from "../../actions";
import { primaryButton, secondaryButton } from "../../classes";

/** An idea in the scratchpad: its name, the outline beside the conversation, and "Start draft". */
export function IdeaShell({ idea, writer }: { idea: BrainstormData & { title: string }; writer: WriterConfig }) {
  const [title, setTitle] = useState(idea.title);
  const [saved, setSaved] = useState(idea.title);
  const [error, setError] = useState<string | null>(null);

  async function rename() {
    if (title.trim() === saved) return;
    const res = await callAction(renameIdeaAction(idea.id, title));
    if (res.ok) setSaved(title.trim());
    else setError(res.error);
  }

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-border px-3 py-2.5 text-sm sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Link href="/admin" className="flex items-center gap-2 font-semibold no-underline">
            <Mark size={16} variant="glyph" className="text-accent" />
            <span className="max-sm:hidden">bigtuna.dev</span>
          </Link>
          <Link href="/admin/ideas" className="shrink-0 text-muted no-underline hover:text-fg">
            <span className="max-sm:hidden">/ admin / </span>ideas /
          </Link>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={rename}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            maxLength={120}
            placeholder="Untitled idea"
            aria-label="Idea name"
            className="min-w-0 flex-1 bg-transparent font-medium outline-none placeholder:text-muted/70"
          />
        </div>
        <div className="flex items-center gap-2.5">
          <form
            action={deleteIdeaAction.bind(null, idea.id)}
            onSubmit={(e) => {
              if (!confirm("Delete this idea and its conversation?")) e.preventDefault();
            }}
          >
            <button type="submit" className={`${secondaryButton} max-sm:hidden`}>
              Delete
            </button>
          </form>
          <form action={startDraftAction.bind(null, idea.id)}>
            <button type="submit" className={`${primaryButton} whitespace-nowrap`} title="A new draft with this outline; the conversation moves with it">
              Start draft
            </button>
          </form>
          <ThemeToggle />
        </div>
      </header>
      {error && (
        <p role="alert" className="border-b border-accent/40 bg-accent-soft px-5 py-2 text-sm text-accent">
          {error}
        </p>
      )}
      <WriterPanel brainstorm={idea} config={writer} layout="page" />
    </div>
  );
}

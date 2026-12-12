"use client";

import { Mark } from "@/components/mark";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PostEditor } from "@/components/editor/post-editor";
import { focusProposal, pendingProposals, proposalMeta, proposeEdits } from "@/components/editor/proposals";
import { ProposalsBar } from "@/components/editor/proposals-bar";
import { ThemeToggle } from "@/components/theme-toggle";
import { isLive } from "@/lib/access";
import { callAction } from "@/lib/action-result";
import type { ProposedEdit } from "@/lib/edits";
import { draftWithBeatIds, writeOutline } from "@/components/writer/draft-outline";
import { WriterPanel, type BrainstormData, type DraftSnapshot } from "@/components/writer/writer-panel";
import type { JSONContent } from "@/lib/editor/schema";
import { outlineFromDoc, type Outline } from "@/lib/outline";
import type { AdminSeries } from "@/lib/posts";
import type { WriterConfig } from "@/lib/writer-models";
import { normalizeTag } from "@/lib/slug";
import {
  decideEditsAction,
  deletePostAction,
  markReviewedAction,
  openPostBrainstormAction,
  publishPostAction,
  schedulePostAction,
  startAgentReviewAction,
  unpublishPostAction,
} from "../../actions";
import { primaryButton, secondaryButton } from "../../classes";
import { ChipInput } from "./fields";
import { HistoryDrawer } from "./history-drawer";
import { InvitesSection, ProjectSection, PublishingSection, Section, SeriesSection } from "./sections";
import { useAutosave, type PostFields } from "./use-autosave";

type EditablePost = PostFields & {
  id: string;
  content: JSONContent;
  status: "draft" | "published" | "scheduled";
  publishedAt: string | null;
  /** ISO time a scheduled post goes live. */
  publishAt: string | null;
  /** The version on screen (posts.version), reported back once the editor is open. */
  version: number;
};

const UPLOAD_PENDING = "Wait for the image upload to finish.";

const SIDE_WIDTH = "440px";

/** The side column's two tabs: the writing assistant, and the post's details (the publishing side). */
type Side = "assistant" | "details";

export function EditorShell({
  post: { id, content, status: initialStatus, publishedAt: initialPublishedAt, publishAt: initialPublishAt, version, ...initialFields },
  tagSuggestions,
  seriesList,
  writer,
  pendingEdits,
}: {
  post: EditablePost;
  tagSuggestions: string[];
  seriesList: AdminSeries[];
  writer: WriterConfig;
  /** Edits the assistant proposed that the owner has not decided yet; shown again once the editor is ready. */
  pendingEdits: ProposedEdit[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const uploading = imageUploading || coverUploading;
  const [initialContent] = useState(content);
  const { fields, update, onContent, applySaved, flush, saveState } = useAutosave({ postId: id, initialFields, initialContent, uploading, setError });

  // Opening the editor is the owner's review of this version: an agent may publish it only while it
  // stays unchanged (see markReviewed). Runs in the browser, so a prefetch of this page never counts.
  useEffect(() => {
    void callAction(markReviewedAction(id, version)).then((res) => {
      if (!res.ok) setError(res.error);
      else if (!res.current) setError("This post changed after the page loaded. Reload to see the latest version.");
    });
  }, [id, version]);

  const [status, setStatus] = useState(initialStatus);
  const [publishedAt, setPublishedAt] = useState(initialPublishedAt);
  const [publishAt, setPublishAt] = useState(initialPublishAt);
  // Read once per page load; a scheduled post that goes live while the editor is open shows as live after a reload.
  const [loadedAt] = useState(() => new Date());
  const live = isLive({ status, visibility: fields.visibility, publishAt: publishAt ? new Date(publishAt) : null }, loadedAt);
  const [publishing, setPublishing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  // The side column, closed while writing. The assistant loads on first open, then stays mounted (hidden
  // on the other tab or when closed) so a conversation or a spoken exchange survives switching away.
  const [side, setSide] = useState<Side | null>(null);
  const [brainstorm, setBrainstorm] = useState<BrainstormData | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const docRef = useRef(initialContent);

  /** Opens the side column on `tab`, or closes it when that tab is already showing. */
  async function toggleSide(tab: Side) {
    if (side === tab) return setSide(null);
    setSide(tab);
    if (tab !== "assistant" || brainstorm) return;
    const res = await callAction(openPostBrainstormAction(id));
    if (res.ok) setBrainstorm(res.brainstorm);
    else {
      setSide(null);
      setError(res.error);
    }
  }
  const toggleRef = useRef(toggleSide);
  useEffect(() => {
    toggleRef.current = toggleSide;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        void toggleRef.current("assistant");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // In a draft the assistant's outline lives in the document (headings with outline notes, edited in
  // place). A live or scheduled post can't hold outline notes, so there the panel shows the outline instead.
  const outlineInDraft = status === "draft";

  function draftSnapshot(): DraftSnapshot {
    const editor = editorRef.current;
    const content = editor && outlineInDraft ? draftWithBeatIds(editor) : docRef.current;
    return { title: fields.title, description: fields.description, content, outline: outlineInDraft ? outlineFromDoc(content) : undefined };
  }

  function applyOutline(outline: Outline) {
    const editor = editorRef.current;
    if (!editor) return setError("The editor isn't ready, so the outline couldn't be written. Reload and ask again.");
    writeOutline(editor, outline);
  }

  /** Tells the server what became of edits (accepted, rejected, or no longer matching). Fire and forget. */
  function decide(decisions: { id: string; status: "accepted" | "rejected" | "stale" }[]) {
    if (decisions.length === 0) return;
    void callAction(decideEditsAction(id, decisions)).then((res) => {
      if (!res.ok) setError(res.error);
    });
  }
  const decideRef = useRef(decide);
  useEffect(() => {
    decideRef.current = decide;
  });

  // Report what the owner decides: accepted / rejected through the transaction's meta; an edit that
  // disappears otherwise (its text changed) is stale. Subscribed once per editor instance.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    let seen = new Set(pendingProposals(editor).map((h) => h.id));
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      const now = new Set(pendingProposals(editor).map((h) => h.id));
      const meta = proposalMeta(transaction);
      const decisions: { id: string; status: "accepted" | "rejected" | "stale" }[] = [];
      for (const editId of seen) {
        if (now.has(editId)) continue;
        const status = meta?.decided && meta.remove?.includes(editId) ? (meta.decided as "accepted" | "rejected") : "stale";
        decisions.push({ id: editId, status });
      }
      seen = now;
      decideRef.current(decisions);
    };
    editor.on("transaction", onTransaction);
    return () => {
      editor.off("transaction", onTransaction);
    };
  }, [editor]);

  // Edits still pending from before a reload: show them again, once (the editor can mount twice).
  const reproposed = useRef(false);
  useEffect(() => {
    if (!editor || editor.isDestroyed || reproposed.current) return;
    reproposed.current = true;
    if (pendingEdits.length === 0) return;
    const { unplacedIds } = proposeEdits(editor, pendingEdits);
    decideRef.current(unplacedIds.map((editId) => ({ id: editId, status: "stale" as const })));
  }, [editor, pendingEdits]);

  /** Shows the assistant's proposed edits in the text for the owner to accept or reject. */
  async function applyEdits(edits: ProposedEdit[]) {
    const editor = editorRef.current;
    if (!editor) return setError("The editor isn't ready, so the proposed edits couldn't be shown. Reload and ask again.");
    // Save what is on screen, then open an agent version holding these edits as pending.
    await flush();
    const review = await callAction(startAgentReviewAction(id, edits));
    if (!review.ok) setError(review.error);
    const { unplaced, unplacedIds } = proposeEdits(editor, edits);
    if (unplacedIds.length) decide(unplacedIds.map((editId) => ({ id: editId, status: "stale" as const })));
    if (unplaced > 0) setError(`${unplaced} proposed ${unplaced === 1 ? "edit no longer matches" : "edits no longer match"} your text and ${unplaced === 1 ? "was" : "were"} skipped.`);
    // Below lg the side column covers the text: close it so the suggestions are in view.
    if (!window.matchMedia("(min-width: 64rem)").matches) setSide(null);
    const first = pendingProposals(editor)[0];
    if (first) focusProposal(editor, first.id);
  }

  async function publish() {
    if (uploading) return setError(UPLOAD_PENDING);
    setPublishing(true);
    setError(null);
    try {
      if (!(await flush())) return;
      if (live) {
        const res = await callAction(unpublishPostAction(id));
        if (!res.ok) return setError(res.error);
        setStatus("draft");
      } else {
        const res = await callAction(publishPostAction(id));
        if (!res.ok) return setError(res.error);
        setStatus("published");
        setPublishedAt(res.publishedAt);
        applySaved({ slug: res.slug });
      }
      setPublishAt(null);
    } finally {
      setPublishing(false);
    }
  }

  async function schedulePublish(local: string): Promise<boolean> {
    if (uploading) {
      setError(UPLOAD_PENDING);
      return false;
    }
    const at = new Date(local);
    if (Number.isNaN(at.getTime())) {
      setError("Pick a date and time.");
      return false;
    }
    setPublishing(true);
    setError(null);
    try {
      if (!(await flush())) return false;
      const res = await callAction(schedulePostAction(id, at.toISOString()));
      if (!res.ok) {
        setError(res.error);
        return false;
      }
      setStatus("scheduled");
      setPublishAt(res.publishAt);
      applySaved({ slug: res.slug });
      return true;
    } finally {
      setPublishing(false);
    }
  }

  async function unschedule() {
    setPublishing(true);
    setError(null);
    try {
      const res = await callAction(unpublishPostAction(id));
      if (!res.ok) return setError(res.error);
      setStatus("draft");
      setPublishAt(null);
    } finally {
      setPublishing(false);
    }
  }

  const statusLabel = uploading
    ? "Uploading image…"
    : saveState === "saving"
      ? "Saving…"
      : saveState === "dirty"
        ? "Unsaved changes"
        : saveState === "error"
          ? "Not saved"
          : "Saved";

  return (
    <div className="flex min-h-dvh flex-col">
      {/* h-14: the assistant's column sits right under it (top-14). */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-border bg-bg px-3 text-sm sm:gap-3 sm:px-5">
        {/* Narrower windows drop the least used controls (they are in the Details tab instead): Preview, Stats
            and the save label below lg, History below md. The left side clips rather than overlaps. */}
        <div className="flex min-w-0 items-center gap-3 overflow-hidden">
          <Link href="/admin" className="flex shrink-0 items-center gap-2 font-semibold no-underline">
            <Mark size={16} variant="glyph" className="text-accent" />
            <span className="max-md:hidden">bigtuna.dev</span>
          </Link>
          <span className="truncate whitespace-nowrap text-muted max-xl:hidden">
            / admin /{" "}
            <Link href="/admin/posts" className="text-muted no-underline hover:text-fg">
              posts
            </Link>{" "}
            /
          </span>
          <Link href="/admin/posts" aria-label="Posts" className="shrink-0 whitespace-nowrap px-1 text-muted no-underline hover:text-fg xl:hidden">
            ←
          </Link>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3.5">
          <span role="status" className={`flex items-center gap-1.5 whitespace-nowrap ${saveState === "error" ? "text-accent" : "text-muted"}`}>
            <span
              aria-hidden
              className={`size-[7px] rounded-full ${saveState === "saved" ? "bg-fg" : saveState === "error" ? "bg-accent" : "bg-muted"}`}
            />
            <span className="max-lg:sr-only">{statusLabel}</span>
          </span>
          <a href={`/writing/${fields.slug}`} target="_blank" rel="noopener" className={`${secondaryButton} max-lg:hidden`}>
            Preview
          </a>
          <Link href={`/admin/stats/${id}`} className={`${secondaryButton} max-lg:hidden`}>
            Stats
          </Link>
          <button type="button" onClick={() => setHistoryOpen(true)} className={`${secondaryButton} max-md:hidden`}>
            History
          </button>
          <button type="button" onClick={() => toggleSide("details")} aria-expanded={side === "details"} className={`${secondaryButton} aria-expanded:border-fg max-sm:px-2`}>
            Details
          </button>
          <button
            type="button"
            onClick={() => toggleSide("assistant")}
            aria-expanded={side === "assistant"}
            className={`${secondaryButton} aria-expanded:border-fg max-sm:px-2`}
            title="Writing assistant (⌘J)"
          >
            Assistant
          </button>
          <button type="button" onClick={publish} disabled={publishing || saveState === "saving"} className={`${primaryButton} whitespace-nowrap max-sm:px-2`}>
            {publishing ? "…" : live ? "Unpublish" : status === "scheduled" ? "Publish now" : "Publish"}
          </button>
          <ThemeToggle />
        </div>
      </header>

      {historyOpen && <HistoryDrawer postId={id} flush={flush} onClose={() => setHistoryOpen(false)} />}

      {error && (
        <p role="alert" className="border-b border-accent/40 bg-accent-soft px-5 py-2 text-sm text-accent">
          {error}
        </p>
      )}

      {/* The writing, and beside it the side column, which opens by widening (never over the text). */}
      <div
        className="flex-1 lg:grid lg:transition-[grid-template-columns] lg:duration-200 lg:ease-out motion-reduce:transition-none"
        style={{ gridTemplateColumns: `minmax(0, 1fr) ${side ? SIDE_WIDTH : "0px"}` }}
      >
        <main className="min-w-0 px-4 pb-32 pt-10 sm:px-6 sm:pt-12">
          <h1 className="sr-only">Edit post</h1>
          <div className="mx-auto max-w-2xl">
            <textarea
              value={fields.title}
              onChange={(e) => update({ title: e.target.value.replace(/\n/g, " ") })}
              // Runs on every render (a new callback each time), so the box grows with the title.
              ref={(el) => {
                if (el) {
                  el.style.height = "auto";
                  el.style.height = `${el.scrollHeight}px`;
                }
              }}
              rows={1}
              maxLength={200}
              placeholder="Title"
              aria-label="Title"
              className="mb-1 block w-full resize-none overflow-hidden bg-transparent text-[34px] font-semibold leading-tight tracking-tight outline-none placeholder:text-muted/60"
            />
            <input
              value={fields.description}
              onChange={(e) => update({ description: e.target.value })}
              maxLength={400}
              placeholder="A one-line description for the post list"
              aria-label="Description"
              className="mb-6 block w-full bg-transparent text-[17px] text-muted outline-none placeholder:text-muted/60"
            />
            <ProposalsBar editor={editor} />
            <PostEditor
              initialContent={initialContent}
              onChange={(doc, change) => {
                docRef.current = doc;
                onContent(doc, change);
              }}
              onBusyChange={setImageUploading}
              onEditor={(editor) => {
                editorRef.current = editor;
                setEditor(editor);
              }}
            />
          </div>
        </main>

        {/* Under the header: a sticky column on wide screens, the whole screen below the header on narrow ones.
            Inert while closed; both tabs stay mounted once opened, so nothing half-typed is lost by switching. */}
        <aside
          aria-label="Post details and writing assistant"
          inert={!side}
          className={`fixed inset-x-0 bottom-0 top-14 z-30 overflow-hidden border-border bg-bg lg:sticky lg:inset-auto lg:top-14 lg:z-auto lg:h-[calc(100dvh-3.5rem)] lg:border-l ${side ? "" : "max-lg:hidden lg:border-l-0"}`}
        >
          <div className="flex h-full flex-col lg:w-(--side-width)" style={{ "--side-width": SIDE_WIDTH } as React.CSSProperties}>
            <div role="tablist" aria-label="Side panel" className="flex items-center gap-1 border-b border-border px-3 py-2">
              {(["details", "assistant"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={side === tab}
                  onClick={() => void toggleSide(tab)}
                  className="cursor-pointer rounded-md px-2.5 py-1 text-sm text-muted hover:text-fg aria-selected:bg-surface aria-selected:font-medium aria-selected:text-fg"
                >
                  {tab === "details" ? "Details" : "Assistant"}
                </button>
              ))}
              <button type="button" onClick={() => setSide(null)} className="ml-auto cursor-pointer rounded px-1.5 text-xs text-muted hover:text-fg">
                Close
              </button>
            </div>

            <div role="tabpanel" aria-label="Details" hidden={side !== "details"} className="min-h-0 flex-1 overflow-y-auto text-sm">
              <div className="divide-y divide-border px-5">
                <Section title="Visibility">
                  <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-border" role="group" aria-label="Visibility">
                    {(["public", "private"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={fields.visibility === v}
                        onClick={() => update({ visibility: v })}
                        className="cursor-pointer py-1.5 text-muted capitalize aria-pressed:bg-fg aria-pressed:text-bg"
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-[13px] text-muted">
                    {fields.visibility === "private" ? "Only you and the invited readers can open it." : "Visible to everyone once published."}
                  </p>
                </Section>

                {fields.visibility === "private" && (
                  <InvitesSection postId={id} invites={fields.invites} live={live} update={update} flush={flush} setError={setError} />
                )}

                <PublishingSection
                  live={live}
                  status={status}
                  publishedAt={publishedAt}
                  publishAt={publishAt}
                  publishing={publishing}
                  slug={fields.slug}
                  update={update}
                  onSchedule={schedulePublish}
                  onUnschedule={unschedule}
                />

                <Section title="Tags">
                  <ChipInput label="Tag" values={fields.tags} onChange={(tags) => update({ tags })} normalize={normalizeTag} max={8} suggestions={tagSuggestions} />
                </Section>

                <ProjectSection fields={fields} update={update} coverUploading={coverUploading} setCoverUploading={setCoverUploading} setError={setError} />

                <SeriesSection seriesId={fields.seriesId} seriesPosition={fields.seriesPosition} initialSeries={seriesList} update={update} setError={setError} />

                {/* What a narrow window's header has no room for (see the header). */}
                <div className="lg:hidden">
                  <Section title="More">
                    <div className="flex flex-wrap gap-2">
                      <a href={`/writing/${fields.slug}`} target="_blank" rel="noopener" className={secondaryButton}>
                        Preview
                      </a>
                      <Link href={`/admin/stats/${id}`} className={secondaryButton}>
                        Stats
                      </Link>
                      <button type="button" onClick={() => setHistoryOpen(true)} className={`${secondaryButton} md:hidden`}>
                        History
                      </button>
                    </div>
                  </Section>
                </div>

                <Section title="Danger zone">
                  <form
                    action={deletePostAction.bind(null, id)}
                    onSubmit={(e) => {
                      if (!confirm("Delete this post permanently?")) e.preventDefault();
                    }}
                  >
                    <button type="submit" className="cursor-pointer rounded-lg border border-border px-3 py-1.5 text-muted hover:border-accent hover:text-accent">
                      Delete post
                    </button>
                  </form>
                </Section>
              </div>
            </div>

            <div role="tabpanel" aria-label="Assistant" hidden={side !== "assistant"} className="min-h-0 flex-1 flex-col [&:not([hidden])]:flex">
              {brainstorm ? (
                <WriterPanel brainstorm={brainstorm} config={writer} layout="drawer" getDraft={draftSnapshot} onOutline={outlineInDraft ? applyOutline : undefined} onEdits={applyEdits} />
              ) : (
                side === "assistant" && <p className="p-5 text-sm text-muted">Loading…</p>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

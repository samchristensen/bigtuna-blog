"use client";

import type { Editor } from "@tiptap/core";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PostEditor } from "@/components/editor/post-editor";
import { ThemeToggle } from "@/components/theme-toggle";
import { isLive } from "@/lib/access";
import { callAction } from "@/lib/action-result";
import { WriterPanel, type BrainstormData } from "@/components/writer/writer-panel";
import { isEmptyDoc, type JSONContent } from "@/lib/editor/schema";
import { outlineToBlocks, type OutlineSection } from "@/lib/outline";
import type { AdminSeries } from "@/lib/posts";
import type { WriterConfig } from "@/lib/writer-models";
import { normalizeTag } from "@/lib/slug";
import { deletePostAction, markReviewedAction, openPostBrainstormAction, publishPostAction, schedulePostAction, unpublishPostAction } from "../../actions";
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

export function EditorShell({
  post: { id, content, status: initialStatus, publishedAt: initialPublishedAt, publishAt: initialPublishAt, version, ...initialFields },
  tagSuggestions,
  seriesList,
  writer,
}: {
  post: EditablePost;
  tagSuggestions: string[];
  seriesList: AdminSeries[];
  writer: WriterConfig;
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

  // The writing assistant's panel. Loaded on first open, then kept mounted (hidden when closed) so a
  // conversation or a spoken exchange survives closing it.
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [brainstorm, setBrainstorm] = useState<BrainstormData | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const docRef = useRef(initialContent);

  async function toggleAssistant() {
    if (assistantOpen) return setAssistantOpen(false);
    setAssistantOpen(true);
    if (brainstorm) return;
    const res = await callAction(openPostBrainstormAction(id));
    if (res.ok) setBrainstorm(res.brainstorm);
    else {
      setAssistantOpen(false);
      setError(res.error);
    }
  }
  const toggleRef = useRef(toggleAssistant);
  useEffect(() => {
    toggleRef.current = toggleAssistant;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        void toggleRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Puts outline sections at the end of the draft (or in place of an empty one) as headings and outline notes. */
  function insertOutline(sections: OutlineSection[]) {
    const editor = editorRef.current;
    if (!editor) return;
    if (status !== "draft") return setError("Outline notes go in drafts only. Unpublish first, or add the headings by hand.");
    const blocks = outlineToBlocks(sections);
    if (isEmptyDoc(editor.getJSON())) editor.chain().setContent({ type: "doc", content: blocks }, { emitUpdate: true }).focus("end").run();
    else editor.chain().insertContentAt(editor.state.doc.content.size, blocks).focus("end").scrollIntoView().run();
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
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-border bg-bg px-3 py-2.5 text-sm sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/admin" className="flex items-center gap-2 font-semibold no-underline">
            <i className="inline-block size-4 rounded-[50%_50%_50%_4px] bg-accent" aria-hidden />
            <span className="max-sm:hidden">bigtuna.dev</span>
          </Link>
          <span className="truncate text-muted max-sm:hidden">
            / admin /{" "}
            <Link href="/admin/posts" className="text-muted no-underline hover:text-fg">
              posts
            </Link>{" "}
            /
          </span>
          <Link href="/admin/posts" className="text-muted no-underline hover:text-fg sm:hidden">
            ← Posts
          </Link>
        </div>
        <div className="flex items-center gap-2.5 sm:gap-3.5">
          <span role="status" className={`flex items-center gap-1.5 whitespace-nowrap ${saveState === "error" ? "text-accent" : "text-muted"}`}>
            <span
              aria-hidden
              className={`size-[7px] rounded-full ${saveState === "saved" ? "bg-fg" : saveState === "error" ? "bg-accent" : "bg-muted"}`}
            />
            <span className="max-sm:sr-only">{statusLabel}</span>
          </span>
          <a href={`/writing/${fields.slug}`} target="_blank" rel="noopener" className={`${secondaryButton} max-sm:hidden`}>
            Preview
          </a>
          <Link href={`/admin/stats/${id}`} className={`${secondaryButton} max-sm:hidden`}>
            Stats
          </Link>
          <button type="button" onClick={() => setHistoryOpen(true)} className={secondaryButton}>
            History
          </button>
          <button type="button" onClick={toggleAssistant} aria-expanded={assistantOpen} className={secondaryButton} title="Writing assistant (⌘J)">
            Assistant
          </button>
          <button type="button" onClick={publish} disabled={publishing || saveState === "saving"} className={`${primaryButton} whitespace-nowrap`}>
            {publishing ? "…" : live ? "Unpublish" : status === "scheduled" ? "Publish now" : "Publish"}
          </button>
          <ThemeToggle />
        </div>
      </header>

      {historyOpen && <HistoryDrawer postId={id} flush={flush} onClose={() => setHistoryOpen(false)} />}

      {assistantOpen && !brainstorm && (
        <aside aria-label="Writing assistant" className="fixed inset-y-0 right-0 z-30 w-full border-l border-border bg-bg p-5 text-sm text-muted shadow-xl sm:w-[440px]">
          Loading…
        </aside>
      )}
      {brainstorm && (
        <aside
          aria-label="Writing assistant"
          className={`fixed inset-y-0 right-0 z-30 w-full flex-col border-l border-border bg-bg shadow-xl sm:w-[440px] ${assistantOpen ? "flex" : "hidden"}`}
        >
          <WriterPanel
            brainstorm={brainstorm}
            config={writer}
            layout="drawer"
            getDraft={() => ({ title: fields.title, description: fields.description, content: docRef.current })}
            onInsert={insertOutline}
            header={
              <button type="button" onClick={() => setAssistantOpen(false)} className="cursor-pointer rounded px-1.5 text-xs text-muted hover:text-fg">
                Close <kbd className="font-mono max-sm:hidden pointer-coarse:hidden">⌘J</kbd>
              </button>
            }
          />
        </aside>
      )}

      {error && (
        <p role="alert" className="border-b border-accent/40 bg-accent-soft px-5 py-2 text-sm text-accent">
          {error}
        </p>
      )}

      <div className="grid flex-1 lg:grid-cols-[1fr_300px]">
        <main className="min-w-0 px-4 pb-32 pt-10 sm:px-6 sm:pt-12 lg:pl-14">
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
            <PostEditor
              initialContent={initialContent}
              onChange={(doc) => {
                docRef.current = doc;
                onContent(doc);
              }}
              onBusyChange={setImageUploading}
              onEditor={(editor) => {
                editorRef.current = editor;
              }}
            />
          </div>
        </main>

        <aside className="border-t border-border p-5 text-sm lg:border-l lg:border-t-0">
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
              {fields.visibility === "private" ? "Only you and the readers listed below can open it." : "Visible to everyone once published."}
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

          <Section title="Danger zone" last>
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
        </aside>
      </div>
    </div>
  );
}

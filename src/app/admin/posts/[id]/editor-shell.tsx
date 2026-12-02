"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { PostEditor } from "@/components/editor/post-editor";
import { ThemeToggle } from "@/components/theme-toggle";
import { IMAGE_TYPES, type JSONContent } from "@/lib/editor/schema";
import type { AdminSeries } from "@/lib/posts";
import { normalizeStack, normalizeTag } from "@/lib/slug";
import { createSeriesAction, deletePostAction, publishPostAction, savePostAction, schedulePostAction, sendInviteAction, unpublishPostAction } from "../../actions";
import { HistoryDrawer } from "./history-drawer";

type Visibility = "public" | "private";
type Fields = {
  title: string;
  description: string;
  slug: string;
  visibility: Visibility;
  tags: string[];
  invites: string[];
  isProject: boolean;
  /** Empty string when unset; the server stores null. */
  repoUrl: string;
  liveUrl: string;
  stack: string[];
  coverImage: string | null;
  seriesId: string | null;
  seriesPosition: number | null;
};
type SaveState = "saved" | "dirty" | "saving" | "error";

export type EditablePost = Fields & {
  id: string;
  content: JSONContent;
  status: "draft" | "published" | "scheduled";
  publishedAt: string | null;
  /** ISO time a scheduled post goes live. */
  publishAt: string | null;
};

const AUTOSAVE_MS = 800;
const NEW_SERIES = "__new";
const scheduleFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const input =
  "w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-1";

export function EditorShell({ post, tagSuggestions, seriesList: initialSeries }: { post: EditablePost; tagSuggestions: string[]; seriesList: AdminSeries[] }) {
  const [fields, setFields] = useState<Fields>({
    title: post.title,
    description: post.description,
    slug: post.slug,
    visibility: post.visibility,
    tags: post.tags,
    invites: post.invites,
    isProject: post.isProject,
    repoUrl: post.repoUrl,
    liveUrl: post.liveUrl,
    stack: post.stack,
    coverImage: post.coverImage,
    seriesId: post.seriesId,
    seriesPosition: post.seriesPosition,
  });
  const [status, setStatus] = useState(post.status);
  const [publishAt, setPublishAt] = useState(post.publishAt);
  // Read once per page load; a scheduled post that goes live while the editor is open shows as live after a reload.
  const [loadedAt] = useState(() => Date.now());
  const live = status === "published" || (status === "scheduled" && !!publishAt && new Date(publishAt).getTime() <= loadedAt);
  const [scheduleDraft, setScheduleDraft] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); // image upload in flight
  const [publishing, setPublishing] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false); // cover upload in flight
  const [seriesList, setSeriesList] = useState(initialSeries);
  const [creatingSeries, setCreatingSeries] = useState(false);
  const [seriesDraft, setSeriesDraft] = useState("");
  const [inviteDraft, setInviteDraft] = useState("");
  const [sent, setSent] = useState<Record<string, "sending" | "sent">>({});

  // Refs hold the latest values so the debounced save never sees stale state.
  const fieldsRef = useRef(fields);
  const contentRef = useRef(post.content);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const dirty = useRef(false);
  const [initialContent] = useState(post.content);

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      if (!dirty.current) return true;
      dirty.current = false;
      setSaveState("saving");
      const res = await savePostAction(post.id, { ...fieldsRef.current, content: contentRef.current });
      if (!res.ok) {
        dirty.current = true;
        setSaveState("error");
        setError(res.error);
        return false;
      }
      setError(null);
      if (res.slug !== fieldsRef.current.slug && !dirty.current) {
        fieldsRef.current = { ...fieldsRef.current, slug: res.slug };
        setFields(fieldsRef.current);
      }
      setSaveState(dirty.current ? "dirty" : "saved");
      return true;
    });
    return chain.current;
  }, [post.id]);

  const schedule = useCallback(() => {
    dirty.current = true;
    setSaveState((s) => (s === "saving" ? s : "dirty"));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }, [flush]);

  const update = useCallback(
    (patch: Partial<Fields>) => {
      fieldsRef.current = { ...fieldsRef.current, ...patch };
      setFields(fieldsRef.current);
      schedule();
    },
    [schedule],
  );

  const onContent = useCallback(
    (doc: JSONContent) => {
      contentRef.current = doc;
      schedule();
    },
    [schedule],
  );

  // Warn before leaving with unsaved work.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current || busy) e.preventDefault();
    };
    addEventListener("beforeunload", onBeforeUnload);
    return () => removeEventListener("beforeunload", onBeforeUnload);
  }, [busy]);

  // Leaving through an in-app link (Posts, Stats) unmounts the editor: save pending changes now
  // instead of dropping them with the autosave timer.
  useEffect(
    () => () => {
      if (dirty.current) void flush();
    },
    [flush],
  );

  async function publish() {
    if (busy || coverBusy) return setError("Wait for the image upload to finish.");
    setPublishing(true);
    setError(null);
    if (await flush()) {
      const res = live ? await unpublishPostAction(post.id) : await publishPostAction(post.id);
      if (!res.ok) setError(res.error);
      else {
        setStatus(live ? "draft" : "published");
        setPublishAt(null);
        if ("slug" in res && typeof res.slug === "string") {
          fieldsRef.current = { ...fieldsRef.current, slug: res.slug };
          setFields(fieldsRef.current);
        }
      }
    }
    setPublishing(false);
  }

  async function schedulePublish() {
    if (busy || coverBusy) return setError("Wait for the image upload to finish.");
    const at = new Date(scheduleDraft);
    if (Number.isNaN(at.getTime())) return setError("Pick a date and time.");
    setPublishing(true);
    setError(null);
    if (await flush()) {
      const res = await schedulePostAction(post.id, at.toISOString());
      if (!res.ok) setError(res.error);
      else {
        setStatus("scheduled");
        setPublishAt(res.publishAt);
        setScheduleDraft("");
        fieldsRef.current = { ...fieldsRef.current, slug: res.slug };
        setFields(fieldsRef.current);
      }
    }
    setPublishing(false);
  }

  async function unschedule() {
    setPublishing(true);
    setError(null);
    const res = await unpublishPostAction(post.id);
    if (!res.ok) setError(res.error);
    else {
      setStatus("draft");
      setPublishAt(null);
    }
    setPublishing(false);
  }

  async function uploadCover(file: File) {
    setCoverBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch("/api/media", { method: "POST", body });
      const json = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !json?.url) throw new Error(json?.error ?? "Upload failed");
      update({ coverImage: json.url });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    }
    setCoverBusy(false);
  }

  function pickSeries(value: string) {
    if (value === NEW_SERIES) return setCreatingSeries(true);
    setCreatingSeries(false);
    if (!value) return update({ seriesId: null, seriesPosition: null });
    const chosen = seriesList.find((s) => s.id === value);
    // Joining a series appends this post to the end; changing nothing keeps its place.
    update({ seriesId: value, seriesPosition: value === fieldsRef.current.seriesId ? fieldsRef.current.seriesPosition : (chosen?.count ?? 0) + 1 });
  }

  async function createSeries() {
    setError(null);
    const res = await createSeriesAction(seriesDraft);
    if (!res.ok) return setError(res.error);
    setSeriesList((list) => [...list, res.series].sort((a, b) => a.title.localeCompare(b.title)));
    setCreatingSeries(false);
    setSeriesDraft("");
    update({ seriesId: res.series.id, seriesPosition: 1 });
  }

  function addInvite(raw: string) {
    const email = raw.trim().toLowerCase();
    if (!email) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("That doesn't look like an email address.");
    setError(null);
    update({ invites: [...new Set([...fieldsRef.current.invites, email])].slice(0, 50) });
    setInviteDraft("");
  }

  async function sendInvite(email: string) {
    setSent((s) => ({ ...s, [email]: "sending" }));
    setError(null);
    if (await flush()) {
      const res = await sendInviteAction(post.id, email);
      if (res.ok) {
        setSent((s) => ({ ...s, [email]: "sent" }));
        return;
      }
      setError(res.error);
    }
    setSent((s) => Object.fromEntries(Object.entries(s).filter(([key]) => key !== email)));
  }

  const statusLabel =
    saveState === "saving" ? "Saving…" : saveState === "dirty" ? "Unsaved changes" : saveState === "error" ? "Not saved" : "Saved";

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
          <span
            role="status"
            className={`flex items-center gap-1.5 whitespace-nowrap ${saveState === "error" ? "text-accent" : "text-muted"}`}
          >
            <span
              aria-hidden
              className={`size-[7px] rounded-full ${saveState === "saved" ? "bg-green-500" : saveState === "error" ? "bg-accent" : "bg-muted"}`}
            />
            <span className="max-sm:sr-only">{busy ? "Uploading image…" : statusLabel}</span>
          </span>
          <a
            href={`/writing/${fields.slug}`}
            target="_blank"
            rel="noopener"
            className="rounded-lg border border-border px-3 py-1.5 font-medium no-underline hover:border-muted max-sm:hidden"
          >
            Preview
          </a>
          <Link
            href={`/admin/stats/${post.id}`}
            className="rounded-lg border border-border px-3 py-1.5 font-medium no-underline hover:border-muted max-sm:hidden"
          >
            Stats
          </Link>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="cursor-pointer rounded-lg border border-border px-3 py-1.5 font-medium hover:border-muted"
          >
            History
          </button>
          <button
            type="button"
            onClick={publish}
            disabled={publishing || saveState === "saving"}
            className="cursor-pointer whitespace-nowrap rounded-lg border border-fg bg-fg px-3.5 py-1.5 font-medium text-bg disabled:opacity-60"
          >
            {publishing ? "…" : live ? "Unpublish" : status === "scheduled" ? "Publish now" : "Publish"}
          </button>
          <ThemeToggle />
        </div>
      </header>

      {historyOpen && <HistoryDrawer postId={post.id} flush={flush} onClose={() => setHistoryOpen(false)} />}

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
              onInput={(e) => {
                e.currentTarget.style.height = "auto";
                e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
              }}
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
            <PostEditor initialContent={initialContent} onChange={onContent} onBusyChange={setBusy} />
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
              {fields.visibility === "private"
                ? "Only you and the readers listed below can open it."
                : "Visible to everyone once published."}
            </p>
          </Section>

          {fields.visibility === "private" && (
            <Section title="Invited readers">
              <ul className="mb-2 grid gap-1.5">
                {fields.invites.map((email) => (
                  <li key={email} className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5">
                    <span className="min-w-0 truncate text-[13px]">{email}</span>
                    <span className="flex shrink-0 items-center gap-2 text-[13px]">
                      {live && (
                        <button
                          type="button"
                          disabled={sent[email] === "sending"}
                          onClick={() => sendInvite(email)}
                          className="cursor-pointer text-muted underline decoration-border underline-offset-4 hover:text-fg disabled:opacity-60"
                        >
                          {sent[email] === "sent" ? "Sent" : sent[email] === "sending" ? "Sending…" : "Email"}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${email}`}
                        className="cursor-pointer text-muted hover:text-fg"
                        onClick={() => update({ invites: fields.invites.filter((x) => x !== email) })}
                      >
                        ×
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
              <input
                value={inviteDraft}
                type="email"
                onChange={(e) => setInviteDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addInvite(inviteDraft);
                  }
                }}
                placeholder="Add email, press Enter"
                aria-label="Add reader email"
                className={input}
              />
              <p className="mt-1.5 text-[13px] text-muted">
                {live ? "Use Email to send someone the link." : "Publish to send invitations."}
              </p>
            </Section>
          )}

          <Section title="Publishing">
            <p className="text-muted">
              {live ? (
                <>
                  Published
                  {post.publishedAt && status === "published" && (
                    <time suppressHydrationWarning dateTime={post.publishedAt}>
                      {` · since ${new Date(post.publishedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`}
                    </time>
                  )}
                </>
              ) : status === "scheduled" && publishAt ? (
                <>
                  Scheduled for{" "}
                  <time suppressHydrationWarning dateTime={publishAt} className="text-fg">
                    {scheduleFormat.format(new Date(publishAt))}
                  </time>
                </>
              ) : (
                "Draft"
              )}
            </p>
            {!live && (
              <div className="mt-3">
                <label className="block text-[13px] text-muted">
                  {status === "scheduled" ? "Reschedule" : "Schedule for later"}
                  <input
                    type="datetime-local"
                    value={scheduleDraft}
                    onChange={(e) => setScheduleDraft(e.target.value)}
                    className={`${input} mt-1 text-fg`}
                  />
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={schedulePublish}
                    disabled={publishing || !scheduleDraft}
                    className="cursor-pointer rounded-lg border border-border px-3 py-1.5 hover:border-muted disabled:opacity-60"
                  >
                    Schedule
                  </button>
                  {status === "scheduled" && (
                    <button type="button" onClick={unschedule} disabled={publishing} className="cursor-pointer text-[13px] text-muted underline decoration-border underline-offset-4 hover:text-fg">
                      Cancel schedule
                    </button>
                  )}
                </div>
                <p suppressHydrationWarning className="mt-1.5 text-[13px] text-muted">
                  In your time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).
                </p>
              </div>
            )}
            <label className="mt-3 block text-[13px] text-muted">
              Slug
              <input
                value={fields.slug}
                onChange={(e) => update({ slug: e.target.value.toLowerCase() })}
                className={`${input} mt-1 font-mono text-[13px] text-fg`}
                spellCheck={false}
              />
            </label>
            {fields.slug.startsWith("untitled-") && (
              <p className="mt-1.5 text-[13px] text-muted">Becomes the title when you publish.</p>
            )}
          </Section>

          <Section title="Tags">
            <ChipInput label="Tag" values={fields.tags} onChange={(tags) => update({ tags })} normalize={normalizeTag} max={8} suggestions={tagSuggestions} />
          </Section>

          <Section title="Project">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                role="switch"
                checked={fields.isProject}
                onChange={(e) => update({ isProject: e.target.checked })}
                className="size-4 accent-accent"
              />
              This is a project
            </label>
            {fields.isProject && (
              <div className="mt-3 grid gap-3">
                <UrlField label="Repo URL" value={fields.repoUrl} onChange={(repoUrl) => update({ repoUrl })} />
                <UrlField label="Live URL" value={fields.liveUrl} onChange={(liveUrl) => update({ liveUrl })} />
                <div>
                  <p className="mb-1 text-[13px] text-muted">Stack</p>
                  <ChipInput label="Stack" values={fields.stack} onChange={(stack) => update({ stack })} normalize={(s) => normalizeStack([s])[0] ?? ""} max={12} />
                </div>
                <div>
                  <p className="mb-1 text-[13px] text-muted">Cover image</p>
                  {fields.coverImage && (
                    // eslint-disable-next-line @next/next/no-img-element -- same-origin gated upload, shown as-is
                    <img src={fields.coverImage} alt="Cover preview" className="mb-2 aspect-video w-full rounded-lg border border-border object-cover" />
                  )}
                  <div className="flex items-center gap-3 text-[13px]">
                    <label className="cursor-pointer rounded-lg border border-border px-3 py-1.5 hover:border-muted">
                      {coverBusy ? "Uploading…" : fields.coverImage ? "Replace" : "Upload image"}
                      <input
                        type="file"
                        accept={IMAGE_TYPES.join(",")}
                        disabled={coverBusy}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) void uploadCover(file);
                        }}
                      />
                    </label>
                    {fields.coverImage && (
                      <button type="button" className="cursor-pointer text-muted underline decoration-border underline-offset-4 hover:text-fg" onClick={() => update({ coverImage: null })}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </Section>

          <Section title="Series">
            <select
              aria-label="Series"
              value={creatingSeries ? NEW_SERIES : (fields.seriesId ?? "")}
              onChange={(e) => pickSeries(e.target.value)}
              className={input}
            >
              <option value="">Not in a series</option>
              {seriesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
              <option value={NEW_SERIES}>New series…</option>
            </select>
            {creatingSeries && (
              <div className="mt-2 flex gap-2">
                <input
                  value={seriesDraft}
                  onChange={(e) => setSeriesDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void createSeries();
                    }
                  }}
                  maxLength={120}
                  placeholder="Series name"
                  aria-label="New series name"
                  className={input}
                />
                <button type="button" onClick={() => void createSeries()} className="cursor-pointer rounded-lg border border-border px-3 text-[13px] hover:border-muted">
                  Create
                </button>
              </div>
            )}
            {fields.seriesId && !creatingSeries && (
              <label className="mt-3 block text-[13px] text-muted">
                Position in series
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={fields.seriesPosition ?? ""}
                  onChange={(e) => update({ seriesPosition: e.target.value ? Math.min(999, Math.max(1, Math.round(Number(e.target.value)))) : null })}
                  className={`${input} mt-1 text-fg`}
                />
              </label>
            )}
            <p className="mt-1.5 text-[13px] text-muted">Readers only see the parts they can read.</p>
          </Section>

          <Section title="Danger zone" last>
            <form
              action={deletePostAction.bind(null, post.id)}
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

function Section({ title, children, last }: { title: string; children: React.ReactNode; last?: boolean }) {
  return (
    <section className={last ? "" : "mb-5 border-b border-border pb-5"}>
      <h2 className="mb-2.5 font-mono text-[11px] font-medium uppercase tracking-wider text-muted">{title}</h2>
      {children}
    </section>
  );
}

/** Chips plus a text box: Enter or a comma adds, Backspace on an empty box removes the last. */
function ChipInput({
  label,
  values,
  onChange,
  normalize,
  max,
  suggestions,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  normalize: (raw: string) => string;
  max: number;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");
  const listId = useId();

  function add(raw: string) {
    const names = raw.split(",").map(normalize).filter(Boolean);
    if (names.length) onChange([...new Set([...values, ...names])].slice(0, max));
    setDraft("");
  }

  return (
    <>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {values.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-0.5 text-[12.5px]">
            {v}
            <button
              type="button"
              aria-label={`Remove ${label.toLowerCase()} ${v}`}
              className="cursor-pointer text-muted hover:text-fg"
              onClick={() => onChange(values.filter((x) => x !== v))}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <input
        value={draft}
        list={suggestions ? listId : undefined}
        onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && values.length) {
            onChange(values.slice(0, -1));
          }
        }}
        onBlur={() => add(draft)}
        placeholder={`Add ${label.toLowerCase()}, press Enter`}
        aria-label={`Add ${label.toLowerCase()}`}
        className={input}
      />
      {suggestions && (
        <datalist id={listId}>
          {suggestions
            .filter((s) => !values.includes(s))
            .map((s) => (
              <option key={s} value={s} />
            ))}
        </datalist>
      )}
    </>
  );
}

const isHttps = (v: string) => v === "" || /^https:\/\/\S+$/.test(v);

function UrlField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const bad = !isHttps(value.trim());
  return (
    <label className="block text-[13px] text-muted">
      {label}
      <input
        type="url"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://"
        aria-invalid={bad}
        className={`${input} mt-1 text-fg`}
        spellCheck={false}
      />
      {bad && <span className="mt-1 block text-accent">Use a full https:// link. Saves fail until it is.</span>}
    </label>
  );
}

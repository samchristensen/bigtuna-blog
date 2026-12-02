"use client";

import { useState } from "react";
import { uploadImage } from "@/components/editor/uploads";
import { callAction } from "@/lib/action-result";
import { IMAGE_TYPES } from "@/lib/editor/schema";
import type { AdminSeries } from "@/lib/posts";
import { normalizeStack } from "@/lib/slug";
import { createSeriesAction, sendInviteAction } from "../../actions";
import { field, secondaryButton } from "../../classes";
import { ChipInput, UrlField } from "./fields";
import type { PostFields } from "./use-autosave";

/* The editor sidebar's sections. Each edits its fields through `update`, which autosaves. */

type Update = (patch: Partial<PostFields>) => void;
type SetError = (error: string | null) => void;

const NEW_SERIES = "__new";
const scheduleFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const quietButton = "cursor-pointer text-muted underline decoration-border underline-offset-4 hover:text-fg disabled:opacity-60";

export function Section({ title, children, last }: { title: string; children: React.ReactNode; last?: boolean }) {
  return (
    <section className={last ? "" : "mb-5 border-b border-border pb-5"}>
      <h2 className="mb-2.5 font-mono text-[11px] font-medium uppercase tracking-wider text-muted">{title}</h2>
      {children}
    </section>
  );
}

export function PublishingSection({
  live,
  status,
  publishedAt,
  publishAt,
  publishing,
  slug,
  update,
  onSchedule,
  onUnschedule,
}: {
  live: boolean;
  status: "draft" | "published" | "scheduled";
  publishedAt: string | null;
  publishAt: string | null;
  publishing: boolean;
  slug: string;
  update: Update;
  /** Schedules for a `datetime-local` value; resolves to whether it worked. */
  onSchedule: (local: string) => Promise<boolean>;
  onUnschedule: () => void;
}) {
  const [draft, setDraft] = useState("");

  return (
    <Section title="Publishing">
      <p className="text-muted">
        {live ? (
          <>
            Published
            {publishedAt && status === "published" && (
              <time suppressHydrationWarning dateTime={publishedAt}>
                {` · since ${new Date(publishedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`}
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
            <input type="datetime-local" value={draft} onChange={(e) => setDraft(e.target.value)} className={`${field} mt-1 text-fg`} />
          </label>
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={async () => {
                if (await onSchedule(draft)) setDraft("");
              }}
              disabled={publishing || !draft}
              className={secondaryButton}
            >
              Schedule
            </button>
            {status === "scheduled" && (
              <button type="button" onClick={onUnschedule} disabled={publishing} className={`${quietButton} text-[13px]`}>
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
          value={slug}
          onChange={(e) => update({ slug: e.target.value.toLowerCase() })}
          className={`${field} mt-1 font-mono text-[13px] text-fg`}
          spellCheck={false}
        />
      </label>
      {slug.startsWith("untitled-") && <p className="mt-1.5 text-[13px] text-muted">Becomes the title when you publish.</p>}
    </Section>
  );
}

/** Readers of a private post. Once it is live, each can be emailed the link (after pending edits are saved). */
export function InvitesSection({
  postId,
  invites,
  live,
  update,
  flush,
  setError,
}: {
  postId: string;
  invites: string[];
  live: boolean;
  update: Update;
  flush: () => Promise<boolean>;
  setError: SetError;
}) {
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<Record<string, "sending" | "sent">>({});

  function addInvite(raw: string) {
    const email = raw.trim().toLowerCase();
    if (!email) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("That doesn't look like an email address.");
    setError(null);
    update({ invites: [...new Set([...invites, email])].slice(0, 50) });
    setDraft("");
  }

  async function sendInvite(email: string) {
    setSent((s) => ({ ...s, [email]: "sending" }));
    setError(null);
    let ok = false;
    try {
      if (!(await flush())) return;
      const res = await callAction(sendInviteAction(postId, email));
      if (!res.ok) return setError(res.error);
      ok = true;
    } finally {
      setSent((s) => (ok ? { ...s, [email]: "sent" } : Object.fromEntries(Object.entries(s).filter(([key]) => key !== email))));
    }
  }

  return (
    <Section title="Invited readers">
      <ul className="mb-2 grid gap-1.5">
        {invites.map((email) => (
          <li key={email} className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5">
            <span className="min-w-0 truncate text-[13px]">{email}</span>
            <span className="flex shrink-0 items-center gap-2 text-[13px]">
              {live && (
                <button
                  type="button"
                  disabled={sent[email] === "sending"}
                  onClick={() => sendInvite(email)}
                  className={quietButton}
                >
                  {sent[email] === "sent" ? "Sent" : sent[email] === "sending" ? "Sending…" : "Email"}
                </button>
              )}
              <button
                type="button"
                aria-label={`Remove ${email}`}
                className="cursor-pointer text-muted hover:text-fg"
                onClick={() => update({ invites: invites.filter((x) => x !== email) })}
              >
                ×
              </button>
            </span>
          </li>
        ))}
      </ul>
      <input
        value={draft}
        type="email"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addInvite(draft);
          }
        }}
        placeholder="Add email, press Enter"
        aria-label="Add reader email"
        className={field}
      />
      <p className="mt-1.5 text-[13px] text-muted">{live ? "Use Email to send someone the link." : "Publish to send invitations."}</p>
    </Section>
  );
}

export function ProjectSection({
  fields,
  update,
  coverUploading,
  setCoverUploading,
  setError,
}: {
  fields: Pick<PostFields, "isProject" | "repoUrl" | "liveUrl" | "stack" | "coverImage">;
  update: Update;
  coverUploading: boolean;
  setCoverUploading: (uploading: boolean) => void;
  setError: SetError;
}) {
  async function uploadCover(file: File) {
    setCoverUploading(true);
    setError(null);
    try {
      update({ coverImage: (await uploadImage(file)).url });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setCoverUploading(false);
    }
  }

  return (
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
              <label className={secondaryButton}>
                {coverUploading ? "Uploading…" : fields.coverImage ? "Replace" : "Upload image"}
                <input
                  type="file"
                  accept={IMAGE_TYPES.join(",")}
                  disabled={coverUploading}
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void uploadCover(file);
                  }}
                />
              </label>
              {fields.coverImage && (
                <button type="button" className={quietButton} onClick={() => update({ coverImage: null })}>
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}

export function SeriesSection({
  seriesId,
  seriesPosition,
  initialSeries,
  update,
  setError,
}: {
  seriesId: string | null;
  seriesPosition: number | null;
  initialSeries: AdminSeries[];
  update: Update;
  setError: SetError;
}) {
  const [seriesList, setSeriesList] = useState(initialSeries);
  const [naming, setNaming] = useState(false); // "New series…" picked: the name box is open
  const [draft, setDraft] = useState("");
  const [creating, setCreating] = useState(false);

  function pickSeries(value: string) {
    if (value === NEW_SERIES) return setNaming(true);
    setNaming(false);
    if (!value) return update({ seriesId: null, seriesPosition: null });
    const chosen = seriesList.find((s) => s.id === value);
    // Joining a series appends this post to the end; changing nothing keeps its place.
    update({ seriesId: value, seriesPosition: value === seriesId ? seriesPosition : (chosen?.count ?? 0) + 1 });
  }

  async function createSeries() {
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await callAction(createSeriesAction(draft));
      if (!res.ok) return setError(res.error);
      setSeriesList((list) => [...list, res.series].sort((a, b) => a.title.localeCompare(b.title)));
      setNaming(false);
      setDraft("");
      update({ seriesId: res.series.id, seriesPosition: 1 });
    } finally {
      setCreating(false);
    }
  }

  return (
    <Section title="Series">
      <select aria-label="Series" value={naming ? NEW_SERIES : (seriesId ?? "")} onChange={(e) => pickSeries(e.target.value)} className={field}>
        <option value="">Not in a series</option>
        {seriesList.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title}
          </option>
        ))}
        <option value={NEW_SERIES}>New series…</option>
      </select>
      {naming && (
        <div className="mt-2 flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void createSeries();
              }
            }}
            maxLength={120}
            placeholder="Series name"
            aria-label="New series name"
            className={field}
          />
          <button type="button" onClick={() => void createSeries()} disabled={creating} className={secondaryButton}>
            {creating ? "Creating…" : "Create"}
          </button>
        </div>
      )}
      {seriesId && !naming && (
        <label className="mt-3 block text-[13px] text-muted">
          Position in series
          <input
            type="number"
            min={1}
            max={999}
            value={seriesPosition ?? ""}
            onChange={(e) => update({ seriesPosition: e.target.value ? Math.min(999, Math.max(1, Math.round(Number(e.target.value)))) : null })}
            className={`${field} mt-1 text-fg`}
          />
        </label>
      )}
      <p className="mt-1.5 text-[13px] text-muted">Readers only see the parts they can read.</p>
    </Section>
  );
}

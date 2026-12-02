"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PostEditor } from "@/components/editor/post-editor";
import type { JSONContent } from "@/lib/editor/schema";
import type { SiteContent } from "@/lib/site-content";
import { saveSiteContentAction } from "@/app/admin/actions";

type DocField = "homeIntro" | "homeMore" | "about";
type SaveState = "saved" | "dirty" | "saving";

/**
 * Edits the site copy. Unlike posts there is no draft: whatever is saved is live, so it saves on
 * the Save button (or ⌘S), never on its own.
 */
export function SiteContentForm({ initial }: { initial: SiteContent }) {
  // Editors read their document once on mount; edits live in `latest` until saved.
  const [docs] = useState(initial);
  const latest = useRef(initial);
  const edits = useRef(0); // bumped on every change, so a save that raced an edit stays "dirty"
  const [now, setNow] = useState(initial.homeNow);
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<Partial<Record<DocField, boolean>>>({});
  const busy = Object.values(uploading).some(Boolean);

  function change(patch: Partial<SiteContent>) {
    latest.current = { ...latest.current, ...patch };
    edits.current++;
    setState((s) => (s === "saving" ? s : "dirty"));
  }

  async function save() {
    if (state !== "dirty") return;
    if (busy) return setError("Wait for the image upload to finish.");
    const version = edits.current;
    setState("saving");
    setError(null);
    const res = await saveSiteContentAction(latest.current);
    if (!res.ok) setError(res.error);
    setState(res.ok && edits.current === version ? "saved" : "dirty");
  }

  // Latest `save` for the ⌘S listener and the unload guard, which are registered once.
  const saveRef = useRef(save);
  const guard = useRef({ state, busy });
  useEffect(() => {
    saveRef.current = save;
    guard.current = { state, busy };
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        void saveRef.current();
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (guard.current.state !== "saved" || guard.current.busy) e.preventDefault();
    };
    addEventListener("keydown", onKey);
    addEventListener("beforeunload", onBeforeUnload);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  const editor = (field: DocField, label: string) => (
    <div className="rounded-lg border border-border px-4 pt-3 pb-1 md:pl-14">
      <PostEditor
        compact
        label={label}
        initialContent={docs[field]}
        onChange={(doc: JSONContent) => change({ [field]: doc })}
        onBusyChange={(b) => setUploading((u) => ({ ...u, [field]: b }))}
      />
    </div>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Section title="Home: intro" hint={<>Under “Hey, I&apos;m Sam.” on the <PageLink href="/">home page</PageLink>.</>}>
        {editor("homeIntro", "Home intro")}
      </Section>
      <Section title="Home: More about me" hint="Shown when a reader opens “More about me”. Leave it empty to hide the toggle.">
        {editor("homeMore", "More about me")}
      </Section>
      <Section title="Home: Right now" hint="One line after “Right now:”. Leave it empty to hide it.">
        <input
          value={now}
          onChange={(e) => {
            setNow(e.target.value);
            change({ homeNow: e.target.value });
          }}
          maxLength={200}
          placeholder="building this site from scratch."
          aria-label="Right now"
          className="w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-1"
        />
      </Section>
      <Section title="About page" hint={<>Everything under the heading on <PageLink href="/about">/about</PageLink>.</>}>
        {editor("about", "About page")}
      </Section>

      <div className="sticky bottom-0 -mx-4 mt-8 flex items-center justify-end gap-4 border-t border-border bg-bg px-4 py-3 sm:mx-0 sm:px-0">
        <p aria-live="polite" className={`mr-auto text-sm ${error ? "text-accent" : "text-muted"}`}>
          {error ?? (state === "saving" ? "Saving…" : state === "dirty" ? "Unsaved changes" : "Saved. This is what the site shows.")}
        </p>
        <button
          type="submit"
          disabled={state !== "dirty" || busy}
          className="cursor-pointer rounded-lg border border-fg bg-fg px-4 py-2.5 text-sm font-medium text-bg disabled:cursor-default disabled:opacity-60"
        >
          {state === "saving" ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

function Section({ title, hint, children }: { title: string; hint: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-8 first:mt-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mb-3 mt-0.5 text-sm text-muted">{hint}</p>
      {children}
    </section>
  );
}

function PageLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} target="_blank" className="underline decoration-border underline-offset-4 hover:text-fg">
      {children}
    </Link>
  );
}

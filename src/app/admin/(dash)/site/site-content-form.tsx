"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PostEditor } from "@/components/editor/post-editor";
import { saveSiteContentAction } from "@/app/admin/actions";
import { field, primaryButton } from "@/app/admin/classes";
import { SITE_LINE_MAX } from "@/content/site";
import { callAction } from "@/lib/action-result";
import type { JSONContent } from "@/lib/editor/schema";
import type { SiteContent } from "@/lib/site-content";

type DocField = "homeIntro" | "homeMore" | "about";
type LineField = "greeting" | "aboutCardTitle" | "footerTagline";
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
    let saved = false;
    try {
      const res = await callAction(saveSiteContentAction(latest.current));
      if (res.ok) saved = true;
      else setError(res.error);
    } finally {
      setState(saved && edits.current === version ? "saved" : "dirty");
    }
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

  const editor = (key: DocField, label: string) => (
    <div className="rounded-lg border border-border px-4 pt-3 pb-1 md:pl-14">
      <PostEditor
        compact
        label={label}
        initialContent={docs[key]}
        onChange={(doc: JSONContent) => change({ [key]: doc })}
        onBusyChange={(b) => setUploading((u) => ({ ...u, [key]: b }))}
      />
    </div>
  );

  const line = (key: LineField, label: string) => (
    <input
      type="text"
      aria-label={label}
      defaultValue={docs[key]}
      maxLength={SITE_LINE_MAX}
      required
      onChange={(e) => change({ [key]: e.target.value })}
      className={`${field} text-[15px]`}
    />
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Section title="Home: greeting" hint={<>The big hello at the top of the <PageLink href="/">home page</PageLink>. Its last word gets the hand-drawn underline.</>}>
        {line("greeting", "Greeting")}
      </Section>
      <Section title="Home: intro" hint="A line or two under the greeting.">
        {editor("homeIntro", "Home intro")}
      </Section>
      <Section title="About card" hint="The card under the home intro that links to About: its heading, then a sentence or two. The text shows two lines at most (links inside it are not clickable there); the full story goes on the About page. Leave the text empty for just the heading.">
        <div className="space-y-3">
          {line("aboutCardTitle", "About card heading")}
          {editor("homeMore", "About card text")}
        </div>
      </Section>
      <Section title="About page" hint={<>Everything under the heading on <PageLink href="/about">/about</PageLink>.</>}>
        {editor("about", "About page")}
      </Section>
      <Section title="Footer line" hint="The joke after the copyright at the bottom of every page.">
        {line("footerTagline", "Footer line")}
      </Section>

      <div className="sticky bottom-0 -mx-4 mt-8 flex items-center justify-end gap-4 border-t border-border bg-bg px-4 py-3 sm:mx-0 sm:px-0">
        <p aria-live="polite" className={`mr-auto text-sm ${error ? "text-accent" : "text-muted"}`}>
          {error ?? (state === "saving" ? "Saving…" : state === "dirty" ? "Unsaved changes" : "Saved. This is what the site shows.")}
        </p>
        <button type="submit" disabled={state !== "dirty" || busy} className={`${primaryButton} disabled:cursor-default`}>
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

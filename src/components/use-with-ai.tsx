"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { APP_LINKS, CLI_CLIENTS, type Access } from "@/lib/agent-install";

// The home page teaser line. Edit these two strings to change the wording.
const TEASER = "Want to read along with your AI? I'd recommend just reading it yourself, but";
const TEASER_LINK = "here you go";

const pill = "cursor-pointer rounded-full border px-3 py-1 text-[13px] font-medium transition-colors";
const pillOn = "border-fg bg-fg text-bg";
const pillOff = "border-border text-muted hover:border-fg hover:text-fg";

/**
 * "Read with your AI" under the About card: a quiet line that opens a <dialog> showing how to plug the
 * site's MCP server (/mcp/public, or /mcp/private to sign in for invited posts) into an assistant:
 * a terminal command per client, one-click links for the apps, and llms-full.txt for anything else.
 * The commands and links live in lib/agent-install.ts.
 */
export function UseWithAi({ origin, className = "" }: { origin: string; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [access, setAccess] = useState<Access>("public");
  const [clientId, setClientId] = useState(CLI_CLIENTS[0].id);
  const titleId = useId();
  const tabsId = useId();
  const url = `${origin}/mcp/${access}`;
  const client = CLI_CLIENTS.find((c) => c.id === clientId) ?? CLI_CLIENTS[0];
  const lines = client.lines(url, access);

  // Close when hidden: visited routes stay in the DOM (<Activity>), and an open modal would keep the page inert.
  useLayoutEffect(() => {
    const d = dialog.current;
    return () => d?.close();
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className={`group flex cursor-pointer items-center gap-2 text-[14px] text-muted transition-colors hover:text-fg ${className}`}
      >
        <span aria-hidden className="rounded-[5px] border border-border bg-surface px-1.5 py-px font-mono text-[11px] text-accent">
          &gt;_
        </span>
        <span>
          {TEASER} <span className="underline decoration-border underline-offset-4 group-hover:decoration-accent">{TEASER_LINK}</span>
        </span>
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
        className="m-auto w-[min(600px,calc(100vw-1.5rem))] max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-2xl border border-border bg-bg p-0 text-fg shadow-2xl backdrop:bg-bg/70 backdrop:backdrop-blur-sm"
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id={titleId} className="font-display text-[22px] font-bold leading-tight tracking-[-0.02em]">
              Read along with your AI
            </h2>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className="-mt-1 -mr-1 cursor-pointer rounded-lg px-2 py-1 text-[20px] leading-none text-muted hover:text-fg">
              ×
            </button>
          </div>
          <p className="mt-1.5 text-[15px] leading-snug text-muted">
            This site is an MCP server. Add it to your assistant and ask it to summarize, search or compare my posts.
          </p>

          <div role="radiogroup" aria-label="Which posts" className="mt-4 inline-flex rounded-full border border-border p-0.5 text-[13px]">
            {(
              [
                ["public", "Public posts"],
                ["private", "Public + my invites"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={access === value}
                onClick={() => setAccess(value)}
                className={`cursor-pointer rounded-full px-3 py-1 font-medium transition-colors ${access === value ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[13px] text-muted">
            {access === "public" ? "No sign-in." : "Your assistant signs you in with Google or GitHub, then sees the private posts you're invited to."}
          </p>

          <div role="tablist" aria-label="Assistant" className="mt-5 flex flex-wrap gap-1.5">
            {CLI_CLIENTS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                id={`${tabsId}-${c.id}`}
                aria-selected={c.id === client.id}
                aria-controls={`${tabsId}-panel`}
                onClick={() => setClientId(c.id)}
                className={`${pill} ${c.id === client.id ? pillOn : pillOff}`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${client.id}`} className="mt-3">
            <div className="overflow-hidden rounded-xl border border-border bg-surface">
              <div className="flex items-center justify-between gap-3 border-b border-border py-1.5 pr-1.5 pl-3.5">
                <span className="flex items-center gap-1.5" aria-hidden>
                  <span className="size-2 rounded-full bg-border" />
                  <span className="size-2 rounded-full bg-border" />
                  <span className="size-2 rounded-full bg-border" />
                  <span className="ml-1.5 font-mono text-[11px] text-muted">terminal</span>
                </span>
                <CopyButton text={lines.join("\n")} label={`Copy the ${client.label} command`} />
              </div>
              <pre className="overflow-x-auto px-3.5 py-3 font-mono text-[12.5px] leading-relaxed">
                {lines.map((l) => (
                  <div key={l}>
                    <span aria-hidden className="select-none text-muted">
                      ${" "}
                    </span>
                    {l}
                  </div>
                ))}
              </pre>
            </div>
            <p className="mt-2 text-[13px] text-muted">
              {client.note(access)}{" "}
              <a href={client.docs} target="_blank" rel="noopener noreferrer" className="underline decoration-border underline-offset-4 hover:text-fg hover:decoration-accent">
                {client.label} docs
              </a>
            </p>
          </div>

          <h3 className="mt-6 font-mono text-[11px] font-medium tracking-wider text-muted uppercase">Or add it in an app</h3>
          <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {APP_LINKS.map((a) => (
              <li key={a.id}>
                <AppButton label={a.label} hint={a.hint} href={a.href(url)} copyFirst={a.copyFirst ? url : undefined} />
              </li>
            ))}
          </ul>

          <div className="mt-6 flex items-center gap-2 rounded-xl border border-dashed border-border py-2 pr-2 pl-3.5">
            <span className="shrink-0 font-mono text-[11px] text-muted uppercase">URL</span>
            <code className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{url}</code>
            <CopyButton text={url} label="Copy the server URL" />
          </div>
          <p className="mt-3 text-[13px] leading-snug text-muted">
            No MCP? Give any assistant{" "}
            <a href="/llms-full.txt" className="underline decoration-border underline-offset-4 hover:text-fg hover:decoration-accent">
              {origin.replace(/^https?:\/\//, "")}/llms-full.txt
            </a>
            : every public post in one file.
          </p>
        </div>
      </dialog>
    </>
  );
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function CopyButton({ text, label, className = "" }: { text: string; label: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        setState((await copy(text)) ? "copied" : "failed");
        setTimeout(() => setState("idle"), 1600);
      }}
      className={`shrink-0 cursor-pointer rounded-lg border border-border bg-bg px-2.5 py-1 text-[12px] font-medium transition-colors hover:border-fg ${state === "copied" ? "text-accent" : "text-fg"} ${className}`}
    >
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Select it" : "Copy"}</span>
    </button>
  );
}

function AppButton({ label, hint, href, copyFirst }: { label: string; hint: string; href: string; copyFirst?: string }) {
  const [copied, setCopied] = useState(false);
  const web = href.startsWith("https:");
  return (
    <a
      href={href}
      title={hint}
      {...(web ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      onClick={async () => {
        // The click still opens the page; copying first puts the URL on the clipboard for ChatGPT's form.
        if (copyFirst && (await copy(copyFirst))) setCopied(true);
      }}
      className="flex h-full flex-col rounded-xl border border-border px-3 py-2 no-underline transition-colors hover:border-accent/60 hover:bg-surface"
    >
      <span className="text-[14px] font-medium">
        {label} <span aria-hidden className="text-muted">{web ? "↗" : "→"}</span>
      </span>
      <span className="mt-0.5 text-[12px] leading-snug text-muted">{copied ? "URL copied. Paste it in." : hint}</span>
    </a>
  );
}

"use client";

import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isTextUIPart, isToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";
import { clearConversationAction, saveOutlineAction } from "@/app/admin/actions";
import { secondaryButton } from "@/app/admin/classes";
import { callAction } from "@/lib/action-result";
import type { ProposedEdit } from "@/lib/edits";
import type { JSONContent } from "@/lib/editor/schema";
import { partialOutline, type Outline } from "@/lib/outline";
import { DEFAULT_PERSONA, PERSONA_IDS, PERSONAS, type Persona } from "@/lib/personas";
import type { WriterConfig } from "@/lib/writer-models";
import { OutlineView } from "./outline-view";
import { useVoice } from "./use-voice";
import { iconButton, VoiceMenu } from "./voice-menu";

export type BrainstormData = { id: string; messages: UIMessage[]; outline: Outline };
/** The post as it is on screen. `outline` is set while the outline lives in the draft (drafts only). */
export type DraftSnapshot = { title: string; description: string; content: JSONContent; outline?: Outline };

const textOf = (m: UIMessage) => m.parts.filter(isTextUIPart).map((p) => p.text).join("");

type OutlineCall = { id: string; done: boolean; outline: Outline };

/** The assistant's outline updates in this session, oldest first: finished ones (with section ids) and the one being written. */
function outlineCalls(messages: UIMessage[], before: Set<string>): OutlineCall[] {
  return messages.flatMap((m) =>
    m.parts.flatMap((part): OutlineCall[] => {
      if (part.type !== "tool-update_outline" || !isToolUIPart(part) || before.has(part.toolCallId)) return [];
      const done = part.state === "output-available";
      // The finished output is the outline with section ids ({ outline }); the input streams as { sections }.
      const outline = partialOutline(done ? { sections: (part.output as { outline?: unknown } | undefined)?.outline } : part.input);
      return outline ? [{ id: part.toolCallId, done, outline }] : [];
    }),
  );
}

/** Fields emptied while editing are dropped (points) or named (headings), so the outline stays valid. */
const tidy = (outline: Outline): Outline =>
  outline.map((s) => ({ ...s, heading: s.heading.trim() || "Untitled section", points: s.points.map((p) => p.trim()).filter(Boolean) }));

const TOOL_LABELS: Record<string, [busy: string, done: string]> = {
  update_outline: ["Writing the outline…", "Updated the outline"],
  search_my_posts: ["Searching your posts…", "Searched your posts"],
  name_idea: ["Naming the idea…", "Named the idea"],
  propose_edits: ["Proposing edits…", "Proposed edits"],
};

/**
 * The writing assistant: a conversation with one of the personas, an outline the assistant keeps
 * current, and a talk mode (listen, answer, read the answer aloud, listen again). With `onOutline` the
 * outline lives in the draft: each finished update goes to the editor and the panel shows only the chat.
 * Otherwise it shows the outline, stacked above the chat (`drawer`) or beside it (`page`, /admin/ideas/[id]).
 */
export function WriterPanel({
  brainstorm,
  config,
  layout,
  getDraft,
  onOutline,
  onEdits,
}: {
  brainstorm: BrainstormData;
  config: WriterConfig;
  layout: "drawer" | "page";
  /** The post as it is on screen, sent with each message. Absent for ideas. */
  getDraft?: () => DraftSnapshot;
  /** Writes a finished outline into the draft (in place). Absent for ideas and for posts that are not drafts. */
  onOutline?: (outline: Outline) => void;
  /** Shows the assistant's proposed edits in the draft for the owner to accept or reject. Called once per proposal made in this session, never for ones in a reloaded conversation. */
  onEdits?: (edits: ProposedEdit[]) => void;
}) {
  const [persona, setPersona] = useState<Persona>(DEFAULT_PERSONA);
  const [model, setModel] = useState(config.models[0]?.id ?? "");
  const [input, setInput] = useState("");
  const [talking, setTalking] = useState(false);
  const [outline, setOutline] = useState(brainstorm.outline);
  const [outlineError, setOutlineError] = useState<string | null>(null);
  const [showOutline, setShowOutline] = useState(true);
  const voice = useVoice({ stt: config.stt, tts: config.tts });

  // Callbacks of the chat below are made once; they read the latest state through refs.
  const live = useRef({ persona, model, talking, getDraft, onOutline, onEdits, voice });
  useEffect(() => {
    live.current = { persona, model, talking, getDraft, onOutline, onEdits, voice };
  });

  const [chat] = useState(
    () =>
      new Chat<UIMessage>({
        id: brainstorm.id,
        messages: brainstorm.messages,
        transport: new DefaultChatTransport({
          api: "/api/writer/chat",
          // The server keeps the conversation; only the new message travels.
          prepareSendMessagesRequest: ({ id, messages, body }) => {
            const last = messages[messages.length - 1];
            return { body: { ...body, id, messageId: last.id, text: textOf(last) } };
          },
        }),
        onFinish: ({ message }) => {
          if (live.current.talking) void replyAloud(message);
        },
        onError: () => setTalking(false),
      }),
  );
  const { messages, setMessages, status, error, sendMessage, stop } = useChat({ chat });
  const busy = status === "submitted" || status === "streaming";

  const [before] = useState(() => new Set(brainstorm.messages.flatMap((m) => m.parts.filter(isToolUIPart).map((p) => p.toolCallId))));
  const calls = outlineCalls(messages, before);
  const latest = calls[calls.length - 1];

  // The outline pane follows the newest update as it streams in.
  const latestKey = latest ? `${latest.id}:${latest.done}:${JSON.stringify(latest.outline)}` : null;
  const [shownKey, setShownKey] = useState<string | null>(null);
  if (latest && latestKey !== shownKey) {
    setShownKey(latestKey);
    setOutline(latest.outline);
  }

  // In a draft, each finished update is written into the document once (the editor is outside React).
  const written = useRef(new Set<string>());
  useEffect(() => {
    for (const call of calls) {
      if (!call.done || written.current.has(call.id)) continue;
      written.current.add(call.id);
      live.current.onOutline?.(call.outline);
    }
  });

  // Proposed edits go into the editor once each, and only those made in this session (not a reloaded conversation's).
  const proposed = useRef(new Set<string>());
  useEffect(() => {
    for (const m of messages) {
      for (const part of m.parts) {
        if (part.type !== "tool-propose_edits" || !isToolUIPart(part) || part.state !== "output-available") continue;
        if (before.has(part.toolCallId) || proposed.current.has(part.toolCallId)) continue;
        proposed.current.add(part.toolCallId);
        const edits = (part.output as { proposed?: ProposedEdit[] } | undefined)?.proposed;
        if (edits?.length) live.current.onEdits?.(edits);
      }
    }
  });

  const end = useRef<HTMLDivElement>(null);
  // Braces matter: newer browsers return a Promise from scrollIntoView, which React would take for a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, voice.interim]);

  function send(text: string, spoken = false) {
    const t = text.trim();
    if (!t || busy) return;
    const { persona, model, getDraft } = live.current;
    const draft = getDraft?.();
    const body = {
      persona,
      model: model || undefined,
      voice: spoken,
      draft: draft && { title: draft.title, description: draft.description, content: draft.content },
      outline: draft?.outline,
    };
    void sendMessage({ text: t }, { body });
  }

  async function replyAloud(message: UIMessage) {
    await live.current.voice.speak(textOf(message));
    if (live.current.talking) void takeTurn();
  }

  /** One spoken turn: listen until a pause, then send. Nothing heard ends talk mode. */
  async function takeTurn() {
    const heard = await live.current.voice.listen();
    if (!live.current.talking) return;
    if (!heard) return setTalking(false);
    send(heard, true);
  }

  function startTalking() {
    setTalking(true);
    live.current.talking = true;
    void takeTurn();
  }

  function stopTalking() {
    setTalking(false);
    live.current.talking = false;
    voice.stopAll();
  }

  async function dictate() {
    const heard = await voice.listen();
    if (heard) setInput((v) => (v ? `${v} ${heard}` : heard));
  }

  async function commitOutline(next: Outline) {
    const clean = tidy(next);
    setOutline(clean);
    const res = await callAction(saveOutlineAction(brainstorm.id, clean));
    setOutlineError(res.ok ? null : res.error);
  }

  async function clearChat() {
    if (!confirm("Forget this conversation? The outline stays.")) return;
    stopTalking();
    const res = await callAction(clearConversationAction(brainstorm.id));
    if (res.ok) setMessages([]);
  }

  const noModels = config.models.length === 0;
  const outlineBox = (
    <OutlineView
      outline={outline}
      onChange={setOutline}
      onCommit={commitOutline}
      streaming={busy && latest !== undefined && !latest.done}
    />
  );

  const chatColumn = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 text-sm" aria-live="polite">
        {messages.length === 0 && (
          <div className="text-muted">
            <p className="font-medium text-fg">{PERSONAS[persona].label}</p>
            <p className="mt-1">{PERSONAS[persona].blurb}</p>
            <p className="mt-3">Start with the rough idea, however unformed: &ldquo;I keep thinking about…&rdquo;. Or press the microphone and say it.</p>
          </div>
        )}
        {messages.map((m) => (
          <Message key={m.id} message={m} />
        ))}
        {voice.status === "listening" && (
          <p className="ml-auto max-w-[85%] rounded-xl border border-dashed border-border px-3 py-2 text-muted">{voice.interim || "Listening…"}</p>
        )}
        {status === "submitted" && <p className="text-muted">Thinking…</p>}
        {(error || voice.error) && (
          <p role="alert" className="rounded-lg bg-accent-soft px-3 py-2 text-accent">
            {voice.error ?? error?.message}
          </p>
        )}
        <div ref={end} />
      </div>

      <form
        className="p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
          setInput("");
        }}
      >
        {talking ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-accent/50 bg-accent-soft px-3 py-2 text-sm">
            <span className="flex items-center gap-2">
              <span aria-hidden className={`size-2 rounded-full bg-accent ${voice.status === "listening" ? "animate-pulse" : ""}`} />
              {voice.status === "listening"
                ? "Listening… pause to hand over"
                : voice.status === "transcribing"
                  ? "Transcribing…"
                  : voice.status === "speaking"
                    ? "Speaking…"
                    : busy
                      ? "Thinking…"
                      : "…"}
            </span>
            <span className="flex gap-1.5">
              {voice.status === "listening" && (
                <button type="button" className={secondaryButton} onClick={voice.finishTurn}>
                  Done
                </button>
              )}
              {voice.status === "speaking" && (
                <button type="button" className={secondaryButton} onClick={() => { voice.stopAll(); void takeTurn(); }}>
                  Interrupt
                </button>
              )}
              <button type="button" className={secondaryButton} onClick={stopTalking}>
                End
              </button>
            </span>
          </div>
        ) : (
          // The box looks like a place to write: bordered, lit on focus, its controls inside it.
          <div
            className="cursor-text rounded-xl border border-border bg-surface/60 transition-colors focus-within:border-muted focus-within:bg-bg"
            onClick={(e) => {
              if (e.target === e.currentTarget) e.currentTarget.querySelector("textarea")?.focus();
            }}
          >
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              rows={2}
              maxLength={8000}
              disabled={noModels}
              placeholder={noModels ? "No model configured on the server" : voice.status === "listening" ? voice.interim || "Listening…" : `Write to the ${PERSONAS[persona].label.toLowerCase()}…`}
              aria-label="Message"
              className="block max-h-48 min-h-14 w-full resize-none bg-transparent px-3 pt-2.5 text-sm leading-relaxed outline-none [field-sizing:content] placeholder:text-muted"
            />
            <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5">
              {voice.canListen ? (
                <VoiceMenu
                  dictating={voice.status === "listening" || voice.status === "transcribing"}
                  disabled={noModels}
                  talkDisabled={busy}
                  onDictate={dictate}
                  onTalk={startTalking}
                  onStop={voice.finishTurn}
                />
              ) : (
                <span />
              )}
              <span className="flex items-center gap-2">
                <span className="text-[11px] text-muted max-sm:hidden pointer-coarse:hidden">
                  <kbd className="font-mono">↵</kbd> send · <kbd className="font-mono">⇧↵</kbd> new line
                </span>
                {busy ? (
                  <button type="button" className={iconButton} onClick={() => void stop()} aria-label="Stop the reply" title="Stop the reply">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                      <rect x="3" y="3" width="8" height="8" rx="1.5" />
                    </svg>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={noModels || !input.trim()}
                    aria-label="Send"
                    title="Send"
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg bg-fg text-bg disabled:cursor-default disabled:bg-border disabled:text-muted"
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />
                    </svg>
                  </button>
                )}
              </span>
            </div>
          </div>
        )}
      </form>
    </div>
  );

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
      <div role="group" aria-label="Persona" className="flex flex-wrap overflow-hidden rounded-lg border border-border text-xs">
        {PERSONA_IDS.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={persona === id}
            title={PERSONAS[id].blurb}
            onClick={() => setPersona(id)}
            className="cursor-pointer px-2 py-1 text-muted aria-pressed:bg-fg aria-pressed:text-bg"
          >
            {id === "reader" ? "Reader" : id === "copyeditor" ? "Copy edit" : PERSONAS[id].label}
          </button>
        ))}
      </div>
      <select
        value={model}
        onChange={(e) => setModel(e.target.value)}
        aria-label="Model"
        disabled={noModels}
        className="min-w-28 max-w-44 flex-1 truncate rounded-lg border border-border bg-bg px-2 py-1 text-xs text-muted"
      >
        {config.models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
      <span className="ml-auto flex items-center gap-1">
        {messages.length > 0 && (
          <button type="button" onClick={clearChat} className="cursor-pointer rounded px-1.5 text-xs text-muted hover:text-fg">
            Clear
          </button>
        )}
      </span>
    </div>
  );

  if (layout === "page") {
    return (
      <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1fr)_minmax(340px,440px)]">
        <section aria-labelledby="outline-title" className="min-h-0 overflow-y-auto border-b border-border p-5 md:border-b-0 md:border-r">
          <h2 id="outline-title" className="mb-3 font-mono text-[11px] uppercase tracking-wider text-muted">
            Outline
          </h2>
          {outlineError && <p className="mb-2 text-sm text-accent">{outlineError}</p>}
          {outlineBox}
        </section>
        <div className="flex min-h-[60dvh] flex-col md:min-h-0">
          {toolbar}
          {chatColumn}
        </div>
      </div>
    );
  }

  if (onOutline) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {toolbar}
        <p className="border-b border-border px-4 py-1.5 text-xs text-muted">The outline lives in your draft: headings with dashed outline notes, edited in place.</p>
        {chatColumn}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {toolbar}
      <section aria-label="Outline" className="border-b border-border">
        <div className="flex items-center justify-between px-4 py-1.5">
          <button type="button" aria-expanded={showOutline} onClick={() => setShowOutline((v) => !v)} className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-muted hover:text-fg">
            {showOutline ? "▾" : "▸"} Outline{outline.length > 0 && ` · ${outline.length}`}
          </button>
        </div>
        {showOutline && (
          <div className="max-h-[40dvh] overflow-y-auto px-4 pb-3">
            {outlineError && <p className="mb-2 text-sm text-accent">{outlineError}</p>}
            {outlineBox}
          </div>
        )}
      </section>
      {chatColumn}
    </div>
  );
}

function Message({ message }: { message: UIMessage }) {
  const mine = message.role === "user";
  return (
    <div className={mine ? "ml-auto max-w-[85%] rounded-xl bg-surface px-3 py-2" : "max-w-full"}>
      {message.parts.map((part, i) => {
        if (isTextUIPart(part)) {
          return part.text ? (
            <p key={i} className="whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">
              {part.text}
            </p>
          ) : null;
        }
        if (isToolUIPart(part)) {
          const name = part.type.slice("tool-".length);
          const [busyLabel, doneLabel] = TOOL_LABELS[name] ?? [`Running ${name}…`, `Ran ${name}`];
          const edits = name === "propose_edits" && part.state === "output-available" ? (part.output as { proposed?: unknown[] } | undefined)?.proposed?.length : undefined;
          const label = edits !== undefined ? `Proposed ${edits} ${edits === 1 ? "edit" : "edits"}` : part.state === "output-available" ? doneLabel : part.state === "output-error" ? `${doneLabel}: failed` : busyLabel;
          return (
            <p key={i} className="my-1.5 font-mono text-[11px] uppercase tracking-wider text-muted">
              · {label}
            </p>
          );
        }
        return null;
      })}
    </div>
  );
}

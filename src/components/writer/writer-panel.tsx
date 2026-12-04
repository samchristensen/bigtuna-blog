"use client";

import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isTextUIPart, isToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";
import { clearConversationAction, saveOutlineAction } from "@/app/admin/actions";
import { secondaryButton } from "@/app/admin/classes";
import { callAction } from "@/lib/action-result";
import type { JSONContent } from "@/lib/editor/schema";
import { partialOutline, type Outline, type OutlineSection } from "@/lib/outline";
import { DEFAULT_PERSONA, PERSONA_IDS, PERSONAS, type Persona } from "@/lib/personas";
import type { WriterConfig } from "@/lib/writer-models";
import { OutlineView } from "./outline-view";
import { useVoice } from "./use-voice";

export type BrainstormData = { id: string; messages: UIMessage[]; outline: Outline };
export type DraftSnapshot = { title: string; description: string; content: JSONContent };

const textOf = (m: UIMessage) => m.parts.filter(isTextUIPart).map((p) => p.text).join("");

/** The newest outline the assistant wrote (or is writing) in this session, keyed so each change applies once. */
function streamedOutline(messages: UIMessage[], before: Set<string>): { key: string; outline: Outline } | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i].parts;
    for (let j = parts.length - 1; j >= 0; j--) {
      const part = parts[j];
      if (part.type !== "tool-update_outline" || !isToolUIPart(part) || before.has(part.toolCallId)) continue;
      const outline = partialOutline(part.input);
      return outline ? { key: `${part.toolCallId}:${JSON.stringify(outline)}`, outline } : null;
    }
  }
  return null;
}

/** Fields emptied while editing are dropped (points) or named (headings), so the outline stays valid. */
const tidy = (outline: Outline): Outline =>
  outline.map((s) => ({ heading: s.heading.trim() || "Untitled section", points: s.points.map((p) => p.trim()).filter(Boolean) }));

const TOOL_LABELS: Record<string, [busy: string, done: string]> = {
  update_outline: ["Updating the outline…", "Updated the outline"],
  search_my_posts: ["Searching your posts…", "Searched your posts"],
  name_idea: ["Naming the idea…", "Named the idea"],
};

/**
 * The writing assistant: a conversation with one of the personas, an outline the assistant keeps
 * current, and a talk mode (listen, answer, read the answer aloud, listen again). `drawer` stacks the
 * outline above the chat for the editor's side panel; `page` puts them side by side (/admin/ideas/[id]).
 */
export function WriterPanel({
  brainstorm,
  config,
  layout,
  getDraft,
  onInsert,
  header,
}: {
  brainstorm: BrainstormData;
  config: WriterConfig;
  layout: "drawer" | "page";
  /** The post as it is on screen, sent with each message. Absent for ideas. */
  getDraft?: () => DraftSnapshot;
  /** Puts outline blocks into the draft. Absent for ideas. */
  onInsert?: (blocks: OutlineSection[]) => void;
  /** Extra controls in the panel's top bar (close button, …). */
  header?: React.ReactNode;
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
  const live = useRef({ persona, model, talking, getDraft, voice });
  useEffect(() => {
    live.current = { persona, model, talking, getDraft, voice };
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
  const streamed = streamedOutline(messages, before);
  const [appliedKey, setAppliedKey] = useState<string | null>(null);
  if (streamed && streamed.key !== appliedKey) {
    setAppliedKey(streamed.key);
    setOutline(streamed.outline);
  }

  const end = useRef<HTMLDivElement>(null);
  // Braces matter: newer browsers return a Promise from scrollIntoView, which React would take for a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, voice.interim]);

  function send(text: string, spoken = false) {
    const t = text.trim();
    if (!t || busy) return;
    const { persona, model, getDraft } = live.current;
    void sendMessage({ text: t }, { body: { persona, model: model || undefined, voice: spoken, draft: getDraft?.() } });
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
      onSection={onInsert && ((s) => onInsert([s]))}
      streaming={busy && streamed !== null}
    />
  );

  const chatColumn = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 text-sm" aria-live="polite">
        {messages.length === 0 && (
          <div className="text-muted">
            <p className="font-medium text-fg">{PERSONAS[persona].label}</p>
            <p className="mt-1">{PERSONAS[persona].blurb}</p>
            <p className="mt-3">Start with the rough idea, however unformed: &ldquo;I keep thinking about…&rdquo;. Or press Talk and say it.</p>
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
        className="border-t border-border p-3"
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
          <>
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
              placeholder={noModels ? "No model configured on the server" : voice.status === "listening" ? voice.interim || "Listening…" : `Talk to the ${PERSONAS[persona].label.toLowerCase()}…`}
              aria-label="Message"
              className="block max-h-48 w-full resize-none bg-transparent text-sm outline-none [field-sizing:content] placeholder:text-muted/70"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="flex gap-1.5">
                {voice.canListen && (
                  <>
                    <button
                      type="button"
                      className={secondaryButton}
                      disabled={noModels || busy}
                      onClick={startTalking}
                      title="A spoken conversation: it listens, answers aloud, and listens again"
                    >
                      Talk
                    </button>
                    <button
                      type="button"
                      className={secondaryButton}
                      disabled={noModels}
                      aria-pressed={voice.status === "listening"}
                      onClick={voice.status === "listening" ? voice.finishTurn : dictate}
                      title="Dictate into the message box"
                    >
                      {voice.status === "listening" ? "Stop" : "Dictate"}
                    </button>
                  </>
                )}
              </span>
              {busy ? (
                <button type="button" className={secondaryButton} onClick={() => void stop()}>
                  Stop
                </button>
              ) : (
                <button type="submit" className={secondaryButton} disabled={noModels || !input.trim()}>
                  Send <kbd className="ml-1.5 font-mono text-[11px] text-muted max-sm:hidden pointer-coarse:hidden">↵</kbd>
                </button>
              )}
            </div>
          </>
        )}
      </form>
    </div>
  );

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
      <div role="group" aria-label="Persona" className="flex overflow-hidden rounded-lg border border-border text-xs">
        {PERSONA_IDS.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={persona === id}
            title={PERSONAS[id].blurb}
            onClick={() => setPersona(id)}
            className="cursor-pointer px-2 py-1 text-muted aria-pressed:bg-fg aria-pressed:text-bg"
          >
            {id === "reader" ? "Reader" : PERSONAS[id].label}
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
        {header}
      </span>
    </div>
  );

  const insertAll = onInsert && outline.length > 0 && (
    <button type="button" className="cursor-pointer text-xs text-muted hover:text-fg" onClick={() => onInsert(outline)}>
      Add to draft ↘
    </button>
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

  return (
    <div className="flex h-full min-h-0 flex-col">
      {toolbar}
      <section aria-label="Outline" className="border-b border-border">
        <div className="flex items-center justify-between px-4 py-1.5">
          <button type="button" aria-expanded={showOutline} onClick={() => setShowOutline((v) => !v)} className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-muted hover:text-fg">
            {showOutline ? "▾" : "▸"} Outline{outline.length > 0 && ` · ${outline.length}`}
          </button>
          {insertAll}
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
          const label = part.state === "output-available" ? doneLabel : part.state === "output-error" ? `${doneLabel}: failed` : busyLabel;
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

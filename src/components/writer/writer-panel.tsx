"use client";

import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isTextUIPart, isToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { agentMessagesAction, clearConversationAction, listAgentsAction, saveOutlineAction } from "@/app/admin/actions";
import { secondaryButton } from "@/app/admin/classes";
import { callAction } from "@/lib/action-result";
import { partialOutline, type Outline } from "@/lib/outline";
import type { AgentOption } from "@/lib/writer";
import type { WriterConfig } from "@/lib/writer-speech";
import { OutlineView } from "./outline-view";
import { useVoice } from "./use-voice";
import { iconButton, VoiceMenu } from "./voice-menu";

export type BrainstormData = { id: string; outline: Outline };

/** The agent the panel opens on when Kerby has it; otherwise the first. */
const DEFAULT_AGENT = "interviewer";

const textOf = (m: UIMessage) => m.parts.filter(isTextUIPart).map((p) => p.text).join("");

type OutlineCall = { id: string; done: boolean; outline: Outline };

/** The agent's outline updates in this session, oldest first: finished ones (with section ids) and one in progress. */
function outlineCalls(messages: UIMessage[], before: Set<string>): OutlineCall[] {
  return messages.flatMap((m) =>
    m.parts.flatMap((part): OutlineCall[] => {
      if (!isToolUIPart(part) || getToolName(part) !== "update_outline" || before.has(part.toolCallId)) return [];
      const done = part.state === "output-available";
      // The finished output is the outline with section ids ({ saved, outline }); the input is { brainstorm_id, sections }.
      const outline = partialOutline(done ? { sections: (part.output as { outline?: unknown } | undefined)?.outline } : part.input);
      return outline ? [{ id: part.toolCallId, done, outline }] : [];
    }),
  );
}

/** Fields emptied while editing are dropped (points) or named (headings), so the outline stays valid. */
const tidy = (outline: Outline): Outline =>
  outline.map((s) => ({ ...s, heading: s.heading.trim() || "Untitled section", points: s.points.map((p) => p.trim()).filter(Boolean) }));

const TOOL_LABELS: Record<string, [busy: string, done: string]> = {
  get_outline: ["Reading the outline…", "Read the outline"],
  update_outline: ["Writing the outline…", "Updated the outline"],
  get_draft: ["Reading the draft…", "Read the draft"],
  get_post: ["Reading the post…", "Read the post"],
  search_posts: ["Searching your posts…", "Searched your posts"],
  name_idea: ["Naming the idea…", "Named the idea"],
};

/**
 * The writing assistant: a conversation with one of the agents (Kerby's published `writer/*` prompts, which
 * the owner edits in Kerby's console), an outline the agents keep current, and a talk mode (listen, answer,
 * read the answer aloud, listen again). Each agent has its own conversation on this brainstorm; the
 * outline is shared. With `onOutline` the outline lives in the draft: each finished update goes to the
 * editor and the panel shows only the chat. Otherwise it shows the outline, stacked above the chat
 * (`drawer`) or beside it (`page`, /admin/ideas/[id]).
 */
export function WriterPanel({
  brainstorm,
  config,
  layout,
  beforeSend,
  onOutline,
}: {
  brainstorm: BrainstormData;
  config: WriterConfig;
  layout: "drawer" | "page";
  /** Runs before each message (the editor saves the draft, so the agent reads what is on screen). */
  beforeSend?: () => Promise<unknown>;
  /** Writes a finished outline into the draft (in place). Absent for ideas and for posts that are not drafts. */
  onOutline?: (outline: Outline) => void;
}) {
  const [agents, setAgents] = useState<AgentOption[] | null>(null);
  const [agentsError, setAgentsError] = useState<string | null>(null);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [outline, setOutline] = useState(brainstorm.outline);
  const [outlineError, setOutlineError] = useState<string | null>(null);
  const [showOutline, setShowOutline] = useState(true);

  useEffect(() => {
    void callAction(listAgentsAction()).then((res) => {
      if (!res.ok) return setAgentsError(res.error);
      setAgents(res.agents);
      setAgentId((res.agents.find((a) => a.id === DEFAULT_AGENT) ?? res.agents[0])?.id ?? null);
    });
  }, []);
  const agent = agents?.find((a) => a.id === agentId);

  async function commitOutline(next: Outline) {
    const clean = tidy(next);
    setOutline(clean);
    const res = await callAction(saveOutlineAction(brainstorm.id, clean));
    setOutlineError(res.ok ? null : res.error);
  }

  const outlineBox = <OutlineView outline={outline} onChange={setOutline} onCommit={commitOutline} streaming={false} />;

  const menu = agents && agents.length > 0 && (
    <div role="group" aria-label="Agent" className="flex flex-wrap overflow-hidden rounded-lg border border-border text-xs">
      {agents.map((a) => (
        <button
          key={a.id}
          type="button"
          aria-pressed={agentId === a.id}
          title={a.description}
          onClick={() => setAgentId(a.id)}
          className="cursor-pointer px-2 py-1 text-muted aria-pressed:bg-fg aria-pressed:text-bg"
        >
          {a.label}
        </button>
      ))}
    </div>
  );

  const conversation = (between?: ReactNode) =>
    agent ? (
      <AgentChat
        key={agent.id}
        brainstormId={brainstorm.id}
        agent={agent}
        config={config}
        menu={menu}
        between={between}
        beforeSend={beforeSend}
        onOutline={(o, done) => {
          setOutline(o);
          if (done) onOutline?.(o);
        }}
      />
    ) : (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="border-b border-border px-4 py-2.5 text-xs text-muted">Agents</div>
        {between}
        <p role={agentsError ? "alert" : undefined} className={`m-4 text-sm ${agentsError ? "rounded-lg bg-accent-soft px-3 py-2 text-accent" : "text-muted"}`}>
          {agentsError ?? (agents ? "No agents are published yet. Publish a writer/… prompt with the label production in Kerby's console." : "Loading the agents…")}
        </p>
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
        <div className="flex min-h-[60dvh] flex-col md:min-h-0">{conversation()}</div>
      </div>
    );
  }

  if (onOutline) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {conversation(<p className="border-b border-border px-4 py-1.5 text-xs text-muted">The outline lives in your draft: headings with dashed outline notes, edited in place.</p>)}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {conversation(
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
        </section>,
      )}
    </div>
  );
}

/**
 * One agent's conversation on the brainstorm: loaded from Kerby, then continued through /api/writer/chat.
 * Remounted per agent (keyed), so switching agents opens that agent's conversation and ends talk mode.
 */
function AgentChat({
  brainstormId,
  agent,
  config,
  menu,
  between,
  beforeSend,
  onOutline,
}: {
  brainstormId: string;
  agent: AgentOption;
  config: WriterConfig;
  menu: ReactNode;
  between?: ReactNode;
  beforeSend?: () => Promise<unknown>;
  /** The outline an update shows (`done`: saved, with section ids). */
  onOutline: (outline: Outline, done: boolean) => void;
}) {
  const [input, setInput] = useState("");
  const [talking, setTalking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const voice = useVoice({ stt: config.stt, tts: config.tts });

  // Callbacks of the chat below are made once; they read the latest state through refs.
  const live = useRef({ talking, voice, beforeSend, onOutline });
  useEffect(() => {
    live.current = { talking, voice, beforeSend, onOutline };
  });

  const [chat] = useState(
    () =>
      new Chat<UIMessage>({
        id: `${brainstormId}:${agent.id}`,
        transport: new DefaultChatTransport({
          api: "/api/writer/chat",
          // Kerby keeps the conversation; only the new message travels.
          prepareSendMessagesRequest: ({ messages, body }) => ({ body: { ...body, id: brainstormId, agent: agent.id, text: textOf(messages[messages.length - 1]) } }),
        }),
        onFinish: ({ message }) => {
          if (live.current.talking) void replyAloud(message);
        },
        onError: () => setTalking(false),
      }),
  );
  const { messages, setMessages, status, error, sendMessage, stop } = useChat({ chat });
  const busy = status === "submitted" || status === "streaming";

  // Tool calls already in the transcript when it loaded are history: never written into the draft again.
  const before = useRef(new Set<string>());
  useEffect(() => {
    void callAction(agentMessagesAction(brainstormId, agent.id)).then((res) => {
      if (res.ok) {
        before.current = new Set(res.messages.flatMap((m) => m.parts.filter(isToolUIPart).map((p) => p.toolCallId)));
        setMessages(res.messages);
      } else setLoadError(res.error);
      setLoading(false);
    });
  }, [brainstormId, agent.id, setMessages]);

  // Each outline update shows once as it arrives, and once more when saved (then the draft gets it).
  const shown = useRef(new Set<string>());
  const calls = outlineCalls(messages, before.current);
  useEffect(() => {
    for (const call of calls) {
      const key = `${call.id}:${call.done}`;
      if (shown.current.has(key)) continue;
      shown.current.add(key);
      live.current.onOutline(call.outline, call.done);
    }
  });

  const end = useRef<HTMLDivElement>(null);
  // Braces matter: newer browsers return a Promise from scrollIntoView, which React would take for a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, voice.interim]);

  async function send(text: string, spoken = false) {
    const t = text.trim();
    if (!t || busy || loading) return;
    await live.current.beforeSend?.();
    void sendMessage({ text: t }, { body: { voice: spoken } });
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
    void send(heard, true);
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

  async function clearChat() {
    if (!confirm(`Start over with the ${agent.label.toLowerCase()}? This conversation is set aside; the outline stays.`)) return;
    stopTalking();
    const res = await callAction(clearConversationAction(brainstormId, agent.id));
    if (res.ok) setMessages([]);
  }

  const shownError = voice.error ?? loadError ?? error?.message;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
        {menu}
        <span className="ml-auto flex items-center gap-1">
          {messages.length > 0 && !busy && (
            <button type="button" onClick={clearChat} className="cursor-pointer rounded px-1.5 text-xs text-muted hover:text-fg">
              Clear
            </button>
          )}
        </span>
      </div>
      {between}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 text-sm" aria-live="polite">
        {loading ? (
          <p className="text-muted">Loading the conversation…</p>
        ) : (
          messages.length === 0 && (
            <div className="text-muted">
              <p className="font-medium text-fg">{agent.label}</p>
              {agent.description && <p className="mt-1">{agent.description}</p>}
              <p className="mt-3">Start with the rough idea, however unformed: &ldquo;I keep thinking about…&rdquo;. Or press the microphone and say it.</p>
            </div>
          )
        )}
        {messages.map((m) => (
          <Message key={m.id} message={m} />
        ))}
        {voice.status === "listening" && (
          <p className="ml-auto max-w-[85%] rounded-xl border border-dashed border-border px-3 py-2 text-muted">{voice.interim || "Listening…"}</p>
        )}
        {status === "submitted" && <p className="text-muted">Thinking…</p>}
        {shownError && (
          <p role="alert" className="rounded-lg bg-accent-soft px-3 py-2 text-accent">
            {shownError}
          </p>
        )}
        <div ref={end} />
      </div>

      <form
        className="p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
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
              disabled={loading}
              placeholder={voice.status === "listening" ? voice.interim || "Listening…" : `Write to the ${agent.label.toLowerCase()}…`}
              aria-label="Message"
              className="block max-h-48 min-h-14 w-full resize-none bg-transparent px-3 pt-2.5 text-sm leading-relaxed outline-none [field-sizing:content] placeholder:text-muted"
            />
            <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5">
              {voice.canListen ? (
                <VoiceMenu
                  dictating={voice.status === "listening" || voice.status === "transcribing"}
                  disabled={loading}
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
                  <button type="button" className={iconButton} onClick={() => void stop()} aria-label="Stop listening to the reply" title="Stop listening to the reply (the agent finishes its turn)">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                      <rect x="3" y="3" width="8" height="8" rx="1.5" />
                    </svg>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={loading || !input.trim()}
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
          const name = getToolName(part);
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

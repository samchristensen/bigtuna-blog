import type { EventEnvelope, StoredMessage } from "@samchristensen/kerby-sdk";
import type { DynamicToolUIPart, TextUIPart, UIMessage, UIMessageChunk } from "ai";

/**
 * Kerby's conversation events and messages, translated for the writing assistant's panel, which reads AI
 * SDK UI messages (`@ai-sdk/react`'s useChat). Pure; tested in writer-stream.test.ts.
 *
 * Tools arrive as `<server>__<tool>`; the blog's own (`blog__update_outline`) lose the prefix, so the panel
 * sees `update_outline` as before. A tool's result is MCP text content, the JSON the blog's /mcp wrote,
 * parsed back into a value (update_outline's is `{ saved, outline }` with section ids, which the panel
 * writes into the draft).
 */

type AgentEvent = EventEnvelope["event"];
type StoredContent = StoredMessage["message"]["content"];

export const BLOG_TOOLS = "blog__";

export const toolName = (name: string) => (name.startsWith(BLOG_TOOLS) ? name.slice(BLOG_TOOLS.length) : name);

const textOf = (content: StoredContent) => content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join("");

/** A tool result's value: its text parsed as JSON when it is JSON, else the text itself. */
export function toolOutput(content: StoredContent): unknown {
  const text = textOf(content);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** What the owner typed, without the marker talk mode adds for the agent (SPOKEN_PREFIX, or an older wording of it). */
export const ownerText = (text: string) => text.replace(/^\[spoken[^\]\n]*\] /, "");

export type Usage = { model: string; inputTokens: number; outputTokens: number };

/**
 * Turns one turn's events, in order, into UI message chunks. Text deltas stream as text parts; a tool call
 * shows when it starts (`tool_start`: input available) and when it ends (output or error). Deltas are a
 * courtesy in Kerby (a late stream gets only the persisted `message_end`s), so anything a `message_end`
 * holds that no delta or tool event showed is emitted from it. `usage` collects each model call's tokens.
 */
export function createTranslator() {
  let open: string | null = null;
  let parts = 0;
  let streamedText = false;
  const started = new Set<string>();
  const ended = new Set<string>();
  const usage: Usage[] = [];

  const closeText = (): UIMessageChunk[] => {
    if (!open) return [];
    const id = open;
    open = null;
    return [{ type: "text-end", id }];
  };
  const text = (delta: string): UIMessageChunk[] => {
    const chunks: UIMessageChunk[] = [];
    if (!open) {
      open = `text-${parts++}`;
      chunks.push({ type: "text-start", id: open });
    }
    chunks.push({ type: "text-delta", id: open, delta });
    return chunks;
  };
  const toolStart = (id: string, name: string, input: unknown): UIMessageChunk[] => {
    if (started.has(id)) return [];
    started.add(id);
    return [...closeText(), { type: "tool-input-available", toolCallId: id, toolName: toolName(name), input, dynamic: true }];
  };
  const toolEnd = (id: string, content: StoredContent, isError: boolean): UIMessageChunk[] => {
    if (ended.has(id) || !started.has(id)) return [];
    ended.add(id);
    return isError
      ? [{ type: "tool-output-error", toolCallId: id, errorText: textOf(content) || "The tool failed.", dynamic: true }]
      : [{ type: "tool-output-available", toolCallId: id, output: toolOutput(content), dynamic: true }];
  };

  return {
    usage,
    push(event: AgentEvent): UIMessageChunk[] {
      switch (event.type) {
        case "message_start":
          streamedText = false;
          return closeText();
        case "text_delta":
          streamedText = true;
          return text(event.text);
        case "tool_start":
          return toolStart(event.call.id, event.call.name, event.call.input);
        case "tool_end":
          return toolEnd(event.call.id, event.result.content, event.result.isError);
        case "message_end": {
          const m = event.message;
          if (m.role === "user") return [];
          if (m.role === "tool") return toolEnd(m.toolCallId, m.content, m.isError);
          if (m.usage) usage.push({ model: m.model, inputTokens: m.usage.inputTokens, outputTokens: m.usage.outputTokens });
          const chunks: UIMessageChunk[] = [];
          for (const c of m.content) {
            if (c.type === "text" && !streamedText && c.text) chunks.push(...text(c.text));
            if (c.type === "tool_call") chunks.push(...toolStart(c.id, c.name, c.input));
          }
          streamedText = false;
          return [...chunks, ...closeText()];
        }
        case "run_end":
          return [
            ...closeText(),
            ...(event.reason === "failed" || event.reason === "refused"
              ? [{ type: "error", errorText: runError(event.reason, event.error) } satisfies UIMessageChunk]
              : []),
          ];
        default:
          return [];
      }
    },
    /** Closes what is still open (a stream that ended without its `run_end`). */
    end: (): UIMessageChunk[] => closeText(),
  };
}

export function runError(reason: "failed" | "refused", error: string | undefined): string {
  if (reason === "refused") return error ? `The model refused: ${error}` : "The model refused to answer.";
  return error ? `The agent's turn failed: ${error}` : "The agent's turn failed.";
}

/**
 * A Kerby transcript as the panel's UI messages: each user message, then one assistant message per run of
 * assistant and tool messages (its text and tool calls, each call with its result), as useChat builds them.
 */
export function toUIMessages(stored: StoredMessage[]): UIMessage[] {
  const out: UIMessage[] = [];
  let current: UIMessage | null = null;
  for (const { seq, message: m } of stored) {
    if (m.role === "user") {
      current = null;
      out.push({ id: `kerby-${seq}`, role: "user", parts: [{ type: "text", text: ownerText(textOf(m.content)) }] });
      continue;
    }
    if (!current) {
      current = { id: `kerby-${seq}`, role: "assistant", parts: [] };
      out.push(current);
    }
    if (m.role === "assistant") {
      for (const c of m.content) {
        if (c.type === "text" && c.text) current.parts.push({ type: "text", text: c.text, state: "done" } satisfies TextUIPart);
        if (c.type === "tool_call") {
          current.parts.push({ type: "dynamic-tool", toolName: toolName(c.name), toolCallId: c.id, state: "input-available", input: c.input } satisfies DynamicToolUIPart);
        }
      }
      continue;
    }
    const at = current.parts.findIndex((p) => p.type === "dynamic-tool" && p.toolCallId === m.toolCallId);
    if (at < 0) continue;
    const call = current.parts[at] as DynamicToolUIPart;
    current.parts[at] = m.isError
      ? { type: "dynamic-tool", toolName: call.toolName, toolCallId: call.toolCallId, input: call.input, state: "output-error", errorText: textOf(m.content) }
      : { type: "dynamic-tool", toolName: call.toolName, toolCallId: call.toolCallId, input: call.input, state: "output-available", output: toolOutput(m.content) };
  }
  return out;
}

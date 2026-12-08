import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventEnvelope, StoredMessage } from "@samchristensen/kerby-sdk";
import { SPOKEN_PREFIX } from "./writer-agents";
import { createTranslator, toUIMessages, toolName } from "./writer-stream";

type Event = EventEnvelope["event"];
type Message = StoredMessage["message"];

const outlineResult = { saved: true, outline: [{ id: "abc", heading: "Why", points: ["because"] }] };
const call = { type: "tool_call" as const, id: "call-1", name: "blog__update_outline", input: { brainstorm_id: "b", sections: [{ heading: "Why", points: ["because"] }] } };
const assistant = (content: Extract<Message, { role: "assistant" }>["content"], extra: object = {}): Message => ({
  role: "assistant",
  content,
  model: "opencode/claude-haiku-5-5",
  stopReason: "end",
  ...extra,
});
const toolMessage = (text: string, isError = false): Message => ({ role: "tool", toolCallId: "call-1", content: [{ type: "text", text }], isError });

const run = (events: Event[]) => {
  const t = createTranslator();
  return { chunks: [...events.flatMap((e) => t.push(e)), ...t.end()], usage: t.usage };
};

test("blog tools lose their server prefix; others keep their name", () => {
  assert.equal(toolName("blog__update_outline"), "update_outline");
  assert.equal(toolName("kerby__echo"), "kerby__echo");
});

test("text deltas stream as one text part per assistant message", () => {
  const { chunks } = run([
    { type: "message_start", role: "assistant" },
    { type: "text_delta", text: "Hel" },
    { type: "text_delta", text: "lo" },
    { type: "message_end", message: assistant([{ type: "text", text: "Hello" }]) },
    { type: "run_end", reason: "done" },
  ]);
  assert.deepEqual(chunks, [
    { type: "text-start", id: "text-0" },
    { type: "text-delta", id: "text-0", delta: "Hel" },
    { type: "text-delta", id: "text-0", delta: "lo" },
    { type: "text-end", id: "text-0" },
  ]);
});

test("a tool call shows its input at the start and its parsed result at the end, once each", () => {
  const { chunks } = run([
    { type: "message_start", role: "assistant" },
    { type: "text_delta", text: "Let me" },
    { type: "tool_start", call },
    { type: "message_end", message: assistant([{ type: "text", text: "Let me" }, call], { stopReason: "tool_use" }) },
    { type: "tool_end", call, result: { content: [{ type: "text", text: JSON.stringify(outlineResult) }], isError: false } },
    { type: "message_end", message: toolMessage(JSON.stringify(outlineResult)) },
    { type: "run_end", reason: "done" },
  ]);
  assert.deepEqual(chunks, [
    { type: "text-start", id: "text-0" },
    { type: "text-delta", id: "text-0", delta: "Let me" },
    { type: "text-end", id: "text-0" },
    { type: "tool-input-available", toolCallId: "call-1", toolName: "update_outline", input: call.input, dynamic: true },
    { type: "tool-output-available", toolCallId: "call-1", output: outlineResult, dynamic: true },
  ]);
});

test("a late stream (no deltas, no tool events) is rebuilt from the persisted messages", () => {
  const { chunks } = run([
    { type: "message_end", message: assistant([{ type: "text", text: "Noted." }, call], { stopReason: "tool_use" }) },
    { type: "message_end", message: toolMessage("not json") },
  ]);
  assert.deepEqual(chunks, [
    { type: "text-start", id: "text-0" },
    { type: "text-delta", id: "text-0", delta: "Noted." },
    { type: "text-end", id: "text-0" },
    { type: "tool-input-available", toolCallId: "call-1", toolName: "update_outline", input: call.input, dynamic: true },
    { type: "tool-output-available", toolCallId: "call-1", output: "not json", dynamic: true },
  ]);
});

test("a failed tool becomes a tool error; a failed or refused turn an error message; aborted is silent", () => {
  const failedTool = run([
    { type: "tool_start", call },
    { type: "tool_end", call, result: { content: [{ type: "text", text: "No brainstorm with that id." }], isError: true } },
  ]);
  assert.deepEqual(failedTool.chunks.at(-1), { type: "tool-output-error", toolCallId: "call-1", errorText: "No brainstorm with that id.", dynamic: true });
  assert.deepEqual(run([{ type: "run_end", reason: "failed", error: "no_model_key" }]).chunks, [{ type: "error", errorText: "The agent's turn failed: no_model_key" }]);
  assert.deepEqual(run([{ type: "run_end", reason: "refused" }]).chunks, [{ type: "error", errorText: "The model refused to answer." }]);
  assert.deepEqual(run([{ type: "run_end", reason: "aborted" }]).chunks, []);
});

test("usage is collected per model call", () => {
  const { usage } = run([
    { type: "message_end", message: assistant([{ type: "text", text: "a" }], { usage: { inputTokens: 100, outputTokens: 7 } }) },
    { type: "message_end", message: assistant([{ type: "text", text: "b" }]) },
  ]);
  assert.deepEqual(usage, [{ model: "opencode/claude-haiku-5-5", inputTokens: 100, outputTokens: 7 }]);
});

test("a transcript becomes user messages and one assistant message per answer, tool results joined to their calls", () => {
  const stored: StoredMessage[] = [
    { seq: 1, createdAt: "2026-12-07T00:00:00.000Z", message: { role: "user", content: [{ type: "text", text: `${SPOKEN_PREFIX}Hi there` }] } },
    { seq: 2, createdAt: "2026-12-07T00:00:01.000Z", message: assistant([{ type: "text", text: "Outlining." }, call], { stopReason: "tool_use" }) },
    { seq: 3, createdAt: "2026-12-07T00:00:02.000Z", message: toolMessage(JSON.stringify(outlineResult)) },
    { seq: 4, createdAt: "2026-12-07T00:00:03.000Z", message: assistant([{ type: "text", text: "Done." }]) },
    { seq: 5, createdAt: "2026-12-07T00:00:04.000Z", message: { role: "user", content: [{ type: "text", text: "[spoken] Thanks" }] } },
  ];
  assert.deepEqual(toUIMessages(stored), [
    { id: "kerby-1", role: "user", parts: [{ type: "text", text: "Hi there" }] },
    {
      id: "kerby-2",
      role: "assistant",
      parts: [
        { type: "text", text: "Outlining.", state: "done" },
        { type: "dynamic-tool", toolName: "update_outline", toolCallId: "call-1", input: call.input, state: "output-available", output: outlineResult },
        { type: "text", text: "Done.", state: "done" },
      ],
    },
    { id: "kerby-5", role: "user", parts: [{ type: "text", text: "Thanks" }] },
  ]);
});

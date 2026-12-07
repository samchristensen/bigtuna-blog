import assert from "node:assert/strict";
import { test } from "node:test";
import { writerProvider } from "./writer-models";

test("off without ASSISTANT_URL, even with a key and models", () => {
  assert.equal(writerProvider({}), null);
  assert.equal(writerProvider({ ASSISTANT_KEY: "oc_sk_test", ASSISTANT_MODELS: "a,b" }), null);
});

test("OpenCode's URL gets its default models when none are listed", () => {
  const p = writerProvider({ ASSISTANT_URL: "https://opencode.ai/inference/openai/v1", ASSISTANT_KEY: "oc_sk_test" });
  assert.ok(p);
  assert.equal(p.baseURL, "https://opencode.ai/inference/openai/v1");
  assert.equal(p.label, "OpenCode");
  assert.equal(p.isOpenCode, true);
  assert.equal(p.apiKey, "oc_sk_test");
  assert.ok(p.models.length > 0);
});

test("ASSISTANT_MODELS overrides the list; the first is the default", () => {
  const p = writerProvider({ ASSISTANT_URL: "https://opencode.ai/inference/openai/v1", ASSISTANT_KEY: "k", ASSISTANT_MODELS: " kimi-k3 , claude-haiku-5-5,," });
  assert.deepEqual(p?.models, ["kimi-k3", "claude-haiku-5-5"]);
});

test("another host needs its own models, labelled by host unless named", () => {
  assert.equal(writerProvider({ ASSISTANT_URL: "https://openrouter.ai/api/v1", ASSISTANT_KEY: "k" }), null);
  const p = writerProvider({ ASSISTANT_URL: "http://localhost:11434/v1/", ASSISTANT_MODELS: "qwen3:8b" });
  assert.ok(p);
  assert.equal(p.baseURL, "http://localhost:11434/v1");
  assert.equal(p.label, "localhost:11434");
  assert.equal(p.isOpenCode, false);
  assert.equal(p.apiKey, undefined);
  assert.equal(writerProvider({ ASSISTANT_URL: "https://api.groq.com/openai/v1", ASSISTANT_MODELS: "m", ASSISTANT_NAME: "Groq" })?.label, "Groq");
});

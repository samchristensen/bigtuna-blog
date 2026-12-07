import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

/*
 * Where the writing assistant gets its models and voice. Everything speaks the OpenAI API, so any host
 * works: OpenCode Console (default), a local Ollama / LM Studio / llama.cpp / vLLM server, OpenRouter,
 * Groq, a self-hosted Whisper or Kokoro server. All calls go out from this server, never the browser.
 *
 * One provider at a time; switching provider means changing these, whichever provider it is:
 *   ASSISTANT_URL      OpenAI-compatible base URL. Default: OpenCode Console (https://opencode.ai/inference/openai/v1)
 *   ASSISTANT_KEY      its API key (OpenCode: `oc_sk_…`; optional for a local server)
 *   ASSISTANT_MODELS   comma-separated model ids, the first is the default. Default: OPENCODE_DEFAULT_MODELS, for OpenCode only
 *   ASSISTANT_NAME     optional label in the model menu. Default: "OpenCode", or the URL's host
 * The assistant is on when ASSISTANT_KEY or ASSISTANT_URL is set and there is at least one model.
 *
 *   ASSISTANT_STT_URL, _KEY, _MODEL       speech to text (POST {url}/audio/transcriptions); unset: the browser's
 *   ASSISTANT_TTS_URL, _KEY, _MODEL, _VOICE   text to speech (POST {url}/audio/speech); unset: the browser's
 *
 * A server on the owner's laptop (local URLs) is reachable from `next dev` only, not from production.
 */

const OPENCODE_URL = "https://opencode.ai/inference/openai/v1";

/** Cheap, fast models on OpenCode Console, first is the default. Brainstorming doesn't need a big one. */
const OPENCODE_DEFAULT_MODELS = ["claude-haiku-5-5", "deepseek-v4.1-flash", "qwen3.8-flash", "glm-5.3-flash", "gpt-6-luna", "kimi-k3"];

export type WriterProvider = { label: string; baseURL: string; apiKey?: string; models: string[]; isOpenCode: boolean };

const list = (value: string | undefined) => (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** The configured provider, or null when the assistant is off. Tested in writer-models.test.ts. */
export function writerProvider(env: Record<string, string | undefined> = process.env): WriterProvider | null {
  const url = env.ASSISTANT_URL?.trim();
  const apiKey = env.ASSISTANT_KEY?.trim() || undefined;
  if (!url && !apiKey) return null;
  const baseURL = (url || OPENCODE_URL).replace(/\/+$/, "");
  const isOpenCode = new URL(baseURL).hostname === "opencode.ai";
  const models = list(env.ASSISTANT_MODELS).length ? list(env.ASSISTANT_MODELS) : isOpenCode ? OPENCODE_DEFAULT_MODELS : [];
  if (models.length === 0) return null;
  const label = env.ASSISTANT_NAME?.trim() || (isOpenCode ? "OpenCode" : new URL(baseURL).host);
  return { label, baseURL, apiKey, models, isOpenCode };
}

export type ModelOption = { id: string; label: string };

/** Every configured model, the default first. Empty when nothing is configured. */
export function modelOptions(): ModelOption[] {
  const p = writerProvider();
  return p ? p.models.map((m) => ({ id: m, label: `${m} · ${p.label}` })) : [];
}

/** The model for an id from modelOptions (or the default), with the conversation's id for routing. */
export function languageModel(id: string | undefined, sessionId: string): LanguageModel | null {
  const p = writerProvider();
  if (!p) return null;
  const model = id && p.models.includes(id) ? id : p.models[0];
  // OpenCode Console asks clients to name themselves and groups requests by session.
  const headers = p.isOpenCode ? { "User-Agent": "bigtuna-writer/1.0", "x-opencode-session": `ses_${sessionId.replace(/-/g, "")}` } : undefined;
  return createOpenAICompatible({ name: "writer", baseURL: p.baseURL, apiKey: p.apiKey, headers })(model);
}

export type SpeechEndpoint = { url: string; apiKey?: string; model: string; voice?: string };

/** The configured speech-to-text endpoint, or null to use the browser's recognition. */
export function sttEndpoint(): SpeechEndpoint | null {
  const { ASSISTANT_STT_URL: url, ASSISTANT_STT_KEY: apiKey, ASSISTANT_STT_MODEL: model } = process.env;
  return url ? { url: url.replace(/\/+$/, ""), apiKey, model: model || "whisper-1" } : null;
}

/** The configured text-to-speech endpoint, or null to use the browser's voices. */
export function ttsEndpoint(): SpeechEndpoint | null {
  const { ASSISTANT_TTS_URL: url, ASSISTANT_TTS_KEY: apiKey, ASSISTANT_TTS_MODEL: model, ASSISTANT_TTS_VOICE: voice } = process.env;
  return url ? { url: url.replace(/\/+$/, ""), apiKey, model: model || "tts-1", voice: voice || "alloy" } : null;
}

/** What the panel needs to know: which models exist and where speech happens. No secrets. */
export type WriterConfig = { models: ModelOption[]; stt: "browser" | "server"; tts: "browser" | "server" };

export function writerConfig(): WriterConfig {
  return { models: modelOptions(), stt: sttEndpoint() ? "server" : "browser", tts: ttsEndpoint() ? "server" : "browser" };
}

import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

/*
 * Where the writing assistant gets its models and voice. Everything speaks the OpenAI API, so any host
 * works: OpenCode Console (default), a local Ollama / LM Studio / llama.cpp / vLLM server, OpenRouter,
 * Groq, a self-hosted Whisper or Kokoro server. All calls go out from this server, never the browser.
 *
 *   OPENCODE_API_KEY                   OpenCode Console key (pay-as-you-go); models via WRITER_OPENCODE_MODELS
 *   WRITER_LOCAL_URL, _KEY, _MODELS    e.g. http://localhost:11434/v1 and "qwen3:8b,gemma3:12b" (key optional)
 *   WRITER_CUSTOM_NAME, _URL, _KEY, _MODELS   any other OpenAI-compatible host (OpenRouter, Groq, …)
 *   WRITER_STT_URL, _KEY, _MODEL       speech to text (POST {url}/audio/transcriptions); unset: the browser's
 *   WRITER_TTS_URL, _KEY, _MODEL, _VOICE   text to speech (POST {url}/audio/speech); unset: the browser's
 *
 * A server on the owner's laptop (local URLs) is reachable from `next dev` only, not from production.
 */

/** Cheap, fast models on OpenCode Console, first is the default. Brainstorming doesn't need a big one. */
const OPENCODE_DEFAULT_MODELS = ["claude-haiku-5-5", "deepseek-v4.1-flash", "qwen3.8-flash", "glm-5.3-flash", "gpt-6-luna", "kimi-k3"];

type Provider = { id: string; label: string; baseURL: string; apiKey?: string; models: string[]; headers?: Record<string, string> };

const list = (value: string | undefined) => (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);

function providers(): Provider[] {
  const env = process.env;
  const all: (Provider | null)[] = [
    env.OPENCODE_API_KEY
      ? {
          id: "opencode",
          label: "OpenCode",
          baseURL: "https://opencode.ai/inference/openai/v1",
          apiKey: env.OPENCODE_API_KEY,
          models: list(env.WRITER_OPENCODE_MODELS).length ? list(env.WRITER_OPENCODE_MODELS) : OPENCODE_DEFAULT_MODELS,
          // Console asks clients to name themselves; the session header is added per conversation.
          headers: { "User-Agent": "bigtuna-writer/1.0" },
        }
      : null,
    env.WRITER_LOCAL_URL ? { id: "local", label: "Local", baseURL: env.WRITER_LOCAL_URL, apiKey: env.WRITER_LOCAL_KEY, models: list(env.WRITER_LOCAL_MODELS) } : null,
    env.WRITER_CUSTOM_URL
      ? { id: "custom", label: env.WRITER_CUSTOM_NAME || "Custom", baseURL: env.WRITER_CUSTOM_URL, apiKey: env.WRITER_CUSTOM_KEY, models: list(env.WRITER_CUSTOM_MODELS) }
      : null,
  ];
  return all.filter((p): p is Provider => p !== null && p.models.length > 0);
}

export type ModelOption = { id: string; label: string };

/** Every configured model as `provider/model`, the default first. Empty when nothing is configured. */
export function modelOptions(): ModelOption[] {
  return providers().flatMap((p) => p.models.map((m) => ({ id: `${p.id}/${m}`, label: `${m} · ${p.label}` })));
}

/** The model for a `provider/model` id from modelOptions (or the default), with the conversation's id for routing. */
export function languageModel(id: string | undefined, sessionId: string): LanguageModel | null {
  const all = providers();
  const [providerId, ...rest] = (id ?? "").split("/");
  const provider = all.find((p) => p.id === providerId && p.models.includes(rest.join("/"))) ?? all[0];
  if (!provider) return null;
  const model = provider.id === providerId ? rest.join("/") : provider.models[0];
  const headers = provider.id === "opencode" ? { ...provider.headers, "x-opencode-session": `ses_${sessionId.replace(/-/g, "")}` } : provider.headers;
  return createOpenAICompatible({ name: provider.id, baseURL: provider.baseURL, apiKey: provider.apiKey, headers })(model);
}

export type SpeechEndpoint = { url: string; apiKey?: string; model: string; voice?: string };

/** The configured speech-to-text endpoint, or null to use the browser's recognition. */
export function sttEndpoint(): SpeechEndpoint | null {
  const { WRITER_STT_URL: url, WRITER_STT_KEY: apiKey, WRITER_STT_MODEL: model } = process.env;
  return url ? { url: url.replace(/\/+$/, ""), apiKey, model: model || "whisper-1" } : null;
}

/** The configured text-to-speech endpoint, or null to use the browser's voices. */
export function ttsEndpoint(): SpeechEndpoint | null {
  const { WRITER_TTS_URL: url, WRITER_TTS_KEY: apiKey, WRITER_TTS_MODEL: model, WRITER_TTS_VOICE: voice } = process.env;
  return url ? { url: url.replace(/\/+$/, ""), apiKey, model: model || "tts-1", voice: voice || "alloy" } : null;
}

/** What the panel needs to know: which models exist and where speech happens. No secrets. */
export type WriterConfig = { models: ModelOption[]; stt: "browser" | "server"; tts: "browser" | "server" };

export function writerConfig(): WriterConfig {
  return { models: modelOptions(), stt: sttEndpoint() ? "server" : "browser", tts: ttsEndpoint() ? "server" : "browser" };
}

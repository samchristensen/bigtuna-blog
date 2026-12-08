import "server-only";

/*
 * Where the writing assistant's talk mode gets its voice. The agents themselves run in Kerby (lib/kerby.ts);
 * speech stays here. Both speak the OpenAI API, so any host works (Groq Whisper, OpenAI, a local Whisper,
 * Parakeet or Kokoro server). Calls go out from this server, never the browser.
 *
 *   ASSISTANT_STT_URL, _KEY, _MODEL           speech to text (POST {url}/audio/transcriptions); unset: the browser's
 *   ASSISTANT_TTS_URL, _KEY, _MODEL, _VOICE   text to speech (POST {url}/audio/speech); unset: the browser's
 *
 * A server on the owner's laptop (local URLs) is reachable from `next dev` only, not from production.
 */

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

/** What the panel needs to know: where speech happens. No secrets. */
export type WriterConfig = { stt: "browser" | "server"; tts: "browser" | "server" };

export function writerConfig(): WriterConfig {
  return { stt: sttEndpoint() ? "server" : "browser", tts: ttsEndpoint() ? "server" : "browser" };
}

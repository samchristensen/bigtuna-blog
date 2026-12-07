import { getViewer } from "@/lib/session";
import { sttEndpoint } from "@/lib/writer-models";

/** Recordings longer than this are refused (OpenAI's own limit). */
const MAX_BYTES = 25 * 1024 * 1024;

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Speech to text for the writing assistant (owner only): forwards a recording to the configured
 * OpenAI-compatible transcription endpoint (ASSISTANT_STT_URL) and answers `{ text }`.
 */
export async function POST(req: Request) {
  const viewer = await getViewer();
  if (!viewer?.isOwner) return Response.json({ error: "Sign in again." }, { status: 401, headers: NO_STORE });
  const stt = sttEndpoint();
  if (!stt) return Response.json({ error: "No speech-to-text server is configured." }, { status: 503, headers: NO_STORE });

  const form = await req.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof File) || audio.size === 0 || audio.size > MAX_BYTES) {
    return Response.json({ error: "Invalid recording." }, { status: 400, headers: NO_STORE });
  }

  const upstream = new FormData();
  upstream.set("file", audio, audio.name || "speech.webm");
  upstream.set("model", stt.model);
  upstream.set("response_format", "json");
  const res = await fetch(`${stt.url}/audio/transcriptions`, {
    method: "POST",
    headers: stt.apiKey ? { Authorization: `Bearer ${stt.apiKey}` } : {},
    body: upstream,
  }).catch(() => null);
  if (!res?.ok) {
    console.error("writer transcribe", res?.status, await res?.text().catch(() => ""));
    return Response.json({ error: "Transcription failed." }, { status: 502, headers: NO_STORE });
  }
  const { text } = (await res.json()) as { text?: string };
  return Response.json({ text: text?.trim() ?? "" }, { headers: NO_STORE });
}

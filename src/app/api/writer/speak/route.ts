import { z } from "zod";
import { getViewer } from "@/lib/session";
import { ttsEndpoint } from "@/lib/writer-speech";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Text to speech for the writing assistant (owner only): asks the configured OpenAI-compatible speech
 * endpoint (ASSISTANT_TTS_URL) to read `text` aloud and streams the audio back.
 */
export async function POST(req: Request) {
  const viewer = await getViewer();
  if (!viewer?.isOwner) return Response.json({ error: "Sign in again." }, { status: 401, headers: NO_STORE });
  const tts = ttsEndpoint();
  if (!tts) return Response.json({ error: "No text-to-speech server is configured." }, { status: 503, headers: NO_STORE });

  const parsed = z.object({ text: z.string().trim().min(1).max(4000) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400, headers: NO_STORE });

  const res = await fetch(`${tts.url}/audio/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(tts.apiKey ? { Authorization: `Bearer ${tts.apiKey}` } : {}) },
    body: JSON.stringify({ model: tts.model, voice: tts.voice, input: parsed.data.text, response_format: "mp3" }),
  }).catch(() => null);
  if (!res?.ok || !res.body) {
    console.error("writer speak", res?.status, await res?.text().catch(() => ""));
    return Response.json({ error: "Speech failed." }, { status: 502, headers: NO_STORE });
  }
  return new Response(res.body, { headers: { ...NO_STORE, "Content-Type": res.headers.get("content-type") ?? "audio/mpeg" } });
}

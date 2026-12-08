import { isKerbyApiError, KerbyError } from "@samchristensen/kerby-sdk";
import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { z } from "zod";
import { agentConversationId, getBrainstorm, keepAgentConversation } from "@/lib/brainstorms";
import { kerby, KerbyNotConfigured } from "@/lib/kerby";
import { appMetrics } from "@/lib/metrics";
import { getViewer } from "@/lib/session";
import { AGENT_ID, kerbyProblem } from "@/lib/writer";
import { AGENT_PREFIX, SPOKEN_PREFIX } from "@/lib/writer-agents";
import { createTranslator } from "@/lib/writer-stream";

const bodySchema = z.object({
  /** The brainstorm (idea or post). */
  id: z.uuid(),
  /** The agent's id: its Kerby prompt is `writer/<agent>`. */
  agent: z.string().regex(AGENT_ID),
  text: z.string().trim().min(1).max(8000),
  /** Said aloud in talk mode: the reply will be read aloud, so it should be short and spoken. */
  voice: z.boolean().optional(),
});

const NO_STORE = { "Cache-Control": "no-store" };
/** Plain text: the panel shows an error response's body as the message. */
const fail = (status: number, message: string) => new Response(message, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });

/**
 * The writing assistant (owner only). The agents run in Kerby: one conversation per (brainstorm, agent),
 * started on the agent's first message from its published `writer/<agent>` prompt. The owner's message goes
 * to that conversation and the turn streams back as an AI SDK UI message stream. The agent reads the draft
 * and changes the outline itself, through the blog's /mcp tools; the panel writes each finished outline
 * update into the draft.
 */
export async function POST(req: Request) {
  const viewer = await getViewer();
  if (!viewer?.isOwner) return fail(401, "Sign in again.");
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "Invalid request.");
  const { id, agent, text, voice } = parsed.data;
  if (!(await getBrainstorm(id))) return fail(404, "That brainstorm no longer exists.");

  let conversationId: string;
  try {
    conversationId = (await agentConversationId(id, agent)) ?? (await startConversation(id, agent, viewer.id));
  } catch (error) {
    return failure(error);
  }

  const turn = kerby().conversations.streamReply(conversationId, voice ? `${SPOKEN_PREFIX}${text}` : text, { signal: req.signal });
  const translator = createTranslator();
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      for await (const envelope of turn) for (const chunk of translator.push(envelope.event)) writer.write(chunk);
      for (const chunk of translator.end()) writer.write(chunk);
    },
    onError: (error) => {
      if (!(error instanceof KerbyError)) console.error("writer chat:", error);
      return message(error);
    },
    onEnd: () => {
      const m = appMetrics();
      m.writerTurns.add(1, { agent });
      for (const u of translator.usage) {
        m.writerTokens.add(u.inputTokens, { model: u.model, type: "input" });
        m.writerTokens.add(u.outputTokens, { model: u.model, type: "output" });
      }
    },
  });
  return createUIMessageStreamResponse({ stream, headers: NO_STORE });
}

/** A new Kerby conversation from the agent's prompt as the catalog lists it (label `production`). */
async function startConversation(brainstormId: string, agent: string, ownerId: string): Promise<string> {
  const name = `${AGENT_PREFIX}${agent}`;
  const entry = (await kerby().prompts.catalog({ prefix: AGENT_PREFIX })).find((p) => p.name === name);
  if (!entry) throw new UnknownAgent(agent);
  const conversation = await kerby().conversations.create({
    prompt: { name, version: entry.version, variables: { brainstorm_id: brainstormId } },
    externalUserId: ownerId,
  });
  return keepAgentConversation(brainstormId, agent, conversation.id);
}

class UnknownAgent extends Error {}

function failure(error: unknown): Response {
  if (error instanceof UnknownAgent) return fail(404, message(error));
  if (error instanceof KerbyNotConfigured) return fail(503, message(error));
  if (isKerbyApiError(error)) return fail(error.status >= 500 ? 502 : error.status, message(error));
  if (error instanceof KerbyError) return fail(502, message(error));
  console.error("writer chat:", error);
  return fail(500, "Something went wrong starting the conversation.");
}

function message(error: unknown): string {
  if (error instanceof UnknownAgent) return `There is no published agent "${error.message}" any more. Reload to see the current ones.`;
  return kerbyProblem(error) ?? "The agent's turn failed.";
}

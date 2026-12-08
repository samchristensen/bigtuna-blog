import "server-only";
import { isKerbyApiError, KerbyConnectionError, type StoredMessage } from "@samchristensen/kerby-sdk";
import type { UIMessage } from "ai";
import { agentConversationId } from "@/lib/brainstorms";
import { kerby, KerbyNotConfigured } from "@/lib/kerby";
import { AGENT_PREFIX } from "@/lib/writer-agents";
import { toUIMessages } from "@/lib/writer-stream";

/**
 * The writing assistant's side of Kerby for the panel: the agents to pick from, and an agent's
 * conversation so far. Owner-only: callers MUST have verified the owner.
 */

/** An agent in the panel's menu. `id` is its Kerby prompt's name without `writer/`. */
export type AgentOption = { id: string; label: string; description: string };

export const AGENT_ID = /^[\w-]{1,60}$/;

/** "first-time-reader" -> "First time reader". */
const labelOf = (id: string) => (id.charAt(0).toUpperCase() + id.slice(1)).replace(/[-_]+/g, " ");

/** The published agents (Kerby prompts `writer/*` labelled `production`), as the owner keeps them in Kerby's console. */
export async function listAgents(): Promise<AgentOption[]> {
  const entries = await kerby().prompts.catalog({ prefix: AGENT_PREFIX });
  return entries.flatMap((e) => {
    const id = e.name.slice(AGENT_PREFIX.length);
    // The chat route takes agent ids matching this; a prompt named otherwise (a nested folder) is not offered.
    return AGENT_ID.test(id) ? [{ id, label: labelOf(id), description: e.description ?? "" }] : [];
  });
}

/** The agent's conversation on this brainstorm, as the panel's messages; empty before its first message. */
export async function agentMessages(brainstormId: string, agent: string): Promise<UIMessage[]> {
  const id = await agentConversationId(brainstormId, agent);
  if (!id) return [];
  const stored: StoredMessage[] = [];
  for await (const m of kerby().conversations.messages(id)) stored.push(m);
  return toUIMessages(stored);
}

/** A failure the owner should read (Kerby's, explained): actions return its message. */
export class WriterError extends Error {}

/** What the owner reads when Kerby says no, with the fix where there is one. Null for errors that are not Kerby's (bugs). */
export function kerbyProblem(error: unknown): string | null {
  if (error instanceof KerbyNotConfigured) return error.message;
  if (error instanceof KerbyConnectionError) return "Kerby, where the agents run, can't be reached. Try again in a moment.";
  if (isKerbyApiError(error, "conversation_busy")) return "This agent is still answering. Wait for it to finish, then send again.";
  if (isKerbyApiError(error, "tool_not_granted") || isKerbyApiError(error, "unknown_tool")) {
    return `${error.message} In Kerby's console, enable the blog's tools and grant them to the blog integration.`;
  }
  if (isKerbyApiError(error)) return `Kerby: ${error.message}`;
  return null;
}

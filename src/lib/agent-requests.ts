import "server-only";
import { and, desc, eq, gt, isNotNull, sql } from "drizzle-orm";
import { after, connection } from "next/server";
import { getDb } from "@/db";
import { agentRequests, oauthClient } from "@/db/schema";
import { clientLabel, metricMethod, parseRpc, userAgentProduct, type ClientInfo, type RpcCall } from "@/lib/agent-clients";
import { appMetrics } from "@/lib/metrics";
import { MCP_TOOL_NAMES } from "@/lib/mcp";
import { assertOwner } from "@/lib/session";
import type { Viewer } from "@/lib/session";
import { isOwnTraffic } from "@/lib/own-traffic";
import { ownFilter, visitorHash, type StatsRange } from "@/lib/views";

/**
 * First-party analytics for assistants using /mcp/public and /mcp/private: one row per JSON-RPC request
 * (app/mcp/*), recorded after the response is sent. The owner's own assistants are recorded with `own` set and left out of the stats unless asked.
 *
 * Which assistant: the name it gives itself (on `initialize` in the 2025 protocol, on every request in
 * 2026-07-28), else the one its `initialize` gave within the last hour from the same visitor hash
 * (2025-era clients name themselves only once), else its User-Agent. See lib/agent-clients.ts.
 */

const SAME_AGENT_WINDOW = sql`interval '1 hour'`;
const toolNames = new Set<string>(MCP_TOOL_NAMES);

export type AgentRequest = {
  endpoint: "public" | "private";
  call: RpcCall;
  ip: string;
  userAgent: string;
  /** /mcp/private: whose token, and which OAuth app it was issued to. */
  viewer?: Viewer | null;
  oauthClientId?: string | null;
};

/** The JSON-RPC request in an MCP POST, read from a clone so the MCP handler still gets the body. */
export async function rpcOfRequest(request: Request): Promise<RpcCall | null> {
  try {
    return parseRpc(await request.clone().json());
  } catch {
    return null;
  }
}

/**
 * Records `req` once the response is sent (`after`), so analytics never slow an answer down or fail it.
 * A failure is logged, never thrown.
 */
export function recordAfterResponse(req: AgentRequest): void {
  after(() => recordAgentRequest(req).catch((e) => console.error("agent request not recorded:", e)));
}

export async function recordAgentRequest(req: AgentRequest, now: Date = new Date()): Promise<void> {
  const own = await isOwnTraffic({ viewer: req.viewer ?? null, ip: req.ip }, now);
  const db = getDb();
  const visitor = await visitorHash(req.ip, req.userAgent, now);
  const [oauthApp] = req.oauthClientId
    ? await db.select({ name: oauthClient.name }).from(oauthClient).where(eq(oauthClient.clientId, req.oauthClientId)).limit(1)
    : [];

  let info: ClientInfo | null = req.call.clientInfo;
  if (!info) {
    const [earlier] = await db
      .select({ name: agentRequests.clientName, version: agentRequests.clientVersion })
      .from(agentRequests)
      .where(
        and(
          eq(agentRequests.visitor, visitor),
          eq(agentRequests.endpoint, req.endpoint),
          eq(agentRequests.method, "initialize"),
          isNotNull(agentRequests.clientName),
          gt(agentRequests.createdAt, sql`${now}::timestamptz - ${SAME_AGENT_WINDOW}`),
        ),
      )
      .orderBy(desc(agentRequests.createdAt))
      .limit(1);
    info = earlier?.name ? { name: earlier.name, version: earlier.version } : null;
  }
  const fromUserAgent = userAgentProduct(req.userAgent);
  const client = clientLabel([info?.name, oauthApp?.name, req.userAgent]);
  info ??= fromUserAgent;

  await db.insert(agentRequests).values({
    endpoint: req.endpoint,
    client,
    clientName: info?.name ?? null,
    clientVersion: info?.version ?? null,
    method: req.call.method,
    tool: req.call.tool,
    userId: req.viewer?.id ?? null,
    visitor,
    own,
    createdAt: now,
  });
  if (own) return;
  appMetrics().agentRequests.add(1, {
    endpoint: req.endpoint,
    client,
    method: metricMethod(req.call.method),
    tool: req.call.tool ? (toolNames.has(req.call.tool) ? req.call.tool : "unknown") : "none",
  });
}

/* ---------------------------------- owner --------------------------------- */
// Everything below checks the owner itself (assertOwner throws Unauthorized), so a caller that forgets cannot expose it.

/**
 * `agents` are distinct (day, visitor) pairs, like visitors on the post stats: one assistant on one
 * machine on one day. `toolCalls` are tools/call requests, the ones that read something.
 */
export type AgentTotals = { requests: number; agents: number; toolCalls: number; readers: number; previousAgents: number };

export async function agentTotals(range: StatsRange): Promise<AgentTotals> {
  await assertOwner();
  await connection();
  const { rows } = await getDb().execute<AgentTotals>(sql`
    select
      (count(*) filter (where a.created_at >= ${range.since}))::int as "requests",
      count(distinct (date(a.created_at at time zone 'UTC'), a.visitor)) filter (where a.created_at >= ${range.since})::int as "agents",
      (count(*) filter (where a.created_at >= ${range.since} and a.method = 'tools/call'))::int as "toolCalls",
      count(distinct a.user_id) filter (where a.created_at >= ${range.since})::int as "readers",
      count(distinct (date(a.created_at at time zone 'UTC'), a.visitor)) filter (where a.created_at < ${range.since})::int as "previousAgents"
    from agent_requests a where a.created_at >= ${range.previousSince} ${ownFilter(range, "a")}`);
  return rows[0];
}

/** Per assistant, most agents first. `names` are the distinct names it sent (for spotting "Other"). */
export type AgentClientStats = { client: string; agents: number; toolCalls: number; requests: number; publicShare: number; names: string[]; lastAt: string };

export async function agentClientStats(range: StatsRange): Promise<AgentClientStats[]> {
  await assertOwner();
  await connection();
  const { rows } = await getDb().execute<AgentClientStats>(sql`
    select a.client as "client",
      count(distinct (date(a.created_at at time zone 'UTC'), a.visitor))::int as "agents",
      (count(*) filter (where a.method = 'tools/call'))::int as "toolCalls",
      count(*)::int as "requests",
      avg((a.endpoint = 'public')::int)::float8 as "publicShare",
      coalesce((array_agg(distinct a.client_name) filter (where a.client_name is not null))[1:5], '{}') as "names",
      to_char(max(a.created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "lastAt"
    from agent_requests a where a.created_at >= ${range.since} ${ownFilter(range, "a")}
    group by a.client order by "agents" desc, "toolCalls" desc`);
  return rows;
}

export type AgentToolCount = { tool: string; calls: number };

/** Which tools assistants called, most first. */
export async function agentToolCounts(range: StatsRange): Promise<AgentToolCount[]> {
  await assertOwner();
  await connection();
  const { rows } = await getDb().execute<AgentToolCount>(sql`
    select a.tool as "tool", count(*)::int as "calls" from agent_requests a
    where a.created_at >= ${range.since} and a.method = 'tools/call' and a.tool is not null ${ownFilter(range, "a")}
    group by a.tool order by "calls" desc, a.tool limit 20`);
  return rows;
}

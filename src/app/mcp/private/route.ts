import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { auth } from "@/lib/auth";
import { recordAfterResponse, rpcOfRequest } from "@/lib/agent-requests";
import { checkAgent, mcpServer, type Agent } from "@/lib/mcp";
import { clientIp } from "@/lib/rate-limit";
import { MCP_PRIVATE_PATH, siteOrigin } from "@/lib/site-url";

/**
 * /mcp/private: MCP over Streamable HTTP, stateless, behind OAuth. Every POST is answered by a fresh
 * server (lib/mcp.ts). Both the 2026-07-28 protocol and 2025-era clients are served. GET and DELETE
 * (2025 session calls) get 405. /mcp/public serves the same reading tools without sign-in.
 *
 * Every call needs an OAuth access token from this site (lib/auth.ts) bound to this URL. Without one,
 * requireMcpAuth answers 401 with the RFC 9728 challenge that starts the client's sign-in. With one,
 * checkAgent makes sure the assistant is still connected and its user not banned.
 */
const RESOURCE = `${siteOrigin()}${MCP_PRIVATE_PATH}`;

// The agent was checked in POST below and travels in authInfo, the one per-request value the factory receives.
const handler = createMcpHandler(({ authInfo }) => mcpServer(authInfo!.extra!.agent as Agent), {
  maxRequestBodySize: 512 * 1024,
  onerror: (e) => console.error("mcp:", e),
});

export const POST = requireMcpAuth(
  auth,
  async (request, claims) => {
    const clientId = String(claims.azp);
    const scopes = typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : [];
    const check = await checkAgent(String(claims.sub), clientId, scopes);
    if (!check.ok) return refusal(check.status, check.message);
    const call = await rpcOfRequest(request);
    if (call) {
      recordAfterResponse({
        endpoint: "private",
        call,
        ip: clientIp(request.headers),
        userAgent: request.headers.get("user-agent") ?? "",
        viewer: check.agent.viewer,
        oauthClientId: clientId,
      });
    }
    return handler.fetch(request, {
      authInfo: {
        token: request.headers.get("authorization")?.replace(/^\S+\s+/, "") ?? "",
        clientId,
        scopes,
        expiresAt: claims.exp,
        extra: { agent: check.agent },
      },
    });
  },
  { resource: RESOURCE },
);

/** A JSON-RPC error. 401 carries the RFC 9728 challenge, so the client signs in again (a disconnected assistant). */
function refusal(status: 401 | 403, message: string): Response {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (status === 401) {
    headers.set("WWW-Authenticate", `Bearer error="invalid_token", error_description="${message}", resource_metadata="${siteOrigin()}/.well-known/oauth-protected-resource${MCP_PRIVATE_PATH}"`);
  }
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message } }), { status, headers });
}

import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { auth } from "@/lib/auth";
import { checkAgent, mcpServer, type Agent } from "@/lib/mcp";
import { siteOrigin } from "@/lib/site-url";

/**
 * MCP over Streamable HTTP, stateless: every POST is answered by a fresh server (lib/mcp.ts). Both the
 * 2026-07-28 protocol and 2025-era clients are served. GET and DELETE (2025 session calls) get 405.
 *
 * Every call needs an OAuth access token from this site (lib/auth.ts). Without one, requireMcpAuth
 * answers 401 with the RFC 9728 challenge that starts the client's sign-in. With one, checkAgent makes
 * sure the assistant is still connected and its user not banned. Public reading without an account
 * stays on the plain HTTP surfaces (llms.txt, /feed.json, /writing/<slug>.md).
 */
const RESOURCE = `${siteOrigin()}/mcp`;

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
    headers.set("WWW-Authenticate", `Bearer error="invalid_token", error_description="${message}", resource_metadata="${siteOrigin()}/.well-known/oauth-protected-resource/mcp"`);
  }
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message } }), { status, headers });
}

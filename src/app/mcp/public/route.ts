import { createMcpHandler } from "@modelcontextprotocol/server";
import { recordAfterResponse, rpcOfRequest } from "@/lib/agent-requests";
import { mcpServer, PUBLIC_AGENT } from "@/lib/mcp";
import { clientIp, hit } from "@/lib/rate-limit";

/**
 * /mcp/public: the reading tools with no sign-in, as a signed-out reader (public posts only, the same
 * read rule as llms.txt and /feed.json). Streamable HTTP, stateless, like /mcp/private; any token sent
 * here is ignored, so nothing private can come through it.
 */
const handler = createMcpHandler(() => mcpServer(PUBLIC_AGENT), {
  maxRequestBodySize: 512 * 1024,
  onerror: (e) => console.error("mcp public:", e),
});

/** Plenty for an agent reading the whole site a few times over; bounds what one IP can cost us. */
const REQUESTS_PER_IP_HOUR = 600;

export async function POST(request: Request): Promise<Response> {
  const ip = clientIp(request.headers);
  if (!(await hit(`mcp:ip:${ip}`, REQUESTS_PER_IP_HOUR, 3600))) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests from this address. Try again within the hour." } },
      { status: 429, headers: { "Retry-After": "600" } },
    );
  }
  const call = await rpcOfRequest(request);
  if (call) recordAfterResponse({ endpoint: "public", call, ip, userAgent: request.headers.get("user-agent") ?? "" });
  // No authInfo: whatever Authorization header came along is never read.
  return handler.fetch(request);
}

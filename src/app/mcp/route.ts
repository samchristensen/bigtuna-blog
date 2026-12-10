import { connection } from "next/server";
import { MCP_PRIVATE_PATH, MCP_PUBLIC_PATH, siteOrigin } from "@/lib/site-url";

/**
 * The MCP server used to live here. It is two now: /mcp/public (no sign-in, public posts) and
 * /mcp/private (sign in: private posts you are invited to). An old client gets a JSON-RPC error that
 * says where to go; a person who opens it gets the same as text.
 */
async function moved(): Promise<Response> {
  // At request time, not prerendered at build (where the origin is not configured).
  await connection();
  const origin = siteOrigin();
  const message = `This MCP server moved. Use ${origin}${MCP_PUBLIC_PATH} (public posts, no sign-in) or ${origin}${MCP_PRIVATE_PATH} (sign in for private posts you are invited to).`;
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, { status: 410 });
}

export const GET = moved;
export const POST = moved;

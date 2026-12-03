import { auth } from "@/lib/auth";

/**
 * OAuth discovery for MCP clients: protected resource metadata (RFC 9728) for /mcp and authorization
 * server metadata (RFC 8414). Better Auth answers these itself once the request reaches its handler;
 * anything else under /.well-known is a 404 from it.
 */
export function GET(request: Request) {
  return auth.handler(request);
}

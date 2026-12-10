/**
 * Pure helpers for recording MCP requests (lib/agent-requests.ts): what a JSON-RPC body asks for, and
 * which assistant sent it. Tested in agent-clients.test.ts.
 */

/** The `_meta` key 2026-07-28 clients put their name and version under on every request. */
export const CLIENT_INFO_META_KEY = "io.modelcontextprotocol/clientInfo";

export type ClientInfo = { name: string; version: string | null };
export type RpcCall = { method: string; tool: string | null; clientInfo: ClientInfo | null };

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function clientInfoOf(v: unknown): ClientInfo | null {
  if (!isObject(v)) return null;
  const name = str(v.name, 80);
  return name ? { name, version: str(v.version, 40) } : null;
}

/**
 * The JSON-RPC request in a POST body: its method, the tool for tools/call, and the client's name from
 * `initialize` (2025 protocol) or the per-request `_meta` (2026-07-28). Null for notifications,
 * responses, batches and anything that is not JSON-RPC: those are not counted.
 */
export function parseRpc(body: unknown): RpcCall | null {
  if (!isObject(body) || body.id === undefined || body.id === null) return null;
  const method = str(body.method, 60);
  if (!method) return null;
  const params = isObject(body.params) ? body.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  return {
    method,
    tool: method === "tools/call" ? str(params.name, 60) : null,
    clientInfo: clientInfoOf(params.clientInfo) ?? clientInfoOf(meta[CLIENT_INFO_META_KEY]),
  };
}

/**
 * Assistants worth naming, matched against what a client calls itself (clientInfo.name, the OAuth
 * app's name, then the User-Agent). Order matters: the first match wins, so more specific names
 * ("claude-code") come before broader ones ("claude").
 */
const KNOWN_CLIENTS: [label: string, pattern: RegExp][] = [
  ["Claude Code", /claude[-_ ]?code/i],
  ["Claude", /claude|anthropic/i],
  ["Codex", /codex/i],
  ["ChatGPT", /chatgpt|openai/i],
  ["OpenCode", /opencode/i],
  ["Cursor", /cursor/i],
  ["VS Code", /visual[-_ ]studio[-_ ]code|vscode|copilot/i],
  ["Gemini CLI", /gemini/i],
  ["Pi", /^pi(?:[-_/ ]|$)|pi-mcp/i],
  ["Goose", /goose/i],
  ["Windsurf", /windsurf|codeium/i],
  ["Zed", /^zed\b/i],
  ["LM Studio", /lm[-_ ]?studio/i],
  ["Cline", /cline/i],
  ["Perplexity", /perplexity/i],
  ["MCP Inspector", /inspector/i],
];

/** Every label `clientLabel` can return; metrics use only these (bounded cardinality). */
export const CLIENT_LABELS = [...KNOWN_CLIENTS.map(([label]) => label), "Other"] as const;

/** The assistant's label for stats and metrics: a known name, or "Other". */
export function clientLabel(candidates: (string | null | undefined)[]): string {
  for (const c of candidates) {
    if (!c) continue;
    const hit = KNOWN_CLIENTS.find(([, pattern]) => pattern.test(c));
    if (hit) return hit[0];
  }
  return "Other";
}

/** The product in a User-Agent ("claude-code/2.1.0 (cli)" -> name claude-code, version 2.1.0). */
export function userAgentProduct(userAgent: string): ClientInfo | null {
  const m = /^\s*([^\s/()]+)(?:\/([^\s()]+))?/.exec(userAgent);
  return m ? { name: m[1].slice(0, 80), version: m[2]?.slice(0, 40) ?? null } : null;
}

/** MCP methods named in metrics; anything else is "other". */
const KNOWN_METHODS = new Set([
  "initialize",
  "ping",
  "server/discover",
  "tools/list",
  "tools/call",
  "prompts/list",
  "prompts/get",
  "resources/list",
  "resources/read",
  "resources/templates/list",
  "completion/complete",
  "logging/setLevel",
  "subscriptions/listen",
]);

export const metricMethod = (method: string) => (KNOWN_METHODS.has(method) ? method : "other");

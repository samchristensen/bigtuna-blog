import assert from "node:assert/strict";
import { test } from "node:test";
import { CLIENT_INFO_META_KEY, clientLabel, metricMethod, parseRpc, userAgentProduct } from "./agent-clients";

test("parseRpc reads the method, the tool and the client's name in both protocol eras", () => {
  assert.deepEqual(parseRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "claude-code", version: "2.1.0" } } }), {
    method: "initialize",
    tool: null,
    clientInfo: { name: "claude-code", version: "2.1.0" },
  });
  assert.deepEqual(parseRpc({ jsonrpc: "2.0", id: "a", method: "tools/call", params: { name: "get_post", arguments: {}, _meta: { [CLIENT_INFO_META_KEY]: { name: "codex-mcp-client" } } } }), {
    method: "tools/call",
    tool: "get_post",
    clientInfo: { name: "codex-mcp-client", version: null },
  });
  assert.deepEqual(parseRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }), { method: "tools/list", tool: null, clientInfo: null });
  // Notifications, responses, batches and junk are not counted.
  assert.equal(parseRpc({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  assert.equal(parseRpc({ jsonrpc: "2.0", id: 3, result: {} }), null);
  assert.equal(parseRpc([{ jsonrpc: "2.0", id: 1, method: "ping" }]), null);
  assert.equal(parseRpc("nope"), null);
  // Long names are cut.
  assert.equal(parseRpc({ id: 1, method: "initialize", params: { clientInfo: { name: "x".repeat(500) } } })!.clientInfo!.name.length, 80);
});

test("clientLabel names known assistants from clientInfo, the OAuth app or the User-Agent", () => {
  assert.equal(clientLabel(["claude-code"]), "Claude Code");
  assert.equal(clientLabel(["claude-ai"]), "Claude");
  assert.equal(clientLabel(["openai-mcp"]), "ChatGPT");
  assert.equal(clientLabel(["codex-mcp-client"]), "Codex");
  assert.equal(clientLabel(["opencode"]), "OpenCode");
  assert.equal(clientLabel(["cursor-vscode"]), "Cursor");
  assert.equal(clientLabel(["Visual Studio Code"]), "VS Code");
  assert.equal(clientLabel(["gemini-cli-mcp-client"]), "Gemini CLI");
  assert.equal(clientLabel(["pi"]), "Pi");
  assert.equal(clientLabel(["pi-mcp-adapter"]), "Pi");
  assert.equal(clientLabel(["pipeline-bot"]), "Other");
  // The first candidate that matches wins; unknown ones fall through to the next.
  assert.equal(clientLabel(["my-tool", null, "claude-code/2.1.0 (cli)"]), "Claude Code");
  assert.equal(clientLabel([undefined, "", "node"]), "Other");
});

test("userAgentProduct and metricMethod", () => {
  assert.deepEqual(userAgentProduct("claude-code/2.1.0 (external, cli)"), { name: "claude-code", version: "2.1.0" });
  assert.deepEqual(userAgentProduct("node"), { name: "node", version: null });
  assert.equal(userAgentProduct(""), null);
  assert.equal(metricMethod("tools/call"), "tools/call");
  assert.equal(metricMethod("whatever/i-like"), "other");
});

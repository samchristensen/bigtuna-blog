import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_LINKS, CLI_CLIENTS } from "./agent-install";

const url = "https://blog.bigtuna.dev/mcp/public";
const link = (id: string, u = url) => APP_LINKS.find((l) => l.id === id)!.href(u);

test("one-click links match each client's documented format", () => {
  // Cursor and LM Studio: base64 of {"url": ...}, URL-encoded (values from their docs' examples).
  assert.equal(link("cursor"), "cursor://anysphere.cursor-deeplink/mcp/install?name=bigtuna&config=eyJ1cmwiOiJodHRwczovL2Jsb2cuYmlndHVuYS5kZXYvbWNwL3B1YmxpYyJ9");
  assert.equal(
    link("cursor", "https://blog.bigtuna.dev/mcp/private"),
    "cursor://anysphere.cursor-deeplink/mcp/install?name=bigtuna&config=eyJ1cmwiOiJodHRwczovL2Jsb2cuYmlndHVuYS5kZXYvbWNwL3ByaXZhdGUifQ%3D%3D",
  );
  assert.equal(link("lmstudio"), "lmstudio://add_mcp?name=bigtuna&config=eyJ1cmwiOiJodHRwczovL2Jsb2cuYmlndHVuYS5kZXYvbWNwL3B1YmxpYyJ9");
  assert.equal(link("vscode"), "vscode:mcp/install?%7B%22name%22%3A%22bigtuna%22%2C%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fblog.bigtuna.dev%2Fmcp%2Fpublic%22%7D");
  assert.equal(link("claude"), "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=bigtuna&connectorUrl=https%3A%2F%2Fblog.bigtuna.dev%2Fmcp%2Fpublic");
  const goose = new URL(link("goose"));
  assert.equal(goose.protocol, "goose:");
  assert.equal(goose.searchParams.get("url"), url);
  assert.equal(goose.searchParams.get("type"), "streamable_http");
  assert.ok(!link("goose").includes("+"), "spaces must be %20");
});

test("CLI commands carry the URL, and the private one signs in", () => {
  for (const c of CLI_CLIENTS) {
    assert.ok(c.lines(url, "public")[0].includes(url), c.id);
    assert.ok(!c.lines(url, "public").some((l) => /login|auth/.test(l)), `${c.id}: public needs no sign-in`);
  }
  assert.deepEqual(CLI_CLIENTS.find((c) => c.id === "claude-code")!.lines("https://x/mcp/private", "private"), [
    "claude mcp add --transport http --scope user bigtuna https://x/mcp/private",
    "claude mcp login bigtuna",
  ]);
});

/**
 * How each assistant adds this site's MCP server: the commands and one-click links behind the home
 * page's "Read with your AI" dialog (components/use-with-ai.tsx). Pure, client-safe; tested in
 * agent-install.test.ts. Checked against each client's docs in December 2026; when a client changes
 * its CLI, fix it here.
 */

/** The name the server is added under in every client. */
export const SERVER_NAME = "bigtuna";

export type Access = "public" | "private";

export type CliClient = {
  id: string;
  label: string;
  /** Shell lines to copy; the first adds the server. */
  lines: (url: string, access: Access) => string[];
  /** A sentence under the commands (where to sign in, what to type next). */
  note: (access: Access) => string;
  docs: string;
};

const ask = "Then ask it something like “summarize Sam's latest post”.";

export const CLI_CLIENTS: CliClient[] = [
  {
    id: "claude-code",
    label: "Claude Code",
    lines: (url, access) => [`claude mcp add --transport http --scope user ${SERVER_NAME} ${url}`, ...(access === "private" ? [`claude mcp login ${SERVER_NAME}`] : [])],
    note: (access) => (access === "private" ? `Signs you in with Google or GitHub (or run /mcp in a session). ${ask}` : ask),
    docs: "https://code.claude.com/docs/en/mcp",
  },
  {
    id: "codex",
    label: "Codex",
    lines: (url, access) => [`codex mcp add ${SERVER_NAME} --url ${url}`, ...(access === "private" ? [`codex mcp login ${SERVER_NAME}`] : [])],
    note: (access) => (access === "private" ? `The login opens your browser to sign in. ${ask}` : ask),
    docs: "https://developers.openai.com/codex/mcp",
  },
  {
    id: "opencode",
    label: "OpenCode",
    lines: (url, access) => [`opencode mcp add ${SERVER_NAME} --url ${url} --global`, ...(access === "private" ? [`opencode mcp auth ${SERVER_NAME}`] : [])],
    note: (access) => (access === "private" ? `The auth step opens your browser to sign in. ${ask}` : ask),
    docs: "https://opencode.ai/docs/mcp-servers/",
  },
  {
    id: "pi",
    label: "Pi",
    lines: (url, access) => [`pi mcp add ${SERVER_NAME} --url ${url}`, ...(access === "private" ? [`pi mcp login ${SERVER_NAME}`] : [])],
    note: (access) => (access === "private" ? `Needs Pi 0.99 or newer (built-in MCP). The login opens your browser. ${ask}` : `Needs Pi 0.99 or newer (built-in MCP). ${ask}`),
    docs: "https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/mcp.md",
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    lines: (url) => [`gemini mcp add --transport http ${SERVER_NAME} ${url}`],
    note: (access) => (access === "private" ? `Then sign in from a session with /mcp auth ${SERVER_NAME}. ${ask}` : ask),
    docs: "https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md",
  },
  {
    id: "vscode",
    label: "VS Code",
    lines: (url) => [`code --add-mcp '${JSON.stringify({ name: SERVER_NAME, type: "http", url })}'`],
    note: (access) => (access === "private" ? `Copilot Chat asks you to sign in the first time it uses it. ${ask}` : ask),
    docs: "https://code.visualstudio.com/docs/agents/reference/mcp-configuration",
  },
];

/** Standard base64 of a UTF-8 string, in the browser and on the server. */
function base64(s: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
}

export type AppLink = {
  id: string;
  label: string;
  href: (url: string) => string;
  /** No link can carry the URL (ChatGPT): copy it before opening, and say so. */
  copyFirst?: boolean;
  hint: string;
};

/**
 * One-click installs. Custom-scheme links (cursor:, vscode:, goose:, lmstudio:) open the app, which
 * asks before adding anything. claude.ai prefills its "Add custom connector" dialog. ChatGPT has no such
 * link: it opens the plugins page with the URL on the clipboard.
 */
export const APP_LINKS: AppLink[] = [
  {
    id: "claude",
    label: "Claude",
    href: (url) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${SERVER_NAME}&connectorUrl=${encodeURIComponent(url)}`,
    hint: "Opens the connector form, filled in",
  },
  {
    id: "chatgpt",
    label: "ChatGPT",
    href: () => "https://chatgpt.com/plugins",
    copyFirst: true,
    hint: "Copies the URL, opens Plugins to paste it",
  },
  {
    id: "cursor",
    label: "Cursor",
    href: (url) => `cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER_NAME}&config=${encodeURIComponent(base64(JSON.stringify({ url })))}`,
    hint: "One-click install",
  },
  {
    id: "vscode",
    label: "VS Code",
    href: (url) => `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: SERVER_NAME, type: "http", url }))}`,
    hint: "One-click install",
  },
  {
    id: "goose",
    label: "Goose",
    href: (url) =>
      `goose://extension?${new URLSearchParams({ type: "streamable_http", url, id: SERVER_NAME, name: SERVER_NAME, description: "Sam's writing on bigtuna.dev" })
        .toString()
        .replace(/\+/g, "%20")}`,
    hint: "Adds it as an extension",
  },
  {
    id: "lmstudio",
    label: "LM Studio",
    href: (url) => `lmstudio://add_mcp?name=${SERVER_NAME}&config=${encodeURIComponent(base64(JSON.stringify({ url })))}`,
    hint: "One-click install",
  },
];

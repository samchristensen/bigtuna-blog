import { expect, test } from "@playwright/test";

// Titles of the sample posts created by scripts/seed-dev.ts.
const PUBLIC_POST = "Why every playoff bracket I fill out is wrong";
const PROJECT_POST = "Building bigtuna.dev: a blog that feels like home";
const PRIVATE_POSTS = ["A private note", "Private posts without leaking titles"];

test("home shows the list with the newest post marked, and only public posts", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Hey, I'm Sam." })).toBeVisible();
  await expect(page.locator("[data-post]").first()).toContainText("Latest");
  await expect(page.locator("[data-post]", { hasText: "Latest" })).toHaveCount(1);
  for (const title of PRIVATE_POSTS) await expect(page.getByText(title)).toHaveCount(0);
  await page.getByRole("link", { name: /who.s behind the tuna/ }).click();
  await expect(page).toHaveURL(/\/about$/);
});

test("the AI line opens the MCP setup dialog, public by default, private on request", async ({ page }) => {
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: "Read along with your AI" });
  // A click before hydration does nothing, so click until the dialog opens.
  await expect(async () => {
    await page.getByRole("button", { name: /read along with your AI/i }).click();
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(dialog.getByRole("tabpanel")).toContainText("claude mcp add --transport http --scope user bigtuna");
  await expect(dialog.getByRole("tabpanel")).toContainText("/mcp/public");
  await dialog.getByRole("radio", { name: /my invites/ }).click();
  await dialog.getByRole("tab", { name: "Codex" }).click();
  await expect(dialog.getByRole("tabpanel")).toContainText("codex mcp login bigtuna");
  await expect(dialog.getByRole("link", { name: /Cursor/ })).toHaveAttribute("href", /^cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?name=bigtuna&config=/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("/mcp/public answers MCP without sign-in; /mcp/private asks for it", async ({ request }) => {
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  const init = await request.post("/mcp/public", {
    headers,
    data: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } },
  });
  expect(init.status()).toBe(200);
  expect(await init.text()).toContain("bigtuna.dev");
  const priv = await request.post("/mcp/private", { headers, data: {} });
  expect(priv.status()).toBe(401);
  expect(priv.headers()["www-authenticate"]).toContain("/.well-known/oauth-protected-resource/mcp/private");
});

test("/writing redirects to the list on the home page, keeping the filter", async ({ page }) => {
  await page.goto("/writing#tag-sports");
  await expect(page).toHaveURL(/\/#tag-sports$/);
  await expect(page.getByRole("group", { name: "Filter posts" }).getByRole("link", { name: /^sports/ })).toHaveAttribute("aria-current", "true");
});

test("the command menu opens with / and filters as you type", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("dialog", { name: "Command menu" });
  // A key pressed before the page hydrates does nothing, so press again until the menu opens.
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(menu).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.type("search");
  await expect(menu.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(page.getByRole("searchbox", { name: "Search posts" })).toBeFocused();

  // A bare letter is just a letter now: it must not navigate.
  await page.goto("/");
  await page.keyboard.press("a");
  await expect(page).toHaveURL(/\/$/);
});

test("the writing list filters by search and by tag, and sorts", async ({ page }) => {
  await page.goto("/");
  const rows = page.locator("[data-post]");
  await expect(rows.filter({ hasText: PUBLIC_POST })).toHaveCount(1);
  for (const title of PRIVATE_POSTS) await expect(page.getByText(title)).toHaveCount(0);

  await page.getByRole("searchbox", { name: "Search posts" }).fill("playoff bracket");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(PUBLIC_POST);
  await expect(page.getByText("1 post", { exact: true })).toBeVisible();

  await page.getByRole("searchbox", { name: "Search posts" }).fill("no post says this");
  await expect(rows).toHaveCount(0);
  await expect(page.getByText("Nothing matches.")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search posts" }).fill("");

  const chips = page.getByRole("group", { name: "Filter posts" });
  await chips.getByRole("link", { name: /^sports/ }).click();
  await expect(page).toHaveURL(/#tag-sports$/);
  await expect(chips.getByRole("link", { name: /^sports/ })).toHaveAttribute("aria-current", "true");
  await expect(rows.filter({ hasText: PUBLIC_POST })).toHaveCount(1);
  await expect(rows.filter({ hasText: PROJECT_POST })).toHaveCount(0);

  await chips.getByRole("link", { name: /^Projects/ }).click();
  await expect(page).toHaveURL(/#projects$/);
  await expect(rows.filter({ hasText: PROJECT_POST })).toHaveCount(1);
  await expect(rows.filter({ hasText: PUBLIC_POST })).toHaveCount(0);

  await chips.getByRole("link", { name: /^All/ }).click();
  await page.getByRole("combobox", { name: "Sort posts" }).selectOption("oldest");
  await expect(rows.first()).toContainText(PUBLIC_POST);
});

test("the admin sends signed-out visitors to the login page", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
});

test("a private post shows the same gate as a missing one and never its title", async ({ page }) => {
  for (const path of ["/writing/private-note", "/writing/no-such-post"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "This one's invite-only." })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Email" })).toBeVisible();
    for (const title of PRIVATE_POSTS) await expect(page.getByText(title)).toHaveCount(0);
    await expect(page).toHaveTitle(/^Post · bigtuna\.dev$/);
  }
});

test("a post ends with its tags and a quiet link to the post on why I write", async ({ page }) => {
  await page.goto("/writing/playoff-brackets");
  const footer = page.locator("article > footer");
  await expect(footer.getByRole("link", { name: "#sports" })).toHaveAttribute("href", "/#tag-sports");
  await expect(footer.getByRole("link", { name: /Why I write/ })).toHaveAttribute("href", "/writing/why-am-i-doing-this");
});

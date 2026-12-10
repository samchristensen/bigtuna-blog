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

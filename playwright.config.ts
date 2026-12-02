import { defineConfig, devices } from "@playwright/test";

/**
 * Browser smoke tests against a production build (the standalone server, as in the Docker image). They expect the sample
 * posts from `pnpm db:seed:dev` in the database. CI seeds a throwaway Postgres; locally they run against
 * the dev database from .env.local. Run: `pnpm test:e2e`.
 */
const port = Number(process.env.E2E_PORT ?? 3200);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  // CI uses the Chrome preinstalled on GitHub's runners instead of downloading Playwright's (~30 s).
  use: { baseURL, trace: "retain-on-failure", ...(process.env.CI ? { channel: "chrome" } : {}) },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  // Same runtime as the Docker image: the standalone server with static files copied beside it.
  webServer: {
    command:
      "pnpm build && cp -R .next/static .next/standalone/.next/ && cp -R public .next/standalone/ && " +
      "node --env-file-if-exists=.env.local .next/standalone/server.js",
    env: { PORT: String(port), HOSTNAME: "127.0.0.1" },
    url: `${baseURL}/healthz`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});

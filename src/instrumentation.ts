export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Dynamic on purpose: this file is also loaded for the edge runtime, where these modules do not exist.
  const { startTelemetry } = await import("./instrumentation.node");
  startTelemetry();
  if (!process.env.DATABASE_URL) {
    if (process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is not set");
    return;
  }
  const { runMigrations } = await import("./db/migrate");
  const { ensureOwner } = await import("./db/ensure-owner");
  await runMigrations();
  await ensureOwner();
  // The writing assistant's starting agents, only while KERBY_SEED_KEY (an admin key) is set; in the
  // background, since Kerby may come up after the blog. Remove the variable once it has run.
  if (process.env.KERBY_SEED_KEY) {
    const { seedAgentsFromEnv } = await import("./lib/writer-agents");
    void seedAgentsFromEnv().then(
      (outcomes) => console.log(`Kerby agents: ${outcomes?.map((o) => `writer/${o.agent} ${o.outcome}`).join(", ")}`),
      (error) => console.error("Kerby agents: seeding failed:", error instanceof Error ? error.message : error),
    );
  }
}

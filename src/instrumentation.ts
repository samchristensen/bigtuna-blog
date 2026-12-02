export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.DATABASE_URL) {
    if (process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is not set");
    return;
  }
  // Dynamic on purpose: this file is also loaded for the edge runtime, where `pg` does not exist.
  const { runMigrations } = await import("./db/migrate");
  const { ensureOwner } = await import("./db/ensure-owner");
  await runMigrations();
  await ensureOwner();
}

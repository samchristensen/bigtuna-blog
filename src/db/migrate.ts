import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

/** Any fixed number; only runMigrations takes this advisory lock. */
const MIGRATION_LOCK = 4_204_202;

/**
 * Applies pending SQL migrations from ./drizzle. Safe to run on every boot. Concurrent callers (instances
 * booting together, test files running in parallel) wait on a Postgres advisory lock: without it two of
 * them can both see a migration as pending on a fresh database and the second one fails.
 */
export async function runMigrations() {
  // A session-level advisory lock needs one real session. Neon's pooled endpoint (PgBouncer, transaction
  // mode) cannot hold it, so use the direct URL (DATABASE_URL_UNPOOLED) when there is one. Ending the
  // session frees the lock even if the unlock fails.
  const client = new Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK]);
    await migrate(drizzle(client), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  } finally {
    await client.end();
  }
}

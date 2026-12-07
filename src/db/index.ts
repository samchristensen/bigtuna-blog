import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pool?: Pool };

// A missing DATABASE_URL is tolerated here so `next build` (which has no database) can import this
// module; the server refuses to boot without it (see instrumentation.ts) and queries would fail anyway.
function createPool() {
  const p = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, idleTimeoutMillis: 30_000 });
  // A restarted or failed-over database drops idle connections; an unhandled 'error' on an idle client would
  // crash the process. The pool discards the dead client and the next query opens a new one.
  p.on("error", (err) => console.error("idle database client error:", err.message));
  return p;
}

/** The process's one pool (survives dev HMR). pg connects lazily, on the first query. For a dedicated connection; queries use getDb(). */
export function pool() {
  return (globalForDb.pool ??= createPool());
}

/** The application database handle (Drizzle over node-postgres, with the app schema). */
export type Db = NodePgDatabase<typeof schema>;

let instance: Db | undefined;

export function getDb(): Db {
  return (instance ??= drizzle(pool(), { schema }));
}

/** Ends the pool so a short-lived process (a test file) can exit instead of waiting out idle clients. */
export async function closeDb() {
  const p = globalForDb.pool;
  globalForDb.pool = undefined;
  instance = undefined;
  await p?.end();
}

/** A LIKE pattern matching any text that contains `text` literally (its `%`, `_` and `\` escaped). */
export function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, "\\$&")}%`;
}

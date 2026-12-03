import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pool?: Pool };

// A missing DATABASE_URL is tolerated here so `next build` (which has no database) can import this
// module; the server refuses to boot without it (see instrumentation.ts) and queries would fail anyway.
function createPool() {
  return new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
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

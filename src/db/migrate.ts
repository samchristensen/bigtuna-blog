import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb } from "./index";

/** Applies pending SQL migrations from ./drizzle. Safe to run on every boot. */
export async function runMigrations() {
  await migrate(getDb(), { migrationsFolder: path.join(process.cwd(), "drizzle") });
}

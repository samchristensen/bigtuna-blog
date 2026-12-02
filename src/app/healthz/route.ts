import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";

/** Railway health check: 200 when the app can reach Postgres, 503 otherwise. Never cached. */
export async function GET() {
  await connection();
  const headers = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };
  try {
    await getDb().execute(sql`select 1`);
    return new Response("ok", { headers });
  } catch (error) {
    console.error("healthz: database check failed", error);
    return new Response("database unavailable", { status: 503, headers });
  }
}

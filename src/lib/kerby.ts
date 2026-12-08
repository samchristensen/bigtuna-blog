import "server-only";
import { Kerby } from "@samchristensen/kerby-sdk";

/**
 * The one Kerby client (the writing assistant's agents run there). Reads KERBY_BASE_URL and KERBY_API_KEY
 * once, on first use rather than at import so `next build` (which has no secrets) still works, and throws
 * naming the missing variable. The key is the `blog` integration's, scope `conversations` only; it never
 * reaches the browser or a log.
 */
let client: Kerby | undefined;

export class KerbyNotConfigured extends Error {}

export function kerby(): Kerby {
  if (client) return client;
  const baseUrl = process.env.KERBY_BASE_URL?.trim();
  const apiKey = process.env.KERBY_API_KEY?.trim();
  const missing = [!baseUrl && "KERBY_BASE_URL", !apiKey && "KERBY_API_KEY"].filter(Boolean);
  if (missing.length) throw new KerbyNotConfigured(`The writing assistant needs ${missing.join(" and ")} on the server.`);
  client = new Kerby({ baseUrl: baseUrl!, apiKey: apiKey! });
  return client;
}

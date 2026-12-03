import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { getDb, type Db } from "@/db";
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "@/db/schema";
import { WRITE_SCOPE } from "@/lib/oauth-scopes";

/**
 * An assistant connected to someone's account = their stored OAuth consent for that client (lib/auth.ts).
 * The MCP route checks it on every call (isConnected), so deleting it cuts the assistant off at once,
 * even though its last access token (a signed JWT) would otherwise stay valid for up to an hour.
 */

export type Connection = {
  clientId: string;
  /** What the app calls itself: its own claim, never proof. */
  name: string | null;
  /** Where its sign-ins are sent back to (the host of its first redirect URI). */
  returnHost: string;
  scopes: string[];
  connectedAt: Date;
};

/** A Connection as the account pages show it (client components get plain data). */
export type ConnectionRow = { clientId: string; name: string | null; returnHost: string; canDraft: boolean; connectedAt: string };

export const toConnectionRow = (c: Connection): ConnectionRow => ({
  clientId: c.clientId,
  name: c.name,
  returnHost: c.returnHost,
  canDraft: c.scopes.includes(WRITE_SCOPE),
  connectedAt: c.connectedAt.toISOString(),
});

/** Host of a URL, or the whole value when it has none (a native app's private-use scheme). */
export function hostOf(value: string): string {
  try {
    return new URL(value).host || value;
  } catch {
    return value;
  }
}

export async function listConnections(userId: string): Promise<Connection[]> {
  await connection();
  const rows = await getDb()
    .select({ clientId: oauthConsent.clientId, scopes: oauthConsent.scopes, connectedAt: oauthConsent.updatedAt, name: oauthClient.name, redirectUris: oauthClient.redirectUris })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.updatedAt));
  return rows.map(({ redirectUris, ...r }) => ({ ...r, returnHost: hostOf(redirectUris[0] ?? "") }));
}

export async function isConnected(userId: string, clientId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
    .limit(1);
  return rows.length > 0;
}

/**
 * Disconnects one assistant (`clientId`) or all of them from a user: the consent (so a new connection
 * asks again) and every token issued to it. Pass a transaction to make it part of a larger change (a ban).
 */
export async function disconnect(db: Pick<Db, "delete">, userId: string, clientId?: string) {
  const forUser = <T extends typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken>(t: T) =>
    clientId ? and(eq(t.userId, userId), eq(t.clientId, clientId)) : eq(t.userId, userId);
  await db.delete(oauthAccessToken).where(forUser(oauthAccessToken));
  await db.delete(oauthRefreshToken).where(forUser(oauthRefreshToken));
  await db.delete(oauthConsent).where(forUser(oauthConsent));
}

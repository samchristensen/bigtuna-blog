/**
 * Integration test against the real database (skipped when DATABASE_URL is unset): emailed sign-in
 * links go only to addresses I know, within caps that bound how many emails we pay for.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { eq, inArray, like } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { bannedEmails, people, rateLimits } from "@/db/schema";
import type * as SignInLinksModule from "./sign-in-links";
import { mockSession } from "./test-session";

const run = randomBytes(4).toString("hex");
const addr = (n: string) => `${n}-${run}@example.com`;
const owner = addr("owner");
const listed = addr("listed");
const doubleClicker = addr("double");
const banned = addr("banned");

describe("emailed sign-in links", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, () => {
  let links: typeof SignInLinksModule;
  let ipN = 0;
  // A fresh IP per request, so the per-IP cap never interferes.
  const ask = (email: string) => links.mayRequestSignInLink(email, `ip-${run}-${ipN++}`);
  /** Clears the 60-second repeat guard, standing in for a minute passing. */
  const waitAMinute = (email: string) => getDb().delete(rateLimits).where(eq(rateLimits.key, `link:repeat:${email}`));

  before(async () => {
    mock.module("next/server", { namedExports: { connection: async () => {} } });
    mockSession();
    links = await import("./sign-in-links");
    await runMigrations();
    process.env.OWNER_EMAIL = owner;
    const db = getDb();
    await db.insert(people).values([{ email: listed }, { email: doubleClicker }]);
    await db.insert(bannedEmails).values({ email: banned });
  });

  after(async () => {
    const db = getDb();
    await db.delete(rateLimits).where(like(rateLimits.key, `%${run}%`));
    await db.delete(people).where(inArray(people.email, [listed, doubleClicker]));
    await db.delete(bannedEmails).where(eq(bannedEmails.email, banned));
    await closeDb();
  });

  test("strangers and banned addresses never get a link", async () => {
    assert.equal(await ask(addr("stranger")), false);
    assert.equal(await ask(banned), false);
  });

  test("a double submit or retry sends one email, not two", async () => {
    const results = await Promise.all([ask(doubleClicker), ask(doubleClicker), ask(doubleClicker)]);
    assert.equal(results.filter(Boolean).length, 1);
  });

  test("an address gets at most 2 links a day, the owner included, with case and spaces ignored", async () => {
    for (const email of [owner, listed]) {
      assert.equal(await ask(email), true, `first link to ${email}`);
      await waitAMinute(email);
      assert.equal(await ask(` ${email.toUpperCase()} `), true, `second link to ${email}`);
      await waitAMinute(email);
      assert.equal(await ask(email), false, `third link to ${email}`);
    }
  });
});

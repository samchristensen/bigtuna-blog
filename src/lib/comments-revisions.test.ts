/**
 * Integration test against the real database (skipped when DATABASE_URL is unset): comments follow
 * the post read rule and the posting rules (anyone signed in, unless banned), and a revision restore
 * round-trips a post's text.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { eq, inArray, like } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { bannedEmails, people as peopleTable, postInvites, postRevisions, posts, rateLimits, user } from "@/db/schema";
import type * as CommentsModule from "./comments";
import type * as PeopleModule from "./people";
import type { JSONContent } from "./editor/schema";
import type * as RevisionsModule from "./revisions";
import type { Viewer } from "./session";
import { mockSession, testSession } from "./test-session";

const run = randomBytes(4).toString("hex");
const slug = (n: string) => `c-${run}-${n}`;
const doc = (text: string): JSONContent => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

const person = (n: string, isOwner = false): Viewer => ({ id: `t-${run}-${n}`, email: `${n}-${run}@example.com`, name: n === "owner" ? "Sam" : "", isOwner });
const alice = person("alice");
const bob = person("bob");
const carol = person("carol");
const dave = person("dave");
const owner = person("owner", true);
const people = [alice, bob, carol, dave, owner];

describe("comments and revisions", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, () => {
  let comments: typeof CommentsModule;
  let revisions: typeof RevisionsModule;
  let peopleLib: typeof PeopleModule;
  const ids: Record<string, string> = {};

  before(async () => {
    // See public-surfaces.test.ts: connection() must be stubbed before the modules load.
    mock.module("next/server", { namedExports: { connection: async () => {} } });
    mockSession();
    testSession.viewer = owner;
    comments = await import("./comments");
    revisions = await import("./revisions");
    peopleLib = await import("./people");
    await runMigrations();
    const db = getDb();
    process.env.OWNER_EMAIL = owner.email;
    await db.insert(user).values(people.map((p) => ({ id: p.id, email: p.email, name: p.name })));
    const specs = [
      { n: "pub", status: "published", visibility: "public" },
      { n: "priv", status: "published", visibility: "private" },
      { n: "draft", status: "draft", visibility: "public" },
    ] as const;
    for (const sp of specs) {
      const [p] = await db
        .insert(posts)
        .values({ slug: slug(sp.n), title: `T ${sp.n}`, status: sp.status, visibility: sp.visibility, publishedAt: new Date() })
        .returning({ id: posts.id });
      ids[sp.n] = p.id;
    }
    const erin = `erin-${run}@example.com`; // invited to a private post, not on the People list
    await db.insert(postInvites).values([alice.email, erin].map((email) => ({ postId: ids.priv, email })));
    // Dave has an account but is not on the People list.
    await db.insert(peopleTable).values([alice, bob, carol].map((p) => ({ email: p.email })));
  });

  after(async () => {
    const db = getDb();
    await db.delete(posts).where(inArray(posts.slug, Object.keys(ids).map(slug)));
    await db.delete(user).where(inArray(user.id, people.map((p) => p.id)));
    await db.delete(bannedEmails).where(inArray(bannedEmails.email, people.map((p) => p.email)));
    await db.delete(peopleTable).where(inArray(peopleTable.email, people.map((p) => p.email)));
    await db.delete(rateLimits).where(like(rateLimits.key, `%${run}%`));
    await closeDb();
  });

  const ip = (n: string) => `ip-${run}-${n}`;
  const rejects = (p: Promise<unknown>, message: RegExp) => assert.rejects(p, (e: Error) => e instanceof comments.CommentError && message.test(e.message));

  test("comments are visible exactly to viewers who can read the post", async () => {
    await comments.addComment(slug("pub"), alice, { body: "Hello\r\n\r\n\r\n\r\nworld  ", name: "  Alice   A " }, ip("a"));
    await comments.addComment(slug("priv"), alice, { body: "private hello", name: "Alice A" }, ip("a"));

    const pubAnon = await comments.listComments(slug("pub"), null);
    assert.equal(pubAnon?.length, 1);
    assert.equal(pubAnon[0].body, "Hello\n\nworld"); // CRLF normalized, blank lines capped, trimmed
    assert.equal(pubAnon[0].authorName, "Alice A");
    assert.equal(pubAnon[0].authorEmail, undefined, "emails are for the owner only");
    assert.equal((await comments.listComments(slug("pub"), owner))?.[0].authorEmail, alice.email);

    assert.equal(await comments.listComments(slug("priv"), null), null);
    assert.equal(await comments.listComments(slug("priv"), bob), null);
    assert.equal((await comments.listComments(slug("priv"), alice))?.[0].body, "private hello");
    assert.equal((await comments.listComments(slug("priv"), owner))?.length, 1);
    assert.equal(await comments.listComments(slug("missing"), owner), null);
  });

  test("posting needs a signed-in reader, a readable live post and a real body", async () => {
    await rejects(comments.addComment(slug("pub"), null, { body: "hi" }, ip("x")), /Sign in/);
    await rejects(comments.addComment(slug("priv"), bob, { body: "hi", name: "Bob" }, ip("b")), /closed/);
    await rejects(comments.addComment(slug("missing"), bob, { body: "hi", name: "Bob" }, ip("b")), /closed/);
    await rejects(comments.addComment(slug("draft"), owner, { body: "hi" }, ip("o")), /closed/);
    await rejects(comments.addComment(slug("pub"), bob, { body: "  \n ", name: "Bob" }, ip("b")), /Write something/);
    await rejects(comments.addComment(slug("pub"), bob, { body: "x".repeat(2001), name: "Bob" }, ip("b")), /under 2000/);
    await rejects(comments.addComment(slug("pub"), bob, { body: "hi" }, ip("b")), /name/);
  });

  test("a reader may post 5 comments a minute", async () => {
    for (let i = 0; i < 5; i++) await comments.addComment(slug("pub"), carol, { body: `n${i}`, name: "Carol" }, ip(`c${i}`));
    await rejects(comments.addComment(slug("pub"), carol, { body: "one too many", name: "Carol" }, ip("c9")), /a lot/);
  });

  test("authors delete their own comments, the owner deletes any, and a ban hides and blocks", async () => {
    await comments.addComment(slug("pub"), bob, { body: "bob was here", name: "Bob" }, ip("b"));
    const list = (await comments.listComments(slug("pub"), bob))!;
    const bobs = list.find((c) => c.body === "bob was here")!;
    const alices = list.find((c) => c.authorName === "Alice A")!;
    assert.equal(bobs.mine, true);
    assert.equal(alices.mine, false);

    assert.equal(await comments.deleteComment(alices.id, bob), false);
    assert.equal(await comments.deleteComment(bobs.id, bob), true);
    assert.equal(await comments.deleteComment(bobs.id, bob), false, "already deleted");

    const carols = (await comments.listComments(slug("pub"), owner))!.filter((c) => c.authorName === "Carol");
    assert.equal(await comments.deleteComment(carols[0].id, owner), true);

    assert.equal(await comments.banCommentAuthor(alices.id), alice.email);
    assert.equal(await peopleLib.isBanned(alice.email.toUpperCase()), true);
    assert.equal(await peopleLib.isPerson(alice.email), false, "a ban takes them off the People list");
    assert.equal(await peopleLib.maySignIn(alice.email), false, "banned addresses get no emailed link, even when invited");
    assert.equal((await comments.listComments(slug("pub"), owner))!.some((c) => c.authorName === "Alice A"), false);
    assert.equal((await comments.listComments(slug("priv"), alice))!.length, 0);
    await rejects(comments.addComment(slug("pub"), alice, { body: "back again" }, ip("a2")), /isn't available/);
    await assert.rejects(peopleLib.addPerson(alice.email, "Alice"), /banned/);

    // The owner can't be banned.
    await comments.addComment(slug("pub"), owner, { body: "author reply" }, ip("o"));
    const mine = (await comments.listComments(slug("pub"), owner))!.find((c) => c.byOwner)!;
    assert.equal(await comments.banCommentAuthor(mine.id), null);
  });

  test("anyone signed in may comment; emailed links go only to the owner, people and invitees", async () => {
    assert.equal(await peopleLib.maySignIn(dave.email), false, "unknown address");
    assert.equal(await peopleLib.maySignIn(owner.email.toUpperCase()), true);
    assert.equal(await peopleLib.maySignIn(` ${bob.email.toUpperCase()} `), true, "on the list");
    assert.equal(await peopleLib.maySignIn(`erin-${run}@example.com`), true, "invited to a private post");

    await comments.addComment(slug("pub"), dave, { body: "dave was here", name: "Dave" }, ip("d"));

    await peopleLib.addPerson(` ${dave.email.toUpperCase()} `, "Dave");
    assert.equal(await peopleLib.maySignIn(dave.email), true);
    const row = (await peopleLib.listPeople()).find((p) => p.email === dave.email);
    assert.deepEqual([row?.name, row?.comments], ["Dave", 1]);

    await peopleLib.removePerson(dave.email);
    assert.equal(await peopleLib.maySignIn(dave.email), false);
    await comments.addComment(slug("pub"), dave, { body: "again", name: "Dave" }, ip("d"));
    assert.equal((await comments.listComments(slug("pub"), null))!.some((c) => c.body === "dave was here"), true, "their comments stay");
    await assert.rejects(peopleLib.addPerson(owner.email, ""), /your own address/);
  });

  test("a person is the account with their email, or the one the owner attaches", async () => {
    const db = getDb();
    const stranger = { id: `t-${run}-zed`, email: `zed-${run}@example.com`, name: "Zed Z" };
    await db.insert(user).values(stranger);
    await peopleLib.addPerson(carol.email, "Carol from work");
    await peopleLib.addPerson(`mom-${run}@example.com`, "Mom");
    const find = async (email: string) => (await peopleLib.listPeople()).find((p) => p.email === email);

    assert.equal((await find(carol.email))?.account?.id, carol.id, "same email: matched on its own");
    assert.equal((await find(carol.email))?.account?.attached, false);
    assert.equal((await find(`mom-${run}@example.com`))?.account, null, "no account yet");
    const unattached = await peopleLib.listUnattachedUsers();
    assert.equal(unattached.some((u) => u.id === stranger.id), true);
    assert.equal(unattached.some((u) => u.id === carol.id), false, "already matched by email");
    assert.equal(unattached.some((u) => u.id === owner.id), false, "never the owner");

    await peopleLib.attachPersonToUser(`mom-${run}@example.com`, stranger.id);
    const mom = await find(`mom-${run}@example.com`);
    assert.deepEqual([mom?.account?.id, mom?.account?.attached], [stranger.id, true]);
    assert.equal((await peopleLib.listUnattachedUsers()).some((u) => u.id === stranger.id), false);
    await assert.rejects(peopleLib.attachPersonToUser(carol.email, stranger.id), /already/, "one account per person");
    await assert.rejects(peopleLib.attachPersonToUser(`mom-${run}@example.com`, owner.id), /your own/);

    await peopleLib.detachPersonFromUser(`mom-${run}@example.com`);
    assert.equal((await find(`mom-${run}@example.com`))?.account, null);

    await peopleLib.removePerson(carol.email);
    await peopleLib.removePerson(`mom-${run}@example.com`);
    await db.delete(user).where(eq(user.id, stranger.id));
  });

  test("restoring a revision round-trips the post's text and records it as a fresh version", async () => {
    const db = getDb();
    const id = ids.draft;
    const a = { title: "Version A", description: "first", content: doc("alpha") };
    const b = { title: "Version B", description: "second", content: doc("beta") };

    await db.update(posts).set(a).where(eq(posts.id, id));
    await revisions.recordVersion(db, id, "human");
    await db.update(posts).set(b).where(eq(posts.id, id));
    await revisions.recordVersion(db, id, "human"); // same author, open version: updated in place
    const [onlyOne] = await revisions.listRevisions(id);
    assert.equal((await revisions.listRevisions(id)).length, 1);
    assert.deepEqual((await revisions.getRevision(id, onlyOne.id))?.content, b.content);

    await db.update(posts).set(a).where(eq(posts.id, id));
    await revisions.recordVersion(db, id, "agent", { reason: "mcp" });
    const [agentRev] = await revisions.listRevisions(id);
    assert.deepEqual([agentRev.number, agentRev.author], [2, "agent"]);

    await revisions.restoreRevision(id, { title: b.title, description: b.description, content: b.content });
    const [restored] = await db.select().from(posts).where(eq(posts.id, id));
    assert.deepEqual({ title: restored.title, description: restored.description, content: restored.content }, b);

    const after = await revisions.listRevisions(id);
    assert.equal(after.length, 3);
    assert.deepEqual([after[0].number, after[0].author, after[0].reason], [3, "human", "restore"]);
    assert.deepEqual((await revisions.getRevision(id, after[0].id))?.content, b.content);
    assert.equal(await revisions.getRevision(ids.pub, after[0].id), null, "a revision is only found under its own post");
  });

  test("only the newest versions are kept", async () => {
    const id = ids.pub;
    for (let i = 0; i < revisions.KEEP_REVISIONS + 5; i++) await revisions.recordVersion(getDb(), id, "human", { fresh: true });
    const rows = await getDb().select({ id: postRevisions.id }).from(postRevisions).where(eq(postRevisions.postId, id));
    assert.equal(rows.length, revisions.KEEP_REVISIONS);
    assert.equal((await revisions.listRevisions(id))[0].number, revisions.KEEP_REVISIONS + 5);
  });
});

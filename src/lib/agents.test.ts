/**
 * Integration test against the real database (skipped when DATABASE_URL is unset): search, "changed
 * since" and tags follow the read rule; changed_at/version move only for changes readers can see; an
 * agent edits drafts only, never over changes it has not read, and publishes only what the owner reviewed.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { eq, inArray, like, sql } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { agentRequests, bannedEmails, comments, oauthClient, oauthConsent, postInvites, posts, tags, user } from "@/db/schema";
import type * as PostsModule from "./posts";
import type { Viewer } from "./session";
import { mockSession, testSession } from "./test-session";

const run = randomBytes(4).toString("hex");
const word = `zebrafish${run}`;
const slug = (n: string) => `t-${run}-${n}`;
const viewer = (email: string, isOwner = false): Viewer => ({ id: email, email, name: email, isOwner });
const alice = viewer(`alice-${run}@example.com`);
const owner = viewer("owner@example.com", true);
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const created: string[] = [];

/** JSON-RPC over an MCP handler, as a 2025-era client; returns the result. */
function rpcClient(handler: { fetch: (r: Request) => Promise<Response> }) {
  let id = 0;
  return async (method: string, params: object) => {
    const res = await handler.fetch(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      }),
    );
    const raw = await res.text();
    // A legacy (2025) exchange may answer as one SSE event.
    return JSON.parse(raw.startsWith("{") ? raw : raw.split("\n").find((l) => l.startsWith("data:"))!.slice(5)).result;
  };
}

describe("agent surfaces", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, () => {
  let q: typeof PostsModule;

  before(async () => {
    // posts.ts calls next's connection(), which throws outside a request (see public-surfaces.test.ts).
    mock.module("next/server", { namedExports: { connection: async () => {}, after: () => {} } });
    mockSession();
    testSession.viewer = owner;
    q = await import("./posts");
    await runMigrations();
    const db = getDb();
    const rows = [
      { n: "pub", status: "published" as const, visibility: "public" as const },
      { n: "priv", status: "published" as const, visibility: "private" as const },
      { n: "draft", status: "draft" as const, visibility: "public" as const },
    ];
    for (const r of rows) {
      const [p] = await db
        .insert(posts)
        .values({ slug: slug(r.n), title: `Title ${r.n}`, content: doc(`About the ${word} in ${r.n}.`), status: r.status, visibility: r.visibility, publishedAt: r.status === "published" ? new Date("2026-01-02T00:00:00Z") : null })
        .returning({ id: posts.id });
      created.push(p.id);
      if (r.n === "priv") await db.insert(postInvites).values({ postId: p.id, email: alice.email });
    }
  });

  after(async () => {
    const db = getDb();
    await db.delete(posts).where(inArray(posts.id, created));
    await db.delete(tags).where(like(tags.name, `%${run}%`));
    await db.delete(oauthClient).where(eq(oauthClient.clientId, `c-${run}`));
    await db.delete(user).where(eq(user.id, `u-${run}`));
    await db.delete(bannedEmails).where(eq(bannedEmails.email, alice.email));
    await closeDb();
  });

  const idOf = (n: string) => created[["pub", "priv", "draft"].indexOf(n)];
  // Only this file's posts: other test files write posts concurrently (and "changed since" would see theirs).
  const found = async (v: Viewer | null, query: Parameters<typeof q.findPosts>[1]) =>
    (await q.findPosts(v, { ...query, limit: 100 }))
      .map((p) => p.slug)
      .filter((s) => s.startsWith(`t-${run}-`))
      .sort();

  test("search finds body text, only in posts the viewer may read, with a snippet", async () => {
    assert.deepEqual(await found(null, { query: word, limit: 50 }), [slug("pub")]);
    assert.deepEqual(await found(alice, { query: word, limit: 50 }), [slug("priv"), slug("pub")]);
    // The owner reads everything live; the draft is not live.
    assert.deepEqual(await found(owner, { query: word, limit: 50 }), [slug("priv"), slug("pub")]);
    const [hit] = await q.findPosts(null, { query: word, limit: 1 });
    assert.match(hit.snippet ?? "", new RegExp(`\\*\\*${word}\\*\\*`));
  });

  test("since lists posts changed after it; invites do not count as a change", async () => {
    const db = getDb();
    // The database's clock, which sets changed_at; the inserts above happened before it.
    const { rows } = await db.execute<{ t: string }>(sql`select now()::text as t`);
    const t0 = new Date(rows[0].t);
    const [before] = await db.select({ version: posts.version }).from(posts).where(eq(posts.id, idOf("priv")));
    await db.insert(postInvites).values({ postId: idOf("priv"), email: "bob@example.com" });
    const [unchanged] = await db.select({ version: posts.version }).from(posts).where(eq(posts.id, idOf("priv")));
    assert.equal(unchanged.version, before.version, "an invite moved the version");
    assert.deepEqual(await found(alice, { since: t0, limit: 50 }), []);

    await db.update(posts).set({ title: "Title pub, edited" }).where(eq(posts.id, idOf("pub")));
    assert.deepEqual(await found(null, { since: t0, limit: 50 }), [slug("pub")]);
    assert.deepEqual(await found(alice, { since: t0, limit: 50 }), [slug("pub")]);
    const p = (await q.findPosts(null, { since: t0, limit: 100 })).find((r) => r.slug === slug("pub"))!;
    assert.ok(p.modifiedAt > t0 && p.publishedAt < t0);
  });

  test("tag filter follows the read rule", async () => {
    const db = getDb();
    const [t] = await db.insert(tags).values({ name: `t-${run}` }).returning({ id: tags.id });
    const { postTags } = await import("@/db/schema");
    await db.insert(postTags).values(["pub", "priv", "draft"].map((n) => ({ postId: idOf(n), tagId: t.id })));
    assert.deepEqual(await found(null, { tag: `t-${run}`, limit: 50 }), [slug("pub")]);
    assert.deepEqual(await found(alice, { tag: `T-${run}`, limit: 50 }), [slug("priv"), slug("pub")]);
  });

  test("an agent publishes only the version the owner reviewed", async () => {
    const { id, version } = await q.createAgentDraft({ title: `Agent ${run}`, description: "", content: doc("first"), tags: [] });
    created.push(id);
    await assert.rejects(q.publishReviewedDraft(id), /Not reviewed/);

    assert.equal(await q.markReviewed(id, version), true);
    const edited = await q.updateAgentDraft(id, version, { content: doc("second") });
    assert.equal(edited.version, version + 1);
    // The owner looked at `version`; the agent changed it since.
    await assert.rejects(q.publishReviewedDraft(id), /Not reviewed/);
    assert.equal(await q.markReviewed(id, version), false, "a stale editor marked the new version reviewed");

    assert.equal(await q.markReviewed(id, edited.version), true);
    const { slug: published } = await q.publishReviewedDraft(id);
    assert.equal((await q.getPostBySlug(published, null))?.title, `Agent ${run}`);
  });

  test("a post with outline notes (beats) can't be published or scheduled", async () => {
    const content = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Intro" }] },
        { type: "beat", content: [{ type: "paragraph", content: [{ type: "text", text: `planning ${word}` }] }] },
      ],
    };
    const { id, version } = await q.createAgentDraft({ title: `Beats ${run}`, description: "", content, tags: [] });
    created.push(id);
    assert.equal(await q.markReviewed(id, version), true);
    await assert.rejects(q.publishReviewedDraft(id), /outline notes/);
    await assert.rejects(q.publishPost(id), /outline notes/);
    await assert.rejects(q.schedulePost(id, new Date(Date.now() + 86_400_000)), /outline notes/);
    const [row] = await getDb().select({ status: posts.status }).from(posts).where(eq(posts.id, id));
    assert.equal(row.status, "draft");
  });

  test("an agent never overwrites unseen changes or live posts; a stale admin editor cannot overwrite the agent", async () => {
    const { id, version } = await q.createAgentDraft({ title: `Agent2 ${run}`, description: "", content: doc("one"), tags: [] });
    created.push(id);
    await q.markReviewed(id, version);
    await q.updateAgentDraft(id, version, { title: `Agent2 ${run} b` });
    await assert.rejects(q.updateAgentDraft(id, version, { title: "stale" }), /changed since you read it/);

    const input = {
      title: "from a stale editor",
      description: "",
      content: doc("stale"),
      slug: slug("agent2"),
      visibility: "public" as const,
      tags: [],
      invites: [],
      isProject: false,
      repoUrl: null,
      liveUrl: null,
      stack: [],
      coverImage: null,
      seriesId: null,
      seriesPosition: null,
    };
    await assert.rejects(q.savePost(id, input), /changed after you opened it/);
    await assert.rejects(q.publishPost(id), /changed after you opened it/);
    assert.equal((await q.getPostById(id))?.title, `Agent2 ${run} b`);

    await assert.rejects(q.updateAgentDraft(idOf("pub"), 0, { title: "x" }), /not a draft/);
  });

  test("an agent can make a draft private; that is a change the owner must review again", async () => {
    const { id, version } = await q.createAgentDraft({ title: `Agent3 ${run}`, description: "", content: doc("x"), tags: [] });
    created.push(id);
    await q.markReviewed(id, version);
    const { version: next } = await q.updateAgentDraft(id, version, { visibility: "private" });
    assert.equal(next, version + 1);
    assert.equal((await q.getPostById(id))?.visibility, "private");
    await assert.rejects(q.publishReviewedDraft(id), /Not reviewed/);
    await assert.rejects(q.updateAgentDraft(idOf("pub"), 0, { visibility: "private" }), /not a draft/);
  });

  test("an agent adds and removes tags on a live post or a draft, keeping the others; a draft needs another look", async () => {
    const tag = (n: string) => `${n}-${run}`;
    const live = await q.changeAgentTags(slug("pub"), { add: [tag("Alpha"), `t-${run}`] });
    assert.ok(live.tags.includes(tag("alpha")) && live.tags.includes(`t-${run}`));
    // Adding what is there already changes nothing.
    assert.deepEqual((await q.changeAgentTags(slug("pub"), { add: [tag("alpha")] })).tags, live.tags);

    const { id, version } = await q.createAgentDraft({ title: `Agent4 ${run}`, description: "", content: doc("x"), tags: [tag("one")] });
    created.push(id);
    await q.markReviewed(id, version);
    assert.deepEqual((await q.changeAgentTags(id, { add: [tag("two")] })).tags, [tag("one"), tag("two")]);
    await assert.rejects(q.publishReviewedDraft(id), /Not reviewed/);
    // An editor tab opened before the tags changed cannot save over them.
    await assert.rejects(q.publishPost(id), /changed after you opened it/);
    await assert.rejects(q.changeAgentTags(id, { add: ["a", "b", "c", "d", "e", "f", "g"].map(tag) }), /at most 8 tags/);
    await assert.rejects(q.changeAgentTags("no-such-post", { add: [tag("x")] }), /No post/);

    // Removing: the last post using a tag takes the tag with it; a tag still in use elsewhere stays.
    assert.deepEqual((await q.changeAgentTags(id, { remove: [tag("two"), tag("not-there")] })).tags, [tag("one")]);
    const names = async () => (await q.listTagUsage()).map((t) => t.name);
    assert.ok(!(await names()).includes(tag("two")));
    assert.deepEqual((await q.changeAgentTags(slug("pub"), { remove: [tag("alpha")] })).tags.includes(tag("alpha")), false);
    assert.ok((await names()).includes(`t-${run}`), "a tag other posts still use was deleted");
  });

  test("rename_tag renames on every post and merges into an existing tag; list_tags counts live posts and drafts", async () => {
    const tag = (n: string) => `${n}-${run}`;
    await q.changeAgentTags(slug("pub"), { add: [tag("js")] });
    await q.changeAgentTags(slug("priv"), { add: [tag("js"), tag("javascript")] });
    await q.changeAgentTags(idOf("draft"), { add: [tag("javascript")] });
    const usage = async (n: string) => (await q.listTagUsage()).find((t) => t.name === n);
    assert.deepEqual(await usage(tag("javascript")), { name: tag("javascript"), published: 1, drafts: 1 });

    assert.deepEqual(await q.renameTag(tag("JS"), tag("javascript")), { from: tag("js"), to: tag("javascript"), posts: 2 });
    assert.equal(await usage(tag("js")), undefined);
    assert.deepEqual(await usage(tag("javascript")), { name: tag("javascript"), published: 2, drafts: 1 });
    // The post that had both keeps one.
    assert.equal((await q.getPostById(idOf("priv")))!.tags.filter((t) => t === tag("javascript")).length, 1);
    await assert.rejects(q.renameTag(tag("js"), tag("x")), /There is no tag/);
  });

  const clientId = `c-${run}`;
  const connect = async () => {
    const now = new Date();
    await getDb().insert(oauthConsent).values({ id: `consent-${run}`, clientId, userId: `u-${run}`, scopes: ["openid", "posts:write"], createdAt: now, updatedAt: now });
  };

  test("a reader's token reads what the reader may read and never gets drafting tools, even with the write scope", async () => {
    const db = getDb();
    await db.insert(user).values({ id: `u-${run}`, name: "Alice", email: alice.email });
    await db.insert(oauthClient).values({ id: clientId, clientId, name: "Test assistant", redirectUris: ["https://assistant.example/cb"] });
    await connect();
    const { checkAgent, mcpServer } = await import("./mcp");
    const { createMcpHandler } = await import("@modelcontextprotocol/server");
    const check = await checkAgent(`u-${run}`, clientId, ["openid", "posts:write"]);
    assert.ok(check.ok);
    assert.equal(check.agent.viewer.email, alice.email);
    assert.equal(check.agent.canWrite, false);

    const rpc = rpcClient(createMcpHandler(() => mcpServer(check.agent)));
    const tools: { name: string }[] = (await rpc("tools/list", {})).tools;
    assert.deepEqual(tools.map((t) => t.name).sort(), ["fetch", "get_post", "list_posts", "search", "search_posts"]);
    const priv = await rpc("tools/call", { name: "get_post", arguments: { slug: slug("priv") } });
    assert.ok(!priv.isError && priv.content[0].text.includes("Title priv"));
    const draft = await rpc("tools/call", { name: "get_post", arguments: { slug: slug("draft") } });
    assert.equal(draft.isError, true);
  });

  test("/mcp/public reads as a signed-out reader; search and fetch follow the read rule", async () => {
    const { mcpServer, PUBLIC_AGENT } = await import("./mcp");
    const { createMcpHandler } = await import("@modelcontextprotocol/server");
    const rpc = rpcClient(createMcpHandler(() => mcpServer(PUBLIC_AGENT)));
    const tools: { name: string }[] = (await rpc("tools/list", {})).tools;
    assert.deepEqual(tools.map((t) => t.name).sort(), ["fetch", "get_post", "list_posts", "search", "search_posts"]);

    const search = await rpc("tools/call", { name: "search", arguments: { query: word } });
    const { siteOrigin } = await import("./site-url");
    assert.deepEqual(search.structuredContent, { results: [{ id: slug("pub"), title: "Title pub, edited", url: `${siteOrigin()}/writing/${slug("pub")}` }] });
    assert.deepEqual(JSON.parse(search.content[0].text), search.structuredContent);

    const fetched = await rpc("tools/call", { name: "fetch", arguments: { id: slug("pub") } });
    assert.ok(!fetched.isError);
    assert.equal(fetched.structuredContent.id, slug("pub"));
    assert.ok(fetched.structuredContent.text.includes(word));
    for (const hidden of ["priv", "draft"]) {
      const r = await rpc("tools/call", { name: "fetch", arguments: { id: slug(hidden) } });
      assert.equal(r.isError, true, `fetch returned the ${hidden} post`);
      const g = await rpc("tools/call", { name: "get_post", arguments: { slug: slug(hidden) } });
      assert.equal(g.isError, true, `get_post returned the ${hidden} post`);
    }
  });

  test("MCP requests are recorded with the assistant's name, carried over from initialize; the owner's flagged and left out of the stats", async () => {
    const { recordAgentRequest, agentClientStats } = await import("./agent-requests");
    const { statsRange } = await import("./views");
    const db = getDb();
    // Names unique to this run, so other runs' rows never match.
    const claude = `claude-code-${run}`;
    const other = `other-${run}`;
    const ownerTool = `codex-${run}`;
    const base = { endpoint: "public" as const, ip: "203.0.113.7", userAgent: `node-${run}` };
    await recordAgentRequest({ ...base, call: { method: "initialize", tool: null, clientInfo: { name: claude, version: "2.1.0" } } });
    // A 2025-era client names itself only on initialize; later calls from the same visitor inherit it.
    await recordAgentRequest({ ...base, call: { method: "tools/call", tool: "search", clientInfo: null } });
    // Another machine that never names itself: its User-Agent.
    await recordAgentRequest({ ...base, userAgent: `${other}/1.0`, call: { method: "tools/call", tool: "fetch", clientInfo: null } });
    // The owner's own assistant is kept, flagged own: the stats leave it out, and its network is remembered.
    await recordAgentRequest({ ...base, endpoint: "private", viewer: { ...owner, id: `u-${run}` }, call: { method: "tools/call", tool: "get_post", clientInfo: { name: ownerTool, version: null } } });

    const rows = await db
      .select({ client: agentRequests.client, name: agentRequests.clientName, version: agentRequests.clientVersion, method: agentRequests.method, tool: agentRequests.tool, own: agentRequests.own })
      .from(agentRequests)
      .where(inArray(agentRequests.clientName, [claude, other, ownerTool]))
      .orderBy(agentRequests.createdAt);
    assert.deepEqual(rows, [
      { client: "Claude Code", name: claude, version: "2.1.0", method: "initialize", tool: null, own: false },
      { client: "Claude Code", name: claude, version: "2.1.0", method: "tools/call", tool: "search", own: false },
      { client: "Other", name: other, version: "1.0", method: "tools/call", tool: "fetch", own: false },
      { client: "Codex", name: ownerTool, version: null, method: "tools/call", tool: "get_post", own: true },
    ]);
    const stats = await agentClientStats(statsRange(7));
    assert.ok(stats.find((c) => c.client === "Claude Code")!.toolCalls >= 1);
    assert.equal(stats.find((c) => c.names.includes(ownerTool)), undefined, "the owner's assistant is hidden by default");
    assert.ok((await agentClientStats(statsRange(7, { includeOwn: true }))).some((c) => c.names.includes(ownerTool)));
    await db.delete(agentRequests).where(inArray(agentRequests.clientName, [claude, other, ownerTool]));
    await (await import("./own-traffic")).forgetOwnerNetwork(base.ip);
  });

  test("disconnecting an assistant cuts it off on its next call", async () => {
    const { checkAgent } = await import("./mcp");
    const { disconnect, listConnections } = await import("./connections");
    assert.deepEqual((await listConnections(`u-${run}`)).map((c) => [c.name, c.returnHost]), [["Test assistant", "assistant.example"]]);
    await disconnect(getDb(), `u-${run}`, clientId);
    assert.deepEqual(await listConnections(`u-${run}`), []);
    assert.deepEqual(await checkAgent(`u-${run}`, clientId, ["openid"]), { ok: false, status: 401, message: "This assistant was disconnected. Connect it again to continue." });
  });

  test("banning someone disconnects their assistants, and a banned account's token is refused", async () => {
    const db = getDb();
    const { checkAgent } = await import("./mcp");
    const { banCommentAuthor } = await import("./comments");
    await connect();
    const [c] = await db.insert(comments).values({ postId: idOf("pub"), userId: `u-${run}`, body: "hi" }).returning({ id: comments.id });
    assert.equal(await banCommentAuthor(c.id), alice.email);
    const afterBan = await checkAgent(`u-${run}`, clientId, ["openid"]);
    assert.ok(!afterBan.ok && afterBan.status === 401, "the ban left the assistant connected");
    // Even if it connects again, the ban refuses it.
    await connect();
    const reconnected = await checkAgent(`u-${run}`, clientId, ["openid"]);
    assert.ok(!reconnected.ok && reconnected.status === 403, "a banned account's assistant was let in");
  });
});

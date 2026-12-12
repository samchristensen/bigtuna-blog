/**
 * Integration test against the real database (skipped when DATABASE_URL is unset): a post's versions
 * alternate between the owner typing (human) and the assistant's edits (agent), see lib/revisions.ts.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { posts } from "@/db/schema";
import type * as PostsModule from "./posts";
import type * as RevisionsModule from "./revisions";
import type { PostInput } from "./posts";
import { mockSession } from "./test-session";

const run = randomBytes(4).toString("hex");
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const edit = (id: string, find: string, replace: string) => ({ id, find, replace });
const created: string[] = [];

describe("versions", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, () => {
  let r: typeof RevisionsModule;
  let q: typeof PostsModule;
  const input = (n: string, text: string, extra: Partial<PostInput> = {}): PostInput => ({
    title: `Title ${n}`,
    description: "",
    content: doc(text),
    slug: `v-${run}-${n}`,
    visibility: "public",
    tags: [],
    invites: [],
    isProject: false,
    repoUrl: null,
    liveUrl: null,
    stack: [],
    coverImage: null,
    seriesId: null,
    seriesPosition: null,
    ...extra,
  });
  const newPost = async (n: string) => {
    const [p] = await getDb().insert(posts).values({ slug: `v-${run}-${n}`, title: `Title ${n}`, content: doc("start") }).returning({ id: posts.id, version: posts.version });
    created.push(p.id);
    await getDb().update(posts).set({ reviewedVersion: p.version }).where(eq(posts.id, p.id));
    return p.id;
  };
  const list = async (id: string) => (await r.listRevisions(id)).reverse();

  before(async () => {
    mock.module("next/server", { namedExports: { connection: async () => {}, after: () => {} } });
    mockSession();
    r = await import("./revisions");
    q = await import("./posts");
    await runMigrations();
  });

  after(async () => {
    if (created.length) await getDb().delete(posts).where(inArray(posts.id, created));
    await closeDb();
  });

  test("human and agent versions alternate; accepting updates the agent version", async () => {
    const id = await newPost("alt");
    await q.savePost(id, input("alt", "one"));
    await q.savePost(id, input("alt", "one two"));
    let vs = await list(id);
    assert.equal(vs.length, 1, "typing updates one version in place");
    assert.deepEqual([vs[0].number, vs[0].author], [1, "human"]);

    const review = await r.startAgentReview(id, [edit("e1", "one", "uno")]);
    assert.equal(review.number, 2);
    vs = await list(id);
    assert.deepEqual(vs.map((v) => v.author), ["human", "agent"]);
    assert.deepEqual(vs[1].edits, [{ ...edit("e1", "one", "uno"), status: "pending" }]);
    assert.deepEqual((await r.getRevision(id, vs[1].id))?.content, doc("one two"));

    // A second review before the owner types is appended to the same agent version.
    const again = await r.startAgentReview(id, [edit("e1", "one", "uno"), edit("e2", "two", "dos")]);
    assert.deepEqual([again.revisionId, again.number], [review.revisionId, 2]);
    assert.deepEqual((await list(id))[1].edits?.map((e) => e.id), ["e1", "e2"]);
    assert.equal((await list(id)).length, 2);

    // Accepting is a save authored by the agent: the agent version is updated in place.
    await q.savePost(id, input("alt", "uno two", { author: "agent" }));
    vs = await list(id);
    assert.equal(vs.length, 2);
    assert.deepEqual((await r.getRevision(id, vs[1].id))?.content, doc("uno two"));

    // Typing next starts v3.
    await q.savePost(id, input("alt", "uno two three"));
    vs = await list(id);
    assert.deepEqual(vs.map((v) => [v.number, v.author]), [[1, "human"], [2, "agent"], [3, "human"]]);
    assert.deepEqual((await r.getRevision(id, vs[1].id))?.content, doc("uno two"), "the agent version keeps its text");

    // Restoring v1 starts a fresh human version even though the open one is human.
    await r.restoreRevision(id, { title: "Title alt", description: "", content: doc("one two") });
    vs = await list(id);
    assert.deepEqual([vs[3].number, vs[3].author, vs[3].reason], [4, "human", "restore"]);
    assert.deepEqual((await r.previousRevision(id, vs[3].id))?.content, doc("uno two three"));
    assert.equal(await r.previousRevision(id, vs[0].id), null);
  });

  test("a published version is frozen; changes that are not text create nothing", async () => {
    const id = await newPost("pub");
    await q.savePost(id, input("pub", "body"));
    await q.publishPost(id);
    let vs = await list(id);
    assert.equal(vs.length, 1);
    assert.ok(vs[0].publishedAt);

    await q.savePost(id, input("pub", "body", { tags: ["only-tags"] }));
    assert.equal((await list(id)).length, 1, "tags alone create no version");

    await q.savePost(id, input("pub", "body edited"));
    vs = await list(id);
    assert.deepEqual(vs.map((v) => [v.number, v.author, !!v.publishedAt]), [[1, "human", true], [2, "human", false]]);

    await q.unpublishPost(id);
    assert.equal((await list(id)).length, 2, "unpublish records nothing");
  });

  test("decideEdits changes only pending edits, in any version; pendingEdits lists the pending ones", async () => {
    const id = await newPost("decide");
    await q.savePost(id, input("decide", "a b c"));
    await r.startAgentReview(id, [edit("d1", "a", "A"), edit("d2", "b", "B")]);
    await q.savePost(id, input("decide", "a b c d")); // human v3
    await r.startAgentReview(id, [edit("d3", "c", "C")]); // agent v4
    assert.deepEqual((await r.pendingEdits(id)).map((e) => e.id), ["d1", "d2", "d3"]);

    await r.decideEdits(id, [
      { id: "d1", status: "accepted" },
      { id: "d3", status: "rejected" },
    ]);
    await r.decideEdits(id, [{ id: "d1", status: "stale" }]); // already decided: unchanged
    const vs = await list(id);
    assert.deepEqual(vs[1].edits?.map((e) => [e.id, e.status]), [["d1", "accepted"], ["d2", "pending"]]);
    assert.deepEqual(vs[3].edits?.map((e) => [e.id, e.status]), [["d3", "rejected"]]);
    assert.deepEqual(await r.pendingEdits(id), [edit("d2", "b", "B")]);
  });

  test("an MCP edit keeps the owner's text and records an agent version", async () => {
    const { id, version } = await q.createAgentDraft({ title: `Mcp ${run}`, description: "", content: doc("first"), tags: [] });
    created.push(id);
    let vs = await list(id);
    assert.deepEqual(vs.map((v) => [v.author, v.reason]), [["agent", "mcp"]]);
    await q.savePost(id, input("mcp", "first typed")).catch(() => {}); // not on screen yet: refused, nothing recorded
    await q.markReviewed(id, version);
    await q.savePost(id, input("mcp", "typed by the owner"));
    vs = await list(id);
    assert.deepEqual(vs.map((v) => v.author), ["agent", "human"]);
    const [{ version: v }] = await getDb().select({ version: posts.version }).from(posts).where(eq(posts.id, id));
    await q.updateAgentDraft(id, v, { content: doc("by the agent") });
    vs = await list(id);
    assert.deepEqual(vs.map((x) => [x.number, x.author, x.reason]), [[1, "agent", "mcp"], [2, "human", "edit"], [3, "agent", "mcp"]]);
    assert.deepEqual((await r.getRevision(id, vs[1].id))?.content, doc("typed by the owner"));
    assert.deepEqual((await r.getRevision(id, vs[2].id))?.content, doc("by the agent"));
  });
  test("a snapshot from before versions is never rewritten: the next save starts a new version", async () => {
    const id = await newPost("legacy");
    const { postRevisions } = await import("@/db/schema");
    await getDb().insert(postRevisions).values({ postId: id, reason: "autosave", number: 1, title: "Title legacy", description: "", content: doc("start") });
    await q.savePost(id, input("legacy", "typed later"));
    const vs = await list(id);
    assert.deepEqual(vs.map((x) => [x.number, x.author, x.reason]), [[1, "human", "autosave"], [2, "human", "edit"]]);
    assert.deepEqual((await r.getRevision(id, vs[0].id))?.content, doc("start"));
  });
  test("opening the editor keeps the text as found when no version holds it, once", async () => {
    const id = await newPost("baseline");
    await r.recordBaseline(id);
    await r.recordBaseline(id);
    await q.savePost(id, input("baseline", "first edit"));
    await q.savePost(id, input("baseline", "second edit"));
    const vs = await list(id);
    assert.deepEqual(vs.map((x) => [x.number, x.author, x.reason]), [[1, "human", "baseline"], [2, "human", "edit"]]);
    assert.deepEqual((await r.getRevision(id, vs[0].id))?.content, doc("start"));
    await r.recordBaseline(id);
    assert.equal((await list(id)).length, 2, "an open version already holds the text");
  });
});

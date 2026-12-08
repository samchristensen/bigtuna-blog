/**
 * Integration test against the real database (skipped when DATABASE_URL is unset): the writing assistant's
 * MCP tools, which its Kerby agents call as the owner. get_outline says what a brainstorm is and reads its
 * outline (a draft's from the saved document), update_outline saves with section ids, name_idea names ideas
 * only, get_draft with `since` skips an unchanged body. Readers' tokens never see these tools.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { brainstorms, posts, writerConversations } from "@/db/schema";
import type { Viewer } from "./session";

const run = randomBytes(4).toString("hex");
const owner: Viewer = { id: `owner-${run}`, email: "owner@example.com", name: "Owner", isOwner: true };
const reader: Viewer = { id: `reader-${run}`, email: `reader-${run}@example.com`, name: "Reader", isOwner: false };
const createdPosts: string[] = [];
const createdBrainstorms: string[] = [];

const draftDoc = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Intro." }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "The start" }] },
    { type: "beat", attrs: { section: "s1" }, content: [{ type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "how it began" }] }] }] }] },
    { type: "paragraph", content: [{ type: "text", text: "My own words." }] },
  ],
};

describe("writing assistant tools", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, () => {
  let call: (name: string, args: object, as?: Viewer) => Promise<{ isError?: boolean; content: { text: string }[] }>;
  let listTools: (as: Viewer) => Promise<string[]>;
  const parsed = (r: { content: { text: string }[] }) => JSON.parse(r.content[0].text);
  let idea: string, draftStorm: string, liveStorm: string, draftId: string;

  before(async () => {
    // brainstorms.ts and posts.ts call next's connection(), which throws outside a request.
    mock.module("next/server", { namedExports: { connection: async () => {} } });
    await runMigrations();
    const { mcpServer } = await import("./mcp");
    const { createMcpHandler } = await import("@modelcontextprotocol/server");
    let id = 0;
    const rpc = async (as: Viewer, method: string, params: object) => {
      const handler = createMcpHandler(() => mcpServer({ viewer: as, canWrite: as.isOwner }));
      const res = await handler.fetch(
        new Request("http://localhost/mcp", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
          body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
        }),
      );
      const raw = await res.text();
      return JSON.parse(raw.startsWith("{") ? raw : raw.split("\n").find((l) => l.startsWith("data:"))!.slice(5)).result;
    };
    call = (name, args, as = owner) => rpc(as, "tools/call", { name, arguments: args });
    listTools = async (as) => ((await rpc(as, "tools/list", {})).tools as { name: string }[]).map((t) => t.name);

    const db = getDb();
    const [draft] = await db.insert(posts).values({ slug: `w-${run}-draft`, title: "A draft", content: draftDoc, status: "draft" }).returning({ id: posts.id, version: posts.version });
    const [live] = await db
      .insert(posts)
      .values({ slug: `w-${run}-live`, title: "Live one", content: draftDoc, status: "published", publishedAt: new Date("2026-01-01T00:00:00Z") })
      .returning({ id: posts.id });
    draftId = draft.id;
    createdPosts.push(draft.id, live.id);
    const rows = await db
      .insert(brainstorms)
      .values([{ title: "" }, { postId: draft.id }, { postId: live.id, outline: [{ id: "keep", heading: "Kept", points: [] }] }])
      .returning({ id: brainstorms.id });
    [idea, draftStorm, liveStorm] = rows.map((r) => r.id);
    createdBrainstorms.push(...rows.map((r) => r.id));
  });

  after(async () => {
    const db = getDb();
    await db.delete(brainstorms).where(inArray(brainstorms.id, createdBrainstorms));
    await db.delete(posts).where(inArray(posts.id, createdPosts));
    await closeDb();
  });

  test("only the owner's token gets the brainstorm tools", async () => {
    const mine = await listTools(owner);
    for (const name of ["get_outline", "update_outline", "name_idea", "get_draft"]) assert.ok(mine.includes(name), name);
    const theirs = await listTools(reader);
    assert.ok(!theirs.includes("get_outline") && !theirs.includes("update_outline"));
  });

  test("an idea: update_outline gives new sections ids, keeps given ones, and get_outline reads it back", async () => {
    assert.deepEqual(parsed(await call("get_outline", { brainstorm_id: idea })), { kind: "idea", title: "", outline: [] });
    const saved = parsed(await call("update_outline", { brainstorm_id: idea, sections: [{ id: "mine", heading: "First", points: ["a"] }, { heading: "Second", points: [] }] }));
    assert.equal(saved.saved, true);
    assert.equal(saved.outline[0].id, "mine");
    assert.match(saved.outline[1].id, /^[\w-]+$/);
    assert.deepEqual(parsed(await call("get_outline", { brainstorm_id: idea })).outline, saved.outline);
  });

  test("name_idea names an idea and refuses a post's brainstorm", async () => {
    assert.deepEqual(parsed(await call("name_idea", { brainstorm_id: idea, title: "Bees" })), { saved: true, title: "Bees" });
    assert.equal(parsed(await call("get_outline", { brainstorm_id: idea })).title, "Bees");
    const refused = await call("name_idea", { brainstorm_id: draftStorm, title: "Nope" });
    assert.equal(refused.isError, true);
    const [row] = await getDb().select({ title: brainstorms.title }).from(brainstorms).where(eq(brainstorms.id, draftStorm));
    assert.equal(row.title, "");
  });

  test("a draft's outline is read from the saved document, with section ids; a live post's from the brainstorm", async () => {
    assert.deepEqual(parsed(await call("get_outline", { brainstorm_id: draftStorm })), {
      kind: "draft",
      post_id: draftId,
      title: "A draft",
      outline: [{ id: "s1", heading: "The start", points: ["how it began"] }],
    });
    const live = parsed(await call("get_outline", { brainstorm_id: liveStorm }));
    assert.equal(live.kind, "post");
    assert.deepEqual(live.outline, [{ id: "keep", heading: "Kept", points: [] }]);
  });

  test("an agent's outline for a draft stays pending until an editor applies or dismisses it; an idea's never is", async () => {
    const { pendingDraftOutline, settleOutline } = await import("./brainstorms");
    const sections = [{ id: "s1", heading: "The start", points: ["how it began", "and then"] }];
    const saved = parsed(await call("update_outline", { brainstorm_id: draftStorm, sections }));
    assert.match(saved.note, /editor writes it into the draft/);
    assert.deepEqual(await pendingDraftOutline(draftId), { brainstormId: draftStorm, outline: saved.outline });
    await settleOutline(draftStorm);
    assert.equal(await pendingDraftOutline(draftId), null);

    const forIdea = parsed(await call("update_outline", { brainstorm_id: idea, sections: [{ heading: "Only", points: [] }] }));
    assert.equal(forIdea.note, undefined);
    const [row] = await getDb().select({ pending: brainstorms.outlinePending }).from(brainstorms).where(eq(brainstorms.id, idea));
    assert.equal(row.pending, false);
  });

  test("a brainstorm that does not exist is a tool error", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    for (const [name, args] of [
      ["get_outline", { brainstorm_id: missing }],
      ["update_outline", { brainstorm_id: missing, sections: [] }],
      ["name_idea", { brainstorm_id: missing, title: "x" }],
    ] as const) {
      const r = await call(name, args);
      assert.equal(r.isError, true, name);
      assert.match(r.content[0].text, /No brainstorm/);
    }
  });

  test("get_draft with since: unchanged skips the body; after a change the whole draft comes back", async () => {
    const first = parsed(await call("get_draft", { id: draftId }));
    assert.ok(first.body_markdown.includes("My own words."));
    assert.deepEqual(parsed(await call("get_draft", { id: draftId, since: first.version })), { unchanged: true, version: first.version });
    await getDb().update(posts).set({ title: "A draft, renamed" }).where(eq(posts.id, draftId));
    const changed = parsed(await call("get_draft", { id: draftId, since: first.version }));
    assert.equal(changed.title, "A draft, renamed");
    assert.ok(changed.version > first.version);
  });

  test("forgetting an agent's conversation starts it over; a deleted idea takes its conversations along", async () => {
    const { agentConversationId, forgetAgentConversation, keepAgentConversation } = await import("./brainstorms");
    const first = "11111111-1111-4111-8111-111111111111";
    assert.equal(await keepAgentConversation(idea, "skeptic", first), first);
    // A racing second start keeps the first.
    assert.equal(await keepAgentConversation(idea, "skeptic", "22222222-2222-4222-8222-222222222222"), first);
    await forgetAgentConversation(idea, "skeptic");
    assert.equal(await agentConversationId(idea, "skeptic"), null);
    await keepAgentConversation(idea, "outliner", first);
    await getDb().delete(brainstorms).where(eq(brainstorms.id, idea));
    assert.deepEqual(await getDb().select().from(writerConversations).where(eq(writerConversations.brainstormId, idea)), []);
  });
});

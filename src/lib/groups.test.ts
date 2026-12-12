/**
 * Integration test against the real database (skipped when DATABASE_URL is unset): a hidden comment
 * is seen only by the owner, its author and the members of the groups it was shared with.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { inArray, like } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { peopleGroups, posts, rateLimits, user } from "@/db/schema";
import type * as CommentsModule from "./comments";
import type * as ActionsModule from "@/app/admin/actions";
import type * as GroupsModule from "./groups";
import type { Viewer } from "./session";

const run = randomBytes(4).toString("hex");
const slug = `g-${run}-pub`;
const person = (n: string, isOwner = false): Viewer => ({ id: `t-${run}-${n}`, email: `${n}-${run}@example.com`, name: n, isOwner });
const dad = person("dad");
const mom = person("mom");
const friend = person("friend");
const stranger = person("stranger");
const owner = person("owner", true);

describe("hidden comments and groups", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, () => {
  let comments: typeof CommentsModule;
  let groups: typeof GroupsModule;
  let actions: typeof ActionsModule;
  /** Who the mocked session says is signed in. */
  let acting: Viewer | null = owner;
  const groupName = (n: string) => `${n} ${run}`;

  before(async () => {
    mock.module("next/server", { namedExports: { connection: async () => {} } });
    // The session is the only thing faked: assertOwner behaves like the real one (throws unless the owner).
    class Unauthorized extends Error {}
    const assertOwner = async () => {
      if (!acting?.isOwner) throw new Unauthorized();
      return acting;
    };
    mock.module("@/lib/session", { namedExports: { assertOwner, Unauthorized, getViewer: async () => acting, requireOwner: assertOwner } });
    mock.module("next/navigation", { namedExports: { redirect: () => { throw new Error("redirect"); } } });
    comments = await import("./comments");
    groups = await import("./groups");
    actions = await import("@/app/admin/actions");
    await runMigrations();
    process.env.OWNER_EMAIL = owner.email;
    const db = getDb();
    await db.insert(user).values([dad, mom, friend, stranger, owner].map((p) => ({ id: p.id, email: p.email, name: p.name })));
    await db.insert(posts).values({ slug, title: "T", status: "published", visibility: "public", publishedAt: new Date() });
  });

  after(async () => {
    const db = getDb();
    await db.delete(posts).where(inArray(posts.slug, [slug]));
    await db.delete(user).where(inArray(user.id, [dad, mom, friend, stranger, owner].map((p) => p.id)));
    await db.delete(peopleGroups).where(like(peopleGroups.name, `% ${run}`));
    await db.delete(rateLimits).where(like(rateLimits.key, `%${run}%`));
    await closeDb();
  });

  const bodies = async (v: Viewer | null) => (await comments.listComments(slug, v))?.map((c) => c.body);

  test("a hidden comment shows to the owner, its author and chosen groups only", async () => {
    await comments.addComment(slug, dad, { body: "dad says hi", name: "Dad" }, `ip-${run}`);
    await comments.addComment(slug, friend, { body: "friend says hi", name: "Friend" }, `ip-${run}`);
    const [dadComment] = (await comments.listComments(slug, owner))!.filter((c) => c.body === "dad says hi");

    await groups.createGroup(groupName("Family"));
    await groups.createGroup(groupName("Work"));
    const all = await groups.listGroups();
    const family = all.find((g) => g.name === groupName("Family"))!;
    const work = all.find((g) => g.name === groupName("Work"))!;
    await groups.addGroupMember(family.id, `  ${mom.email.toUpperCase()} `);
    await groups.addGroupMember(work.id, stranger.email);

    // Hidden from everyone (no groups): the public and others lose it, the author and owner keep it.
    assert.ok(await groups.setCommentVisibility(dadComment.id, { restricted: true, groupIds: [] }));
    assert.deepEqual(await bodies(null), ["friend says hi"]);
    assert.deepEqual(await bodies(mom), ["friend says hi"]);
    assert.deepEqual(await bodies(dad), ["dad says hi", "friend says hi"], "the author is never told");
    assert.deepEqual(await bodies(owner), ["dad says hi", "friend says hi"]);
    const asOwner = (await comments.listComments(slug, owner))!.find((c) => c.id === dadComment.id)!;
    assert.equal(asOwner.restricted, true);
    const asDad = (await comments.listComments(slug, dad))!.find((c) => c.id === dadComment.id)!;
    assert.equal(asDad.restricted, undefined, "only the owner learns it is hidden");

    // Shared with Family: mom (a member, matched case-insensitively) sees it; Work's stranger and the public do not.
    assert.ok(await groups.setCommentVisibility(dadComment.id, { restricted: true, groupIds: [family.id] }));
    assert.deepEqual(await bodies(mom), ["dad says hi", "friend says hi"]);
    assert.deepEqual(await bodies(stranger), ["friend says hi"]);
    assert.deepEqual(await bodies(null), ["friend says hi"]);
    assert.deepEqual((await comments.listRecentComments()).find((c) => c.id === dadComment.id)?.groupIds, [family.id]);

    // Deleting the group closes it again; showing it to everyone clears the groups.
    await groups.deleteGroup(family.id);
    assert.deepEqual(await bodies(mom), ["friend says hi"]);
    assert.ok(await groups.setCommentVisibility(dadComment.id, { restricted: false, groupIds: [work.id] }));
    assert.deepEqual(await bodies(null), ["dad says hi", "friend says hi"]);
    assert.deepEqual((await comments.listComments(slug, owner))!.find((c) => c.id === dadComment.id)?.groupIds, []);

    assert.equal(await groups.setCommentVisibility("00000000-0000-4000-8000-000000000000", { restricted: true, groupIds: [] }), false);
  });

  test("group names are unique and trimmed", async () => {
    await groups.createGroup(`  Solo   ${run} `);
    await assert.rejects(groups.createGroup(`Solo ${run}`), (e: Error) => e instanceof groups.GroupError);
    await assert.rejects(groups.createGroup("   "), (e: Error) => e instanceof groups.GroupError);
  });

  test("nobody but the owner can make groups, change members or hide comments, button or not", async () => {
    acting = owner;
    await comments.addComment(slug, friend, { body: "guarded", name: "Friend" }, `ip-${run}`);
    const target = (await comments.listComments(slug, owner))!.find((c) => c.body === "guarded")!;
    await groups.createGroup(groupName("Locked"));
    const locked = (await groups.listGroups()).find((g) => g.name === groupName("Locked"))!;

    for (const who of [null, friend, dad]) {
      acting = who;
      // The library refuses on its own...
      await assert.rejects(groups.listGroups());
      await assert.rejects(groups.createGroup(groupName("Sneaky")));
      await assert.rejects(groups.deleteGroup(locked.id));
      await assert.rejects(groups.addGroupMember(locked.id, dad.email));
      await assert.rejects(groups.removeGroupMember(locked.id, dad.email));
      await assert.rejects(groups.setCommentVisibility(target.id, { restricted: true, groupIds: [] }));
      // ...and so does every server action, which the browser can call whether or not a button shows.
      const calls = [
        actions.createGroupAction(groupName("Sneaky")),
        actions.deleteGroupAction(locked.id),
        actions.addGroupMemberAction(locked.id, dad.email),
        actions.removeGroupMemberAction(locked.id, dad.email),
        actions.setCommentVisibilityAction(target.id, { restricted: true, groupIds: [] }),
        actions.banCommentAuthorAction(target.id),
      ];
      for (const r of await Promise.all(calls)) assert.equal(r.ok, false);
    }

    // Nothing changed.
    acting = owner;
    const after = (await groups.listGroups()).filter((g) => g.name.endsWith(` ${run}`));
    assert.ok(!after.some((g) => g.name === groupName("Sneaky")));
    assert.deepEqual(after.find((g) => g.id === locked.id)?.members, []);
    assert.equal((await comments.listComments(slug, owner))!.find((c) => c.id === target.id)?.restricted, false);
    assert.equal((await comments.listComments(slug, null))!.some((c) => c.id === target.id), true);
    assert.equal((await actions.setCommentVisibilityAction(target.id, { restricted: true, groupIds: [] })).ok, true, "the owner still can");
  });
});

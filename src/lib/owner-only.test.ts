/**
 * Owner-only surfaces refuse everyone else: the library functions behind /admin (called with a signed-out
 * visitor and with a signed-in reader), and a scan that every server action in admin/actions.ts and every
 * owner-only route handler checks the owner, so a new one cannot be added without the check.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, mock, test } from "node:test";
import type * as AgentRequestsModule from "./agent-requests";
import type * as CommentsModule from "./comments";
import type * as PeopleModule from "./people";
import type { Viewer } from "./session";
import { mockSession, testSession, Unauthorized } from "./test-session";
import type * as ViewsModule from "./views";

const reader: Viewer = { id: "r1", email: "reader@example.com", name: "Reader", isOwner: false };

describe("owner-only code refuses everyone else", () => {
  let people: typeof PeopleModule;
  let comments: typeof CommentsModule;
  let views: typeof ViewsModule;
  let agents: typeof AgentRequestsModule;

  before(async () => {
    mock.module("next/server", { namedExports: { connection: async () => {}, after: () => {} } });
    mockSession();
    people = await import("./people");
    comments = await import("./comments");
    views = await import("./views");
    agents = await import("./agent-requests");
  });

  test("library functions behind /admin throw Unauthorized for signed-out visitors and readers", async () => {
    const range = views.statsRange(7);
    const calls: [string, () => Promise<unknown>][] = [
      ["listPeople", () => people.listPeople()],
      ["addPerson", () => people.addPerson("x@example.com", "X")],
      ["removePerson", () => people.removePerson("x@example.com")],
      ["listUnattachedUsers", () => people.listUnattachedUsers()],
      ["attachPersonToUser", () => people.attachPersonToUser("x@example.com", "u")],
      ["detachPersonFromUser", () => people.detachPersonFromUser("x@example.com")],
      ["banCommentAuthor", () => comments.banCommentAuthor("00000000-0000-4000-8000-000000000000")],
      ["unbanEmail", () => comments.unbanEmail("x@example.com")],
      ["listRecentComments", () => comments.listRecentComments()],
      ["listBannedEmails", () => comments.listBannedEmails()],
      ["viewTotals", () => views.viewTotals(range)],
      ["dailyViews", () => views.dailyViews(range)],
      ["postViewStats", () => views.postViewStats(range)],
      ["topReferrers", () => views.topReferrers(range, 5)],
      ["getStatsPost", () => views.getStatsPost("00000000-0000-4000-8000-000000000000")],
      ["postReaders", () => views.postReaders("00000000-0000-4000-8000-000000000000")],
      ["agentTotals", () => agents.agentTotals(range)],
      ["agentClientStats", () => agents.agentClientStats(range)],
      ["agentToolCounts", () => agents.agentToolCounts(range)],
    ];
    for (const who of [null, reader]) {
      testSession.viewer = who;
      for (const [name, call] of calls) {
        await assert.rejects(call(), (e: unknown) => e instanceof Unauthorized, `${name} must refuse ${who ? "a reader" : "a signed-out visitor"}`);
      }
    }
  });

  test("every server action in admin/actions.ts checks the owner", () => {
    const src = readFileSync("src/app/admin/actions.ts", "utf8");
    const parts = src.split(/^export async function /m).slice(1);
    assert.ok(parts.length > 20, "found the actions");
    for (const part of parts) {
      const name = part.slice(0, part.indexOf("("));
      assert.match(part, /guarded\(|assertOwner\(|requireOwner\(/, `${name} has no owner check`);
    }
  });

  test("owner-only route handlers check the owner", () => {
    for (const file of ["src/app/api/media/route.ts", "src/app/api/writer/chat/route.ts", "src/app/api/writer/speak/route.ts", "src/app/api/writer/transcribe/route.ts"]) {
      assert.match(readFileSync(file, "utf8"), /assertOwner\(|isOwner/, `${file} has no owner check`);
    }
  });

  test("every admin page checks the owner", () => {
    const pages = [
      "account", "comments", "ideas", "page", "people", "posts", "site", "stats/page", "stats/[id]/page",
    ].map((p) => (p.endsWith("page") ? `src/app/admin/(dash)/${p}.tsx` : `src/app/admin/(dash)/${p}/page.tsx`));
    for (const file of [...pages, "src/app/admin/(dash)/layout.tsx", "src/app/admin/ideas/[id]/page.tsx"]) {
      assert.match(readFileSync(file, "utf8"), /requireOwner|assertOwner/, `${file} has no owner check`);
    }
    assert.match(readFileSync("src/app/admin/posts/[id]/page.tsx", "utf8"), /isOwner/, "the editor page checks the owner");
  });
});

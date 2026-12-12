/**
 * Test helper: fakes only the session module (the real one needs request headers and Better Auth).
 * `assertOwner` and `requireOwner` behave like the real ones: they throw unless `testSession.viewer`
 * is the owner. Tests that call owner-only code set it to an owner viewer; the default is signed out.
 * Call `mockSession()` in `before()`, before the modules under test are imported.
 */
import { mock } from "node:test";
import type { Viewer } from "./session";

export const testSession: { viewer: Viewer | null } = { viewer: null };

export class Unauthorized extends Error {}

export function mockSession(): void {
  const assertOwner = async () => {
    if (!testSession.viewer?.isOwner) throw new Unauthorized();
    return testSession.viewer;
  };
  mock.module("@/lib/session", {
    namedExports: { assertOwner, requireOwner: assertOwner, Unauthorized, getViewer: async () => testSession.viewer, signedInAt: async () => null },
  });
}

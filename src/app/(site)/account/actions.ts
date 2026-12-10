"use server";

import { z } from "zod";
import { COMMENT_NAME_MAX_CHARS } from "@/content/site";
import type { ActionResult } from "@/lib/action-result";
import { getDb } from "@/db";
import { deleteAccount, isFreshSignIn, renameAccount } from "@/lib/account";
import { disconnect } from "@/lib/connections";
import { getViewer, signedInAt } from "@/lib/session";

const SIGNED_OUT = "You are signed out. Sign in again.";
const FAILED = "Something went wrong. Try again.";

/** Disconnects one of the signed-in person's assistants. Takes effect on its next call (see checkAgent). */
export async function disconnectAssistantAction(clientId: unknown): Promise<ActionResult> {
  const parsed = z.string().min(1).max(500).safeParse(clientId);
  if (!parsed.success) return { ok: false, error: "Invalid assistant." };
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: SIGNED_OUT };
  try {
    await disconnect(getDb(), viewer.id, parsed.data);
    return { ok: true };
  } catch (e) {
    console.error(e);
    return { ok: false, error: FAILED };
  }
}

/** Sets the name shown next to the signed-in person's comments. */
export async function renameAccountAction(name: unknown): Promise<ActionResult<{ name: string }>> {
  // Generous bound on the raw input; renameAccount collapses whitespace and caps the result.
  const parsed = z.string().max(COMMENT_NAME_MAX_CHARS * 4).safeParse(name);
  if (!parsed.success) return { ok: false, error: `Keep it under ${COMMENT_NAME_MAX_CHARS} characters.` };
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: SIGNED_OUT };
  try {
    return await renameAccount(viewer, parsed.data);
  } catch (e) {
    console.error(e);
    return { ok: false, error: FAILED };
  }
}

/**
 * Deletes the signed-in person's account. Needs the typed confirmation and a sign-in within the last
 * few minutes (FRESH_SIGN_IN_MS), so a borrowed laptop or a stolen cookie is not enough. Never the owner's.
 */
export async function deleteAccountAction(confirmation: unknown): Promise<ActionResult | { ok: false; error: string; signInAgain: true }> {
  if (confirmation !== "delete") return { ok: false, error: "Type delete to confirm." };
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: SIGNED_OUT };
  if (viewer.isOwner) return { ok: false, error: "The owner's account can't be deleted." };
  if (!isFreshSignIn(await signedInAt())) return { ok: false, error: "It's been a while since you signed in.", signInAgain: true };
  try {
    if (!(await deleteAccount(viewer))) return { ok: false, error: FAILED };
    return { ok: true };
  } catch (e) {
    console.error(e);
    return { ok: false, error: FAILED };
  }
}

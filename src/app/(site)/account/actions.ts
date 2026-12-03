"use server";

import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getDb } from "@/db";
import { disconnect } from "@/lib/connections";
import { getViewer } from "@/lib/session";

/** Disconnects one of the signed-in person's assistants. Takes effect on its next call (see checkAgent). */
export async function disconnectAssistantAction(clientId: unknown): Promise<ActionResult> {
  const parsed = z.string().min(1).max(500).safeParse(clientId);
  if (!parsed.success) return { ok: false, error: "Invalid assistant." };
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "You are signed out. Sign in again." };
  try {
    await disconnect(getDb(), viewer.id, parsed.data);
    return { ok: true };
  } catch (e) {
    console.error(e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

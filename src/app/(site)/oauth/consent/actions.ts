"use server";

import { headers } from "next/headers";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { auth } from "@/lib/auth";
import { listConnections } from "@/lib/connections";
import { assistantConnectedEmail, sendEmail } from "@/lib/email";
import { WRITE_SCOPE } from "@/lib/oauth-scopes";
import { isBanned } from "@/lib/people";
import { getViewer } from "@/lib/session";
import { siteOrigin } from "@/lib/site-url";

const answerSchema = z.object({ accept: z.boolean(), scope: z.string().max(500), oauthQuery: z.string().min(1).max(8000) });

/**
 * Allow or deny an assistant (see the consent page). The answer goes to the OAuth provider from here, not
 * from the browser, so the rules hold whatever the page sent: drafting only for the owner, nothing for a
 * banned account. When the owner allows one, they get an email, so a connection they didn't make shows up.
 * Returns where to send the browser next (back to the assistant).
 */
export async function answerConsentAction(input: unknown): Promise<ActionResult<{ url: string }>> {
  const parsed = answerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "You are signed out. Start connecting again from your assistant." };
  if (await isBanned(viewer.email)) return { ok: false, error: "This account can't connect assistants." };

  const { accept, oauthQuery } = parsed.data;
  const scope = parsed.data.scope
    .split(" ")
    .filter((s) => s && (s !== WRITE_SCOPE || viewer.isOwner))
    .join(" ");
  let url: string;
  try {
    ({ url } = await auth.api.oauth2Consent({ body: { accept, ...(accept ? { scope } : {}), oauth_query: oauthQuery }, headers: await headers() }));
  } catch (e) {
    console.error("consent:", e);
    return { ok: false, error: "That didn't go through. Start connecting again from your assistant." };
  }

  if (accept && viewer.isOwner) {
    const clientId = new URLSearchParams(oauthQuery).get("client_id");
    const app = (await listConnections(viewer.id)).find((c) => c.clientId === clientId);
    // The approval stands either way; a failed notice is logged, not shown.
    if (app) {
      await sendEmail(
        assistantConnectedEmail(viewer.email, { name: app.name, returnHost: app.returnHost, canDraft: app.scopes.includes(WRITE_SCOPE), manageUrl: `${siteOrigin()}/admin/account` }),
        { ownerInitiated: true },
      ).catch((e) => console.error("assistant connected email:", e));
    }
  }
  return { ok: true, url };
}

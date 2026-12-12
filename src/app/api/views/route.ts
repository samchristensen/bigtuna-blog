import { z } from "zod";
import { hasOwnerCookie, ownerCookie } from "@/lib/own-traffic";
import { clientIp } from "@/lib/rate-limit";
import { getViewer } from "@/lib/session";
import { recordEngagement, recordView } from "@/lib/views";

// Beacons from components/view-beacon.tsx, sent as text/plain JSON (sendBeacon's default).
const Beacon = z.discriminatedUnion("type", [
  z.object({ type: z.literal("view"), id: z.uuid(), slug: z.string().max(200), referrer: z.string().max(2000) }),
  z.object({ type: z.literal("engage"), id: z.uuid(), ms: z.number().int().nonnegative(), pct: z.number().int().min(0).max(100) }),
]);

export async function POST(request: Request) {
  const beacon = Beacon.safeParse(await request.json().catch(() => null));
  if (!beacon.success) return new Response(null, { status: 400 });
  if (beacon.data.type === "view") {
    const client = {
      ip: clientIp(request.headers),
      userAgent: request.headers.get("user-agent") ?? "",
      ownerCookie: hasOwnerCookie(request.headers.get("cookie")),
    };
    const viewer = await getViewer();
    await recordView(beacon.data, viewer, client);
    // Seen signed in: this browser is the owner's from now on, signed in or not.
    if (viewer?.isOwner) return new Response(null, { status: 204, headers: { "Set-Cookie": ownerCookie(process.env.NODE_ENV === "production") } });
  } else {
    await recordEngagement(beacon.data);
  }
  // The same answer whether or not anything was recorded, so this never confirms a private post exists.
  return new Response(null, { status: 204 });
}

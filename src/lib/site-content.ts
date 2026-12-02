import "server-only";
import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { siteContent } from "@/db/schema";
import { EMPTY_DOC, type JSONContent } from "@/lib/editor/schema";

/** The site's own copy (home intro, "More about me", "Right now", About), edited at /admin/site. Public. */
export type SiteContent = { homeIntro: JSONContent; homeMore: JSONContent; homeNow: string; about: JSONContent };

const fields = { homeIntro: siteContent.homeIntro, homeMore: siteContent.homeMore, homeNow: siteContent.homeNow, about: siteContent.about };

export async function getSiteContent(): Promise<SiteContent> {
  await connection();
  const [row] = await getDb().select(fields).from(siteContent).limit(1);
  return row ?? { homeIntro: EMPTY_DOC, homeMore: EMPTY_DOC, homeNow: "", about: EMPTY_DOC };
}

/** True when a document has nothing to show (only empty paragraphs). */
export function isEmptyDoc(doc: JSONContent): boolean {
  return !doc.content?.some((n) => n.type !== "paragraph" || (n.content?.length ?? 0) > 0);
}

/** True when the site copy shows this image. Such images are public (see mediaAccess). */
export async function siteContentHasImage(url: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: siteContent.id })
    .from(siteContent)
    .where(sql`(${siteContent.homeIntro}::text || ${siteContent.homeMore}::text || ${siteContent.about}::text) like ${"%" + url + "%"}`)
    .limit(1);
  return rows.length > 0;
}

/** Owner only: callers MUST have verified the owner (assertOwner) first. */
export async function saveSiteContent(input: SiteContent): Promise<void> {
  const values = { ...input, updatedAt: new Date() };
  await getDb()
    .insert(siteContent)
    .values({ id: true, ...values })
    .onConflictDoUpdate({ target: siteContent.id, set: values });
}

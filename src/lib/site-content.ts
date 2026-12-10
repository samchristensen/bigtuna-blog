import "server-only";
import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import { getDb, likeContains } from "@/db";
import { siteContent } from "@/db/schema";
import { SITE_LINES } from "@/content/site";
import { EMPTY_DOC, type JSONContent } from "@/lib/editor/schema";

/**
 * The site's own copy, edited at /admin/site. Public. Documents: the home intro, the About card's
 * teaser (`homeMore`) and the About page. Lines: the greeting, the About card's heading, the footer joke.
 */
export type SiteContent = {
  homeIntro: JSONContent;
  homeMore: JSONContent;
  about: JSONContent;
  greeting: string;
  aboutCardTitle: string;
  footerTagline: string;
};

const fields = {
  homeIntro: siteContent.homeIntro,
  homeMore: siteContent.homeMore,
  about: siteContent.about,
  greeting: siteContent.greeting,
  aboutCardTitle: siteContent.aboutCardTitle,
  footerTagline: siteContent.footerTagline,
};

/** Memoized per request: the home page reads it from two places. */
export const getSiteContent = cache(async (): Promise<SiteContent> => {
  await connection();
  const [row] = await getDb().select(fields).from(siteContent).limit(1);
  return row ?? { homeIntro: EMPTY_DOC, homeMore: EMPTY_DOC, about: EMPTY_DOC, ...SITE_LINES };
});

/** True when the site copy shows this image. Such images are public (see mediaAccess). */
export async function siteContentHasImage(url: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: siteContent.id })
    .from(siteContent)
    .where(sql`(${siteContent.homeIntro}::text || ${siteContent.homeMore}::text || ${siteContent.about}::text) like ${likeContains(url)}`)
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

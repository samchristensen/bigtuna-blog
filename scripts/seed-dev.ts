/** Inserts a few sample posts into the LOCAL database. Never run against production. */
import { eq } from "drizzle-orm";
import { getDb } from "../src/db";
import { runMigrations } from "../src/db/migrate";
import { postTags, posts, tags } from "../src/db/schema";
import { fixtureDoc } from "../src/components/post-content/fixture";
import { readingMinutes } from "../src/lib/editor/schema";

const samples = [
  { slug: "building-bigtuna-dev", title: "Building bigtuna.dev: a blog that feels like home", description: "Why I wrote my own blog engine instead of using Ghost.", published: "2026-11-24", tags: ["engineering", "nextjs"], visibility: "public" as const, content: fixtureDoc },
  { slug: "playoff-brackets", title: "Why every playoff bracket I fill out is wrong", description: "A statistically unserious defense of my worst predictions.", published: "2026-11-09", tags: ["sports"], visibility: "public" as const },
  { slug: "private-note", title: "A private note", description: "Only the owner should ever see this.", published: "2026-11-17", tags: ["life"], visibility: "private" as const },
];

async function main() {
  if ((process.env.DATABASE_URL ?? "").includes("railway")) throw new Error("Refusing to seed a Railway database");
  await runMigrations();
  const db = getDb();
  for (const s of samples) {
    const content = s.content ?? { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s.description }] }] };
    await db.delete(posts).where(eq(posts.slug, s.slug));
    const [p] = await db
      .insert(posts)
      .values({ slug: s.slug, title: s.title, description: s.description, content, status: "published", visibility: s.visibility, publishedAt: new Date(s.published), minutes: readingMinutes(content) })
      .returning({ id: posts.id });
    for (const name of s.tags) {
      await db.insert(tags).values({ name }).onConflictDoNothing();
      const [t] = await db.select().from(tags).where(eq(tags.name, name));
      await db.insert(postTags).values({ postId: p.id, tagId: t.id });
    }
  }
  console.log(`Seeded ${samples.length} posts`);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

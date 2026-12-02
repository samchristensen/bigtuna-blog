/** Inserts a few sample posts into the LOCAL database. Never run against production. */
import { eq } from "drizzle-orm";
import { getDb } from "../src/db";
import { runMigrations } from "../src/db/migrate";
import { postTags, posts, series, tags } from "../src/db/schema";
import { fixtureDoc } from "../src/components/post-content/fixture";
import { readingMinutes } from "../src/lib/editor/schema";

type Sample = {
  slug: string;
  title: string;
  description: string;
  published: string;
  tags: string[];
  visibility: "public" | "private";
  content?: typeof fixtureDoc;
  project?: { repo: string; live: string; stack: string[] };
  /** 1-based position in the "Building in public" series. */
  part?: number;
};

const samples: Sample[] = [
  { slug: "building-bigtuna-dev", title: "Building bigtuna.dev: a blog that feels like home", description: "Why I wrote my own blog engine instead of using Ghost.", published: "2026-11-24", tags: ["engineering", "nextjs"], visibility: "public", content: fixtureDoc, part: 1, project: { repo: "https://github.com/samchristensen/bigtuna", live: "https://bigtuna.dev", stack: ["Next.js", "Postgres", "Tiptap", "Railway"] } },
  { slug: "choosing-an-editor", title: "Choosing an editor: Tiptap vs BlockNote", description: "Why the block editor is Tiptap.", published: "2026-11-26", tags: ["engineering"], visibility: "public", part: 2 },
  { slug: "private-posts-without-leaks", title: "Private posts without leaking titles", description: "One read rule, everywhere.", published: "2026-11-28", tags: ["engineering"], visibility: "private", part: 3 },
  { slug: "playoff-brackets", title: "Why every playoff bracket I fill out is wrong", description: "A statistically unserious defense of my worst predictions.", published: "2026-11-09", tags: ["sports"], visibility: "public" },
  { slug: "private-note", title: "A private note", description: "Only the owner should ever see this.", published: "2026-11-17", tags: ["life"], visibility: "private" },
];

async function main() {
  // Allowlist, not a denylist: production is reachable through a localhost tunnel too (docs/operations.md),
  // so only the local and CI database, both named `bigtuna`, may be seeded.
  const target = new URL(process.env.DATABASE_URL ?? "postgres://unset");
  if (!["localhost", "127.0.0.1"].includes(target.hostname) || target.pathname !== "/bigtuna") {
    throw new Error("seed-dev only runs against the local or CI 'bigtuna' database");
  }
  await runMigrations();
  const db = getDb();
  await db.delete(series).where(eq(series.slug, "building-in-public"));
  const [sr] = await db.insert(series).values({ slug: "building-in-public", title: "Building in public" }).returning({ id: series.id });
  for (const s of samples) {
    const content = s.content ?? { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s.description }] }] };
    await db.delete(posts).where(eq(posts.slug, s.slug));
    const [p] = await db
      .insert(posts)
      .values({ slug: s.slug, title: s.title, description: s.description, content, status: "published", visibility: s.visibility, publishedAt: new Date(s.published), minutes: readingMinutes(content), isProject: !!s.project, repoUrl: s.project?.repo, liveUrl: s.project?.live, stack: s.project?.stack ?? [], seriesId: s.part ? sr.id : null, seriesPosition: s.part ?? null })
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

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { EMPTY_DOC, type JSONContent } from "@/lib/editor/schema";

/* ---------------------------------- auth ---------------------------------- */
// Shape required by Better Auth (core schema). Do not rename columns.

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/* --------------------------------- content -------------------------------- */

/** `scheduled` posts go live at `publish_at` (evaluated at read time, see isLive in lib/access.ts). */
export const postStatus = pgEnum("post_status", ["draft", "published", "scheduled"]);
export const postVisibility = pgEnum("post_visibility", ["public", "private"]);

const emptyDocDefault = sql.raw(`'${JSON.stringify(EMPTY_DOC)}'::jsonb`);

/**
 * The site's own copy, edited at /admin/site: the home intro, "More about me", the "Right now" line and
 * the About page. Exactly one row (`id` is always true). Images in it are public (see mediaAccess).
 */
export const siteContent = pgTable(
  "site_content",
  {
    id: boolean("id").primaryKey().default(true),
    /** Tiptap JSON, see lib/editor/schema.ts */
    homeIntro: jsonb("home_intro").$type<JSONContent>().notNull().default(emptyDocDefault),
    homeMore: jsonb("home_more").$type<JSONContent>().notNull().default(emptyDocDefault),
    /** Plain text after "Right now:" on the home page. Empty hides the line. */
    homeNow: text("home_now").notNull().default(""),
    about: jsonb("about").$type<JSONContent>().notNull().default(emptyDocDefault),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("site_content_one_row", sql`${t.id}`)],
);

/** An ordered grouping of posts. Which parts a reader sees is decided per viewer, never here. */
export const series = pgTable("series", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const posts = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull().default(""),
    description: text("description").notNull().default(""),
    /** Tiptap JSON, see lib/editor/schema.ts */
    content: jsonb("content").$type<JSONContent>().notNull().default(emptyDocDefault),
    status: postStatus("status").notNull().default("draft"),
    visibility: postVisibility("visibility").notNull().default("public"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** When a `scheduled` post goes live. Null for every other status. */
    publishAt: timestamp("publish_at", { withTimezone: true }),
    minutes: integer("minutes").notNull().default(1),
    isProject: boolean("is_project").notNull().default(false),
    repoUrl: text("repo_url"),
    liveUrl: text("live_url"),
    stack: text("stack").array().notNull().default(sql`'{}'::text[]`),
    /** A `/media/...` URL. Readable exactly when the post is (see mediaAccess). */
    coverImage: text("cover_image"),
    seriesId: uuid("series_id").references(() => series.id, { onDelete: "set null" }),
    seriesPosition: integer("series_position"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("posts_status_published_at_idx").on(t.status, t.publishedAt)],
);

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Lowercase, trimmed. Free-form, created as you type. */
  name: text("name").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const postTags = pgTable(
  "post_tags",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.postId, t.tagId] }), index("post_tags_tag_idx").on(t.tagId)],
);

/** Readers allowed to see a private post. Emails are stored lowercase. */
export const postInvites = pgTable(
  "post_invites",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.email] }), index("post_invites_email_idx").on(t.email)],
);

/** Reader comments. Flat, plain text. Soft-deleted by the author or the owner. */
export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("comments_post_created_idx").on(t.postId, t.createdAt), index("comments_user_idx").on(t.userId)],
);

/** Emails the owner banned: no sign-in links, no comments. Stored lowercase. */
export const bannedEmails = pgTable("banned_emails", {
  email: text("email").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** People the owner added in /admin/people: they may sign in and comment. Stored lowercase. */
export const people = pgTable("people", {
  email: text("email").primaryKey(),
  /** The owner's own label for them ("Mom"). Comments show the name the commenter chose. */
  name: text("name").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Snapshots of a post's text, newest kept (see lib/revisions.ts). */
export const postRevisions = pgTable(
  "post_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    content: jsonb("content").$type<JSONContent>().notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("post_revisions_post_created_idx").on(t.postId, t.createdAt)],
);

/** Fixed-window counters shared by every app instance (see lib/rate-limit.ts). */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull(),
});

/* -------------------------------- analytics ------------------------------- */

/** Signed-in readers are named in post_views; everyone else is anonymous. The owner is never counted. */
export const viewerKind = pgEnum("viewer_kind", ["anonymous", "reader"]);

/**
 * One row per post page load by anyone but the owner (see lib/views.ts). `visitor` hashes IP and user
 * agent with the day's salt (view_salts), which is deleted the next day: it counts unique visitors per
 * day and can never be reversed or linked across days.
 */
export const postViews = pgTable(
  "post_views",
  {
    /** Generated by the browser, so the engagement beacons that follow can name the view. */
    id: uuid("id").primaryKey(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    viewerKind: viewerKind("viewer_kind").notNull(),
    /** Set for readers. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    visitor: text("visitor").notNull(),
    /** Host of the page the reader came from (this site's own host for in-site navigation); null when direct. */
    referrer: text("referrer"),
    /** Time the page was visible and the reader active. */
    engagedMs: integer("engaged_ms").notNull().default(0),
    /** How far down the post text the reader got, 0-100. */
    readPct: smallint("read_pct").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("post_views_post_created_idx").on(t.postId, t.createdAt), index("post_views_created_idx").on(t.createdAt)],
);

/** The salt for post_views.visitor, one per UTC day. Earlier days are deleted, so old hashes cannot be recomputed. */
export const viewSalts = pgTable("view_salts", {
  day: date("day", { mode: "string" }).primaryKey(),
  salt: text("salt").notNull(),
});

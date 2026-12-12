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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { UIMessage } from "ai";
import type { EditRecord } from "@/lib/edits";
import { SITE_LINES } from "@/content/site";
import { EMPTY_DOC, type JSONContent } from "@/lib/editor/schema";
import type { Outline } from "@/lib/outline";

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

/* ------------------------- auth: OAuth provider (agents) ------------------------- */
// Shape required by Better Auth's jwt, mcp (OAuth provider) and cimd plugins (generated with `auth generate`). Do not rename columns.

export const jwks = pgTable("jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: timestamp("created_at").notNull(),
  expiresAt: timestamp("expires_at"),
  alg: text("alg"),
  crv: text("crv"),
});

export const oauthClient = pgTable(
  "oauth_client",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled").default(false),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: text("scopes").array(),
    clientCredentialsScopes: text("client_credentials_scopes")
      .array()
      .default([]),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts").array(),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris").array().notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean(
      "backchannel_logout_session_required",
    ),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types").array(),
    responseTypes: text("response_types").array(),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata"),
  },
  (table) => [index("oauthClient_userId_idx").on(table.userId)],
);

export const oauthResource = pgTable("oauth_resource", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes").array(),
  customClaims: jsonb("custom_claims"),
  dpopBoundAccessTokensRequired: boolean(
    "dpop_bound_access_tokens_required",
  ).default(false),
  disabled: boolean("disabled").default(false),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
  policyVersion: integer("policy_version").default(1),
  metadata: jsonb("metadata"),
});

export const oauthClientResource = pgTable(
  "oauth_client_resource",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at"),
  },
  (table) => [
    uniqueIndex("oauthClientResource_clientId_resourceId_uidx").on(
      table.clientId,
      table.resourceId,
    ),
    index("oauthClientResource_clientId_idx").on(table.clientId),
    index("oauthClientResource_resourceId_idx").on(table.resourceId),
  ],
);

export const oauthRefreshToken = pgTable(
  "oauth_refresh_token",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, {
      onDelete: "set null",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull(),
    revoked: timestamp("revoked"),
    rotatedAt: timestamp("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: timestamp("rotation_replay_expires_at"),
    authTime: timestamp("auth_time"),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    index("oauthRefreshToken_clientId_idx").on(table.clientId),
    index("oauthRefreshToken_sessionId_idx").on(table.sessionId),
    index("oauthRefreshToken_userId_idx").on(table.userId),
    index("oauthRefreshToken_authorizationCodeId_idx").on(
      table.authorizationCodeId,
    ),
  ],
);

export const oauthAccessToken = pgTable(
  "oauth_access_token",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    refreshId: text("refresh_id").references(() => oauthRefreshToken.id, {
      onDelete: "cascade",
    }),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull(),
    revoked: timestamp("revoked"),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    index("oauthAccessToken_clientId_idx").on(table.clientId),
    index("oauthAccessToken_sessionId_idx").on(table.sessionId),
    index("oauthAccessToken_userId_idx").on(table.userId),
    index("oauthAccessToken_authorizationCodeId_idx").on(
      table.authorizationCodeId,
    ),
    index("oauthAccessToken_refreshId_idx").on(table.refreshId),
  ],
);

export const oauthConsent = pgTable(
  "oauth_consent",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (table) => [
    index("oauthConsent_clientId_idx").on(table.clientId),
    index("oauthConsent_userId_idx").on(table.userId),
  ],
);

export const oauthClientAssertion = pgTable("oauth_client_assertion", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
});

/* --------------------------------- content -------------------------------- */

/** `scheduled` posts go live at `publish_at` (evaluated at read time, see isLive in lib/access.ts). */
export const postStatus = pgEnum("post_status", ["draft", "published", "scheduled"]);
export const postVisibility = pgEnum("post_visibility", ["public", "private"]);

const emptyDocDefault = sql.raw(`'${JSON.stringify(EMPTY_DOC)}'::jsonb`);

/**
 * The site's own copy, edited at /admin/site: the greeting, the home intro, the About card (`about_card_title`, teaser in `home_more`), the footer line and the About page. Exactly one row (`id` is always true). Images in it are public (see mediaAccess).
 */
export const siteContent = pgTable(
  "site_content",
  {
    id: boolean("id").primaryKey().default(true),
    /** Tiptap JSON, see lib/editor/schema.ts */
    homeIntro: jsonb("home_intro").$type<JSONContent>().notNull().default(emptyDocDefault),
    homeMore: jsonb("home_more").$type<JSONContent>().notNull().default(emptyDocDefault),
    /** Unused: the home page no longer shows a "Right now" line. Kept so the previous container keeps working while a deploy overlaps; drop it in a later migration. */
    homeNow: text("home_now").notNull().default(""),
    about: jsonb("about").$type<JSONContent>().notNull().default(emptyDocDefault),
    /** The home page's big hello; its last word gets the hand-drawn underline. */
    greeting: text("greeting").notNull().default(SITE_LINES.greeting),
    /** The heading of the card that links to About. */
    aboutCardTitle: text("about_card_title").notNull().default(SITE_LINES.aboutCardTitle),
    /** The joke in the footer, after the copyright. */
    footerTagline: text("footer_tagline").notNull().default(SITE_LINES.footerTagline),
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
    /**
     * The last change readers can see (text, slug, status, visibility, project and series fields), set by
     * the `posts_changed_at` trigger, never by app code. Invites, tags and plain saves do not move it, so
     * "changed since" never reveals who was invited. Feeds report max(published_at, changed_at).
     *
     * Also on this table, outside Drizzle (drizzle/0008_*.sql): `search`, a generated tsvector over the
     * title, description and `post_search_text(content)`, with a GIN index. Query it with raw SQL.
     */
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
    /** Counts those same changes (the trigger adds 1 with every changed_at). Identifies the version on screen. */
    version: integer("version").notNull().default(0),
    /**
     * The `version` the owner last had open in the admin editor (or saved there). An agent may publish a
     * draft only while `reviewed_version = version`: any change after the owner's look closes the gate.
     */
    reviewedVersion: integer("reviewed_version"),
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
    /**
     * Hidden by the owner. A restricted comment is seen by the owner, by its author (who is never told),
     * and by the members of the groups in `comment_groups`; with no groups, by nobody else.
     */
    restricted: boolean("restricted").notNull().default(false),
  },
  (t) => [index("comments_post_created_idx").on(t.postId, t.createdAt), index("comments_user_idx").on(t.userId)],
);

/** Named sets of people (by email) the owner makes in /admin/people, for showing a hidden comment to some. */
export const peopleGroups = pgTable("people_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A group's members. Keyed by email like people and invites, so they need no account yet. Lowercase. */
export const peopleGroupMembers = pgTable(
  "people_group_members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => peopleGroups.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.email] }), index("people_group_members_email_idx").on(t.email)],
);

/** The groups that may see a restricted comment. Deleting either side removes the link. */
export const commentGroups = pgTable(
  "comment_groups",
  {
    commentId: uuid("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => peopleGroups.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.commentId, t.groupId] }), index("comment_groups_group_idx").on(t.groupId)],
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
  /**
   * The account the owner attached to this person by hand, for someone who signed up under another
   * address. Without it a person matches the account with the same email. Null again if the account goes.
   */
  userId: text("user_id")
    .unique()
    .references(() => user.id, { onDelete: "set null" }),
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
    /** "human" (the owner typing) or "agent" (the assistant's edits). Legacy rows are human. */
    author: text("author").$type<"human" | "agent">().notNull().default("human"),
    /** 1, 2, 3… per post. Null only for rows an older container writes during a deploy. */
    number: integer("number"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Agent versions: the edits proposed in it and what became of them. */
    edits: jsonb("edits").$type<EditRecord[]>(),
    /** Set when the post was published or scheduled with this version open; it is then frozen. */
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [index("post_revisions_post_created_idx").on(t.postId, t.createdAt), index("post_revisions_post_number_idx").on(t.postId, t.number)],
);

/**
 * A conversation with the writing assistant and the outline it keeps (see lib/brainstorms.ts). Either
 * about a post (`post_id`, at most one per post, shown in the editor's panel) or a free-standing idea
 * (`post_id` null, /admin/ideas) until the owner starts a draft from it. Owner-only, never published.
 */
export const brainstorms = pgTable("brainstorms", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id")
    .unique()
    .references(() => posts.id, { onDelete: "cascade" }),
  /** The idea's name in /admin/ideas. Posts show their own title instead. */
  title: text("title").notNull().default(""),
  /** AI SDK UI messages (`ai` UIMessage), oldest first. */
  messages: jsonb("messages").$type<UIMessage[]>().notNull().default(sql`'[]'::jsonb`),
  outline: jsonb("outline").$type<Outline>().notNull().default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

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
    /** The owner's own visit (signed in, their cookie, or an IP they were recently seen on): kept, but left out of stats unless asked for. */
    own: boolean("own").notNull().default(false),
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

/** Which MCP endpoint a request came to: /mcp/public (no sign-in) or /mcp/private (OAuth). */
export const mcpEndpoint = pgEnum("mcp_endpoint", ["public", "private"]);

/**
 * One row per MCP request (JSON-RPC request, not notification) by anyone but the owner (see
 * lib/agent-requests.ts). `client` is the assistant as a known label (lib/agent-clients.ts) or "Other";
 * `client_name`/`client_version` are what it called itself. `visitor` is the same daily-salted hash as
 * post_views.visitor, so it counts distinct agents per day and cannot be linked across days.
 */
export const agentRequests = pgTable(
  "agent_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    endpoint: mcpEndpoint("endpoint").notNull(),
    client: text("client").notNull(),
    clientName: text("client_name"),
    clientVersion: text("client_version"),
    /** JSON-RPC method, e.g. initialize, tools/list, tools/call. */
    method: text("method").notNull(),
    /** For tools/call: which tool. */
    tool: text("tool"),
    /** /mcp/private only: whose token it was. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    visitor: text("visitor").notNull(),
    /** The owner's own assistant (their token, or an IP they were recently seen on); see post_views.own. */
    own: boolean("own").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("agent_requests_created_idx").on(t.createdAt), index("agent_requests_visitor_idx").on(t.visitor, t.createdAt)],
);

/**
 * Networks the owner was recently seen on while signed in (lib/own-traffic.ts): a keyed hash of the IP,
 * never the IP, forgotten after 30 days. A visit from one counts as the owner's even when signed out.
 */
export const ownerNetworks = pgTable("owner_networks", {
  hash: text("hash").primaryKey(),
  lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
});

/** The salt for post_views.visitor, one per UTC day. Earlier days are deleted, so old hashes cannot be recomputed. */
export const viewSalts = pgTable("view_salts", {
  day: date("day", { mode: "string" }).primaryKey(),
  salt: text("salt").notNull(),
});

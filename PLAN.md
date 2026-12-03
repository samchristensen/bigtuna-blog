# bigtuna.dev: plan and agent handbook

A personal site that feels like walking into my home, not a resume. Writing and projects share one feed. Some posts are public, some are invite-only. Posts are authored in a Notion/Confluence-style block editor. Live at https://bigtuna.dev.

**Handing a phase to an agent.** Give it this prompt:

> Read `PLAN.md` fully, then `AGENTS.md`. Implement **Phase N** exactly as specified there, following "How to work here" and "Conventions and gotchas". Do not start any other phase. Verify with the commands and acceptance checks listed for that phase. Commit when done and report what you verified and what you could not.

Static design mocks live in `mocks/` (open `mocks/index.html`). They are the visual source of truth for look and feel.

## Status

| Phase | Scope | State |
|---|---|---|
| 1 Foundation | Next.js app, design tokens, light/dark, home dashboard, writing list, About, 404, command menu, Railway deploy | done |
| 2 Authoring | Postgres + Drizzle, owner auth, `/admin`, Tiptap editor, autosave, publish, tags, image uploads, server-side renderer | done |
| 3 Private access | Magic-link sign-in, per-post invite lists, gated pages and images, invite emails | done |
| 4 Projects, series, feeds | Project fields on posts, series navigation, RSS, sitemap, Open Graph | done |
| 5 Comments, history, scheduling | Comments, revision history, scheduled publishing | done |
| 6 Polish | Accessibility, performance, security headers, backups, copy | done (owner items in Backlog) |
| 7 Analytics + admin dashboard | First-party post views (beacon, `/api/views`, `post_views`); admin rebuilt as a sidebar dashboard with Overview and Stats | done |
| 8 Agent access | Posts as Markdown (`/writing/<slug>.md`), `llms.txt`, JSON Feed with `since`/search, Postgres full-text search, OAuth-protected MCP server with owner drafting tools | done |

## Product decisions (settled)

| Area | Decision |
|---|---|
| Build vs. adopt | Custom Next.js app |
| Content model | One `posts` table. A post may carry project fields (repo, live URL, stack, cover); writing up a project is just a post with those fields. |
| Private posts | Per-post email allowlist, magic-link sign-in. Private posts are invisible to everyone not on the list: not in the feed, RSS, sitemap, search, or Open Graph. The invite-only screen is identical for a private post and a missing one so titles never leak. |
| Tags | Free-form, created as you type (`tags` + `post_tags`). Curate later. |
| Comments | Own table. Anyone signed in may comment unless banned (back to Phase 5.0 option (a)). Readers sign in with Google or GitHub; emailed sign-in links only go to addresses on the People list (`/admin/people`) or invited to a private post. Rate limits, a honeypot, owner delete and ban (`/admin/comments`). |
| Analytics | First party, in Postgres, no third-party scripts (they would see private post URLs). No cookies: unique visitors are a daily-salted hash of IP + user agent, the salt deleted the next day. The owner and bots are never counted. Signed-in readers are recorded by name, everyone else as anonymous. |
| Series | Ordered grouping of posts |
| Drafts | `draft` / `published` / `scheduled` (goes live at `publish_at`, evaluated at read time). Autosave. Revision history (latest 50 per post). |
| Look | Minimal, techy, leerob.com layout. Geist. Warm off-white / warm charcoal, one orange accent. Light and dark, default system. |
| Navigation | Home is a dashboard that must not scroll on a laptop window (phones may): intro (expandable), one `Writing` tile (projects are posts, no separate Projects section), "Fresh off the press". A command menu (`/` or ⌘K / Ctrl K, `components/command-palette.tsx`) does navigation and actions; there are no global single-key shortcuts. Only the writing list has its own `J K 1-9`. |
| Mascot | None. A cartoon character was tried and rejected. Do not add one. |
| Email | Sent through Resend from `Sam <sam@bigtuna.dev>`. `hi@bigtuna.dev` is the public contact address. Both forward to the owner's personal inbox (Railway email forwarding). |

## Architecture map

```
src/app/
  layout.tsx                 root: <html>, fonts, ThemeProvider only
  globals.css                design tokens (CSS variables with light-dark()) + Tailwind v4 theme
  (site)/                    PUBLIC pages, wrapped in SiteChrome (header with account menu, footer, command menu)
    page.tsx                 home dashboard
    writing/page.tsx         list (client WritingList: search, tag chips, J/K, 1-9)
    writing/[slug]/page.tsx  post page (project card, cover, series box); InviteGate when the viewer cannot read it
    writing/[slug]/opengraph-image.tsx  link card; title only for public posts
    writing/[slug]/actions.ts  reader server actions: add/delete comment
    about/ login/
  admin/                     OWNER only. Own layout (no site chrome). Same tokens as the site, denser "backend" styling
    (dash)/                  route group: everything in the sidebar shell (layout.tsx, admin-nav.tsx, ui.tsx building blocks: PageHeader, Panel, StatStrip, ViewsChart, ReferrerList, NewPostButton, table classes; action-button.tsx, local-day.tsx)
      page.tsx               /admin Overview: 30-day stats, chart, top posts, referrers, recent comments, content counts
      posts/                 /admin/posts: post table with status filters and 30-day views
      stats/                 /admin/stats?days=7|30|90 (site) and stats/[id] (one post: chart, referrers, signed-in and invited readers)
      site/                  site copy: home intro, "More about me", About page (block editor, saved on Save, live at once)
      people/                People list: add/rename/remove who may sign in and comment
      comments/              moderation: recent comments, delete, ban/unban
      account/               owner change-password, sign out
    classes.ts               the admin's button and input class strings (client and server components)
    posts/[id]/              editor page (outside the shell, full width): editor-shell.tsx (layout, publish/schedule) on use-autosave.ts (save chain, unload guard), sections.tsx (publishing, invites, project, series), fields.tsx, history-drawer.tsx
    actions.ts               server actions (zod-validated, assertOwner-guarded)
  api/auth/[...all]          Better Auth handler
  healthz/route.ts           GET /healthz: 200 when `select 1` works, else 503 (Railway health check)
  (site)/error.tsx, admin/error.tsx, global-error.tsx   error boundaries
  apple-icon.tsx, favicon.ico, icon.svg                  icons
  feed.xml/route.ts          RSS 2.0, public published posts only (title + description + link)
  feed.json/route.ts         JSON Feed 1.1, public only; ?since= (published or changed after), ?q= (full-text search), ?tag=, ?limit=
  llms.txt, llms-full.txt    llmstxt.org index of public posts (links to .md) and every public post in one file
  md/[slug]/route.ts         a post as Markdown (lib/agents.ts postMarkdown), viewer's read rule; reached via rewrites in next.config.ts
                             from /writing/<slug>.md and from /writing/<slug> with `Accept: text/markdown`
  mcp/route.ts               MCP (Streamable HTTP, stateless) behind OAuth: requireMcpAuth verifies the JWT, lib/mcp.ts serves the tools
  .well-known/[...path]      OAuth discovery (protected resource + authorization server metadata), answered by Better Auth
  (site)/oauth/consent/      consent screen for an assistant's OAuth sign-in; actions.ts answers it server-side (posts:write only for the owner, none for banned) and emails the owner when they connect one
  (site)/account/            anyone signed in: their connected assistants, with Disconnect (the owner's list is also in /admin/account)
  sitemap.ts robots.ts       public posts + static pages; robots disallows /admin, /api, /md/, /mcp, /oauth
  api/media                  POST image upload (owner only)
  api/views                  POST view/engagement beacons from components/view-beacon.tsx (lib/views.ts); always 204
  media/[...key]             GET image, gated by mediaAccess()
  not-found.tsx              404
src/proxy.ts                 optimistic /admin cookie check (real checks are in pages/actions)
next.config.ts               security headers incl. a static CSP (why not a nonce: see the comment there and docs/operations.md)
docs/operations.md           runbook: health check, headers, cookie flags, nightly backup and restore
src/instrumentation.ts       on server boot: run migrations, bootstrap owner
src/db/                      schema.ts, index.ts (lazy pool), migrate.ts, ensure-owner.ts
drizzle/                     generated SQL migrations (committed; applied on boot)
src/lib/
  access.ts                  canReadPost() + isLive(): THE read rule (scheduled posts included, injectable clock). Tested in access.test.ts
  posts.ts                   all post queries/mutations (public + admin); `readable()` is the SQL form of the read rule
  comments.ts                list/add/delete comments (read rule via readablePost), bans, moderation queries
  site-content.ts            the one-row `site_content` table: site copy for home/About; images in it are public (mediaAccess)
  people.ts                  People list: isPerson, maySignIn (who may get an emailed sign-in link), isBanned, owner CRUD
  sign-in-links.ts           mayRequestSignInLink: maySignIn plus the caps that bound how many sign-in emails we pay for
  revisions.ts               snapshots (publish/unpublish/schedule, autosave at most every 5 min), restore, prune to 50
  rate-limit.ts              Postgres fixed-window counters shared by all instances (sign-in links, comments)
  comments-revisions.test.ts DB integration test: comment visibility/posting/moderation, revision round trip
  seo.ts, site-url.ts        pure feed/sitemap builders; canonical origin from BETTER_AUTH_URL
  public-surfaces.test.ts    DB integration test: feed/sitemap/OG/series/covers vs the read rule (skips without DATABASE_URL; CI runs it against a Postgres service)
  session.ts                 getViewer() (memoized per request), requireOwner(), assertOwner()
  owner.ts                   isOwnerEmail(): the one owner check (OWNER_EMAIL equality)
  action-result.ts           ActionResult type every server action returns; callAction() for client calls (a rejected call becomes an error result)
  auth.ts, auth-client.ts    Better Auth (owner password, Google + GitHub sign-in, magic link plugin) and the OAuth 2.1 provider for MCP clients (jwt + mcp + cimd plugins)
  oauth-scopes.ts            the scopes assistants can ask for (posts:write = owner drafting) and their consent-screen labels
  connections.ts             connected assistants = OAuth consents: list, disconnect (consent + tokens), isConnected (checked on every MCP call)
  mcp.ts                     MCP server: search_posts / list_posts / get_post for every token (read rule of the token's user);
                             list_drafts / get_draft / create_draft / update_draft / set_draft_visibility / publish_draft and
                             list_tags / add_tags / remove_tags / rename_tag for the owner's token with posts:write
  agents.ts                  pure builders: post Markdown, llms.txt, llms-full.txt, JSON Feed, MCP summaries, shared query params
  agents.test.ts             DB integration test: search/since/tag vs the read rule, changed_at, the review gate, reader tokens
  email.ts                   Resend sender + email templates
  storage.ts                 S3-compatible bucket (Railway bucket)
  image-size.ts              pure width/height reader for uploaded images (PNG, JPEG, GIF, WebP, AVIF), tested
  slug.ts                    pure slug/tag helpers (server and client)
  views.ts                   post analytics: recordView (read rule, owner/bot filter, daily-salted visitor hash), recordEngagement. Tested in views.test.ts
  editor/schema.ts           THE content contract: Tiptap JSON node/mark list + shared helpers (safeHref)
  editor/markdown.ts         Tiptap JSON -> GitHub-flavoured Markdown (agents read posts this way); same safety policy as the renderer
  editor/from-markdown.ts    Markdown -> Tiptap JSON limited to the contract (agents write drafts this way). Both tested in markdown.test.ts
src/components/
  editor/                    Tiptap editor (client). Imports post-content/prose.css
  post-content/              PostContent: server-side JSON -> React renderer, prose.css, fixture.ts, youtube-embed.tsx (click-to-play)
  ui-classes.ts              shared site input/button class strings (the admin's denser ones are in app/admin/classes.ts)
  ...                        header, footer, tile, kbd, post-row, writing-list, command-palette, gate, forms
e2e/, playwright.config.ts   browser smoke tests (home, writing filter, login redirect, private gate), desktop + mobile Chromium
scripts/                     seed-owner.ts, seed-dev.ts, deploy-railway.sh, backup.sh (nightly job) + setup-backup.sh (installs it)
mocks/                       static HTML design mocks (reference only, excluded from lint)
```

## How to work here

**Local setup**
```bash
pnpm install
pnpm services:up          # Postgres in Docker on :5433 (docker-compose.yml)
pnpm db:migrate           # apply migrations to the local DB
pnpm db:seed:owner        # local owner: owner@example.com / (your OWNER_PASSWORD) (see .env.local)
pnpm db:seed:dev          # a few sample posts; refuses any database but the local/CI `bigtuna` on localhost
pnpm exec next dev -p 3100   # port 3000 is taken by another local service
```
`.env.local` (gitignored) holds local secrets. Uploads in dev go to the Railway bucket under the `dev/` key prefix. Without `RESEND_API_KEY` emails are logged to the server console instead of sent.

**Verify before saying "done"** (all must pass):
```bash
pnpm exec next typegen && pnpm exec tsc --noEmit
pnpm lint
pnpm test
pnpm test:e2e                      # Playwright smoke tests on a production build; needs `pnpm db:seed:dev` data (stop `next dev` first: both use .next)
docker build -t bigtuna:test .     # catches build-time problems (the build has no database)
```
For UI work, drive it in a browser (dark and light, 390px wide, no horizontal overflow). For data/auth work, test with `curl` against the dev server. Do not claim behavior you did not run.

**Schema changes**: edit `src/db/schema.ts`, run `pnpm db:generate`, commit the new `drizzle/*.sql` and `drizzle/meta/*`, run `pnpm db:migrate` locally. Migrations run automatically on server boot in production. Make migrations backward compatible (add columns nullable or with defaults) because the old container briefly overlaps the new one.

**Deploy**: pushing to `main` runs `.github/workflows/ci.yml`: check (typecheck, lint, test), e2e (Playwright against a seeded Postgres) and image (build and push `ghcr.io/samchristensen/bigtuna:<sha>`) run in parallel -> once all three pass, `scripts/deploy-railway.sh` points the Railway service at that image and waits for SUCCESS. Railway never builds. Watch with `gh run watch`, logs with `railway logs --service web`. Pushing: `git -c credential.helper= -c credential.helper='!gh auth git-credential' push` (the global macOS credential is stale and lacks the `workflow` scope). The repo is SHA-1 (a SHA-256 repo broke `actions/checkout`; do not recreate it that way).

**Deploy token**: the deploy job runs in the GitHub environment `production`, which only `main` may deploy to. `RAILWAY_TOKEN` (a Railway project token for the production environment) is a secret of that environment, not of the repository, so no other branch or workflow can read it. Rotate it by creating a project token in Railway (project settings → Tokens), then `gh secret set RAILWAY_TOKEN --env production` (paste at the prompt; never on the command line), then delete the old token in Railway.

**Railway**: project `bigtuna` (id `b6e8c70b-4f54-46d3-8874-e5be20031f08`), service `web` (health check `/healthz`), plus `Postgres`, bucket `bigtuna-media`, cron service `backup` (nightly, writes to bucket `bigtuna-backups`; see `docs/operations.md`). The CLI's `railway environment edit ... source.image` silently does nothing; use the GraphQL calls in `scripts/deploy-railway.sh`. Set variables with `railway variable set --service web --skip-deploys KEY=value`.

**Environment variables** (production on Railway; same names locally)

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Postgres (Railway reference `${{Postgres.DATABASE_URL}}`) |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | auth signing secret; canonical origin (`https://bigtuna.dev`) |
| `OWNER_EMAIL` | the one owner; `isOwner` is email equality |
| `OWNER_PASSWORD_HASH` | first-boot bootstrap only (creates the owner if missing). Never the plain password |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_KEY_PREFIX` | image storage (`S3_KEY_PREFIX=dev/` locally) |
| `RESEND_API_KEY`, `EMAIL_FROM` | outbound email |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in (Google Cloud OAuth client; redirect URIs `https://bigtuna.dev/api/auth/callback/google` and, for dev, `http://localhost:3100/api/auth/callback/google`) |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub sign-in (GitHub OAuth app, callback URL `https://bigtuna.dev/api/auth/callback/github`; GitHub allows one callback per app, so dev needs its own app) |

Never print, log, commit, or paste secret values. Check that a variable exists by name only.

## Conventions and gotchas

- **Next.js 16 with `cacheComponents`.** This is not the Next.js you know; read `node_modules/next/dist/docs/01-app/` before touching routing, caching, or metadata. Anything that reads request data (cookies, headers, `params`, `searchParams`, `usePathname` on dynamic routes) or the database must sit under a `<Suspense>` boundary; DB reads call `await connection()` first. We do not use `use cache`. `LayoutProps<"/x">`, `PageProps<"/x">`, `RouteContext<"/x">` types exist only after `pnpm exec next typegen`.
- **One read rule.** Every code path that returns post content or media must go through `canReadPost` / `listVisiblePosts` / `getPostBySlug` / `mediaAccess`. New surfaces (RSS, sitemap, search, Open Graph, comments) must be written against these, never raw `select * from posts`. Public surfaces use `viewer = null`.
- **Media access scans post content.** `mediaAccess` finds the posts that contain an image URL by searching `posts.content` (and the site copy in `site_content`, whose images are public). Any new column that stores an image URL (for example a project cover) MUST be added to that check or the image will 404 or leak.
- **Content contract.** Posts are Tiptap JSON. `src/lib/editor/schema.ts` lists every allowed node/attr/mark. The editor, the renderer, and tests must agree with it. Adding a node type means: editor extension, renderer case, prose.css, `fixture.ts`, a case in `editor/markdown.ts` and `editor/from-markdown.ts`, and a doc update in `schema.ts`.
- **What readers saw change.** `posts.changed_at` and `posts.version` are set by a database trigger (drizzle/0008) whenever a reader-visible column changes; app code never writes them. A new reader-visible column on `posts` must be added to that trigger's column list (a new migration replacing the trigger). Invites and tags are other tables and deliberately do not count. `posts.search` (generated tsvector) also lives only in that migration.
- **Admin edits apply to the version on screen.** The editor reports the version it opened (`markReviewed`); `savePost`, `publishPost`, `schedulePost` and `unpublishPost` refuse when `reviewed_version <> version` (an agent changed the post since) and move `reviewed_version` along after their change. An agent publishes only a draft whose `reviewed_version = version`. A new admin mutation of a post must follow the same pattern (`onScreen` / `keepOnScreen` in posts.ts).
- **Agents.** `/mcp` needs an OAuth token; its user is the viewer, so the one read rule applies unchanged. Drafting tools exist only for the owner with `posts:write`, and change drafts only (`status = 'draft'`: text, visibility), never live text. The one exception is tagging (`add_tags`, `remove_tags`, `rename_tag`), allowed on live posts too; it clears `reviewed_version` because tags do not move `version`, and deletes tags no post uses any more.
- **Server actions** follow `src/app/admin/actions.ts`: zod-validate input, `assertOwner()`, return `ActionResult` (`{ ok: true, ... } | { ok: false, error }`, `src/lib/action-result.ts`), never throw user-facing errors. Client components wrap every call in `callAction(...)` so a network failure or a stale action after a deploy shows an error instead of leaving a spinner stuck. Owner checks go through `isOwnerEmail` (`src/lib/owner.ts`) or `viewer.isOwner`.
- **Style rules in this repo**: no `ReturnType<typeof fn>` in exported types (name the type where it is owned); no one-line wrapper functions with a single call site; static imports unless the module truly is runtime-selected (document why in a comment).
- **No fake content in production.** Sample posts exist only via `db:seed:dev`.
- **CSP.** `next.config.ts` sends a static Content-Security-Policy. Anything that loads from a new origin (scripts, frames, fetches) must be added there or it is blocked in production; `next dev` is looser, so check a production build.
- **CDN.** Railway's CDN sits in front of `web` and keys on URL only (cookies ignored). A response that differs per viewer MUST send `Cache-Control: private` or `no-store`; images, fonts, CSS/JS and XML without a header are cached anyway. HTML is never cached. See `docs/operations.md` ("CDN").
- **Design**: use tokens from `globals.css` (`bg-bg text-fg text-muted border-border bg-surface text-accent bg-accent-soft`). Everything must work in light and dark. Hide keyboard hints on touch (`max-sm:hidden pointer-coarse:hidden`).
- **Commits**: small, conventional (`feat:`, `fix:`, `ci:`), never include `.env*`.

---

# Phase 4: projects, series, feeds

**Goal:** projects feel like first-class posts, posts can be grouped into series, and the site is discoverable (RSS, sitemap, link previews) without ever exposing private posts.

### 4.1 Project fields on posts
- Migration: add to `posts`: `is_project boolean not null default false`, `repo_url text`, `live_url text`, `stack text[] not null default '{}'`, `cover_image text` (a `/media/...` URL).
- `Post` in `src/content/types.ts` already has `project?: { repo?, live?, stack }`; populate it from the new columns in `listVisiblePosts` and `getPostBySlug` (add `cover` to the type). The home Projects tile, the writing-list "Projects" chip, and the "Project" badge already key off `post.project`, so they start working.
- Admin sidebar (`editor-shell.tsx`): a "This is a project" switch revealing repo URL, live URL, stack (tag-style input), and a cover image picker that uploads through `/api/media`. Validate URLs (https only) in the zod schema.
- **Extend `mediaAccess`** so an image referenced only by a post's `cover_image` is readable exactly when that post is readable.
- Post page: a project card (repo/live links, stack chips) and the cover image above the content, per `mocks/post.html`.

### 4.2 Series
- Migration: `series(id uuid pk, slug unique, title, description, created_at)`; `posts.series_id uuid null references series on delete set null`; `posts.series_position integer null`.
- Admin: choose an existing series or create one inline; set the post's position (simple number or up/down among the series' posts). Series list/management page at `/admin/series` is optional.
- Post page: series box listing the parts the **viewer can read** (use the read rule; never reveal titles of parts they cannot read) with the current one highlighted, plus previous/next within the series (mock: `.series`, `.pn`).
- Optional route `/writing/series/[slug]` listing a series; if added it must respect the read rule.

### 4.3 Feeds and metadata
- `GET /feed.xml` (RSS 2.0 or Atom) for **public published posts only** (`listVisiblePosts(null)`), latest 30, full content rendered to HTML or description + link (pick one, document it), correct `Content-Type`, `lastBuildDate`, absolute URLs from `BETTER_AUTH_URL`. Add `<link rel="alternate" type="application/rss+xml">` in the root metadata and an RSS link in the footer.
- `src/app/sitemap.ts` (public posts + static pages) and `src/app/robots.ts` (replace `public/robots.txt`; disallow `/admin`, `/api`).
- Open Graph / Twitter: `generateMetadata` already sets title/description for public posts; add per-post `opengraph-image` (Next `ImageResponse`) in the site's colors, generated **only for public posts** (a private or missing slug returns a generic image or 404, never the title). Add canonical URLs.
- Add `Person`/`Article` JSON-LD only for public posts (optional).

### Acceptance
- A test (extend `access.test.ts` or add a feed test) proves a private or draft post never appears in `/feed.xml`, the sitemap, or an OG image.
- `curl localhost:3100/feed.xml` validates (xmllint or a feed validator); sitemap lists only public URLs.
- Creating a project post in the admin with a cover image shows the project card and cover on the public page; the cover of a private project post 404s for anonymous requests.
- A 3-part series shows correct prev/next and hides unreadable parts for a reader who is invited to only some of them.
- All verification commands pass; deployed via push to `main` and checked on https://bigtuna.dev.

**Do not:** add comments, history, or scheduling (Phase 5); change the editor's content contract unless a project block is truly needed.

---

# Phase 5: comments, revision history, scheduled publishing

### 5.0 Decision (settled by the owner): who can comment
Option (a), any email, was replaced by a People-list-only rule and then restored: anyone may sign in and comment, and the owner blocks people who misbehave. Being signed in or on the list never widens `canReadPost`. As built:
- Sign-in: Google or GitHub for everyone (no email sent, so no cost). An OAuth sign-in whose verified email matches an existing account links to it. Banned addresses can still sign in but cannot comment.
- Emailed links, `mayRequestSignInLink` (`src/lib/sign-in-links.ts`, limits in `LINK_LIMITS`): only for `maySignIn` addresses (the owner, the People list, invited to a private post, not banned); then 20/hour per IP, one per address per 60 s (a double submit or retry sends nothing), 2/day per address. A refused request looks like success. On top of Better Auth's 3/min per IP.
- Posting (`src/lib/comments.ts`): any signed-in address that is not banned; 5/min and 50/day per reader, 20/hour per IP; the owner is exempt from limits. Honeypot field on the comment and sign-in forms.
- Moderation: owner deletes any comment, authors delete their own (soft delete). "Ban author" blocks the address, takes it off the People list, hides all their comments and ends their sessions; unban at `/admin/comments`. A banned address can't be added to People until unbanned.

### 5.1 Comments
- Table `comments(id, post_id references posts on delete cascade, user_id references user, body text not null, created_at, deleted_at null)`. Flat (no threads) in v1. Plain text with preserved newlines, rendered escaped (no HTML/markdown), max ~2000 chars.
- Shown on the post page below the content (mock `.comments`) only to viewers who can read the post; posting requires sign-in (show "Sign in to comment" -> magic-link form returning to the post).
- Server action `addCommentAction` (zod, signed-in, `canReadPost`, rate limit e.g. 5/min per user); owner can soft-delete any comment; authors can delete their own.
- Comment counts appear on list rows only if cheap; otherwise skip.

### 5.2 Revision history
- Table `post_revisions(id, post_id cascade, title, description, content jsonb, created_at, reason text)`.
- Snapshot on publish/unpublish and at most once per ~5 minutes of autosave when the content changed; keep the latest 50 per post (prune on insert).
- Admin "History" button (already in the mocks' top bar): list revisions with timestamps, preview, restore (restoring creates a new revision first). Restore must go through the same zod validation as saves.

### 5.3 Scheduled publishing
- Migration: add enum value `scheduled` to `post_status`, `posts.publish_at timestamptz null`.
- No cron infrastructure: evaluate at read time. A `scheduled` post whose `publish_at <= now()` is treated as published by every query (central helper in `posts.ts`; `canReadPost` and feeds must agree, so extend `AccessPost`/tests). Optionally also flip the status row on first read.
- Admin: date/time picker in the Publishing section, "Schedule" button; show scheduled state in the list.

### Acceptance
- Tests for: comment visibility follows the read rule; a scheduled post is invisible before `publish_at` and visible after (use an injected clock); restoring a revision round-trips content.
- Browser check of the comment flow (anonymous -> sign-in -> comment -> owner deletes) and the History drawer.
- Pass all verification commands; deploy and smoke test.

**Do not:** build notifications, threads, or a markdown comment editor.

---

# Phase 6: polish

- **Accessibility:** keyboard-only pass over every page (focus order, visible focus, dialog focus return), color contrast in both themes (WCAG AA), `aria-live` on async status, skip link, reduced-motion respected. Run axe or Lighthouse and fix findings.
- **Performance:** Lighthouse mobile >= 95 on home, writing, post. Check font loading, image dimensions (store width/height on upload to prevent layout shift), `loading="lazy"`, bundle size of the editor (it must not load on public pages).
- **Security:** security headers via `next.config.ts` (CSP with nonce or hashes compatible with Next, `frame-ancestors 'none'`, `X-Content-Type-Options`, `Referrer-Policy`, HSTS); confirm cookie flags; add a change-password flow for the owner in `/admin`; review rate limits; make sure the YouTube iframe allowance is in the CSP (`youtube-nocookie.com`).
- **Reliability:** enable Railway Postgres backups and document restore; error boundaries (`error.tsx`) for site and admin; a `/healthz` route for Railway health checks.
- **Content and brand:** real intro/About copy and a photo (owner supplies), contact links (GitHub, LinkedIn) once the owner provides them, apple-touch-icon/favicon set, 404/Office easter eggs if desired.
- **Tests:** a small Playwright smoke suite (home, writing filter, login redirect, private gate) wired into CI is welcome.

### Acceptance
Lighthouse and axe reports attached to the PR/commit message summary, header check (`curl -I`), a documented backup/restore, and all verification commands green.

---

# Phase 7: analytics

### 7.1 Collection (done)
- `post_views` (one row per post page load: viewer kind, reader's user id, visitor hash, referrer host, engaged ms, read %) and `view_salts` (today's salt only).
- `components/view-beacon.tsx`, rendered after the post text on live posts for non-owners: a `view` beacon on open, `engage` beacons (time visible with input in the last 60 s, furthest point of the text reached) when the tab is hidden, the page unloads, or the reader navigates away in-site. The referrer is `document.referrer` only when the visit landed on that post; in-site navigation records this site's own host.
- `POST /api/views` validates with zod, applies the read rule through `readablePost`, drops the owner and bot user agents, rate-limits new views to 120/hour per IP, and answers 204 to everything valid so it never confirms a private post exists.
- Views count page loads; unique visitors are per UTC day (hashes differ across days by design). Not counted: readers without JavaScript, RSS readers.

### 7.2 Admin dashboard and stats (done)
- The admin is a sidebar dashboard (`admin/(dash)/`); the editor stays full width outside it. On phones the sidebar becomes a top bar with one scrolling row of sections. Keep the public site's look untouched; admin-only styling lives in `admin/(dash)/ui.tsx`.
- Stats over 7/30/90 UTC days: views, visitors (sum of daily distinct hashes), anonymous share and signed-in readers, median read time (views that reported any), read to end (`read_pct >= 90`), change vs. the period before, views per day (SVG, native tooltips), referrers.
- Per post (`/admin/stats/[id]`): the same, plus every signed-in reader all time and, for private posts, invited readers who have not opened it.
- Queries in `lib/views.ts` (`viewTotals`, `dailyViews`, `postViewStats`, `topReferrers`, `postReaders`), owner-only; raw SQL through `db.execute` returns timestamps as strings, so they are formatted to ISO in SQL. Tested in `views.test.ts`.

---

## Backlog / open items (owner input needed)
- Owner: add an address to People (one that is not invited anywhere), request a sign-in link for it, and confirm it arrives (not in spam), signs in, and can comment. Needs a public post to comment on.
- Real copy for home and About (now editable at `/admin/site`); About photo (optional); GitHub/LinkedIn URLs for the footer/contact.
- Optional later: search, newsletter, per-reader groups ("family", "friends") instead of per-post lists, a `/uses` page.

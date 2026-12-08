# bigtuna.dev: development guide

A personal site that feels like walking into my home, not a resume. Writing and projects share one feed. Some posts are public, some are invite-only. Posts are authored in a Notion/Confluence-style block editor. Live at https://blog.bigtuna.dev.

## Product decisions

| Area | Decision |
|---|---|
| Build vs. adopt | Custom Next.js app |
| Content model | One `posts` table. A post may carry project fields (repo, live URL, stack, cover); writing up a project is just a post with those fields. |
| Private posts | Per-post email allowlist, magic-link sign-in. Private posts are invisible to everyone not on the list: not in the feed, RSS, sitemap, search, or Open Graph. The invite-only screen is identical for a private post and a missing one so titles never leak. |
| Tags | Free-form, created as you type (`tags` + `post_tags`). |
| Comments | Own table. Anyone signed in may comment unless banned. Readers sign in with Google or GitHub; emailed sign-in links only go to addresses on the People list (`/admin/people`) or invited to a private post. Rate limits, a honeypot, owner delete and ban (`/admin/comments`). |
| Analytics | First party, in Postgres, no third-party scripts (they would see private post URLs). No cookies: unique visitors are a daily-salted hash of IP + user agent, the salt deleted the next day. The owner and bots are never counted. Signed-in readers are recorded by name, everyone else as anonymous. |
| Series | Ordered grouping of posts |
| Drafts | `draft` / `published` / `scheduled` (goes live at `publish_at`, evaluated at read time). Autosave. Revision history (latest 50 per post). |
| Look | Minimal, techy, leerob.com layout. Geist. Warm off-white / warm charcoal, one orange accent. Light and dark, default system. |
| Navigation | Home is a dashboard that must not scroll on a laptop window (phones may): intro (expandable), "Fresh off the press" (the latest posts with an "All writing" link; projects are posts, no separate Projects section). A command menu (`/` or ⌘K / Ctrl K, `components/command-palette.tsx`) does navigation and actions; there are no global single-key shortcuts. Only the writing list has its own `J K 1-9`. |
| Writing assistant | Agents beside the editor (⌘J) and in `/admin/ideas` for brainstorming, never for writing the post: Interviewer, Outliner, Skeptic, First-time reader to start with, plus any the owner adds. They run in [Kerby](https://github.com/samchristensen/kerby) (durable transcripts, agents edited in Kerby's console, evals), which runs beside the blog on its Postgres; the blog only uses Kerby's published image and SDK (`@samchristensen/kerby-sdk`). An outline the agents keep current, a spoken talk mode. Speech runs in the browser unless a speech server is configured. See "Writing assistant" below. |
| Email | Sent through Resend from `Sam <sam@bigtuna.dev>`. `hi@bigtuna.dev` is the public contact address. Both forward to the owner's personal inbox. |

## Comments and sign-in

Anyone may sign in and comment; the owner blocks people who misbehave. Being signed in or on the People list never widens `canReadPost`.

- Sign-in: Google or GitHub for everyone (no email sent, so no cost). An OAuth sign-in whose verified email matches an existing account links to it. Banned addresses can still sign in but cannot comment.
- Emailed links, `mayRequestSignInLink` (`src/lib/sign-in-links.ts`, limits in `LINK_LIMITS`): only for `maySignIn` addresses (the owner, the People list, invited to a private post, not banned); then 20/hour per IP, one per address per 60 s (a double submit or retry sends nothing), 2/day per address. A refused request looks like success. On top of Better Auth's 3/min per IP.
- Posting (`src/lib/comments.ts`): any signed-in address that is not banned; 5/min and 50/day per reader, 20/hour per IP; the owner is exempt from limits. Honeypot field on the comment and sign-in forms.
- Moderation: owner deletes any comment, authors delete their own (soft delete). "Ban author" blocks the address, takes it off the People list, hides all their comments and ends their sessions; unban at `/admin/comments`. A banned address can't be added to People until unbanned.

## Writing assistant

- **Agents live in Kerby.** Each is a Kerby chat prompt `writer/<id>`; the panel's menu is `kerby.prompts.catalog({ prefix: "writer/" })` (label `production`), labelled from the id with the prompt's description as tooltip. The owner edits, adds and versions agents in Kerby's console; publishing and moving `production` changes what new conversations get (a running conversation keeps its version). `lib/writer-agents.ts` holds the four starting agents as a **seed**: created when missing, never overwritten, and not synced back, so it may drift from what runs. Seeding needs an `admin` key (`KERBY_SEED_KEY`): at boot when it is set (`instrumentation.ts`, in the background), or `pnpm kerby:seed`.
- **One Kerby conversation per (brainstorm, agent)** (`writer_conversations`). A brainstorm is an idea (`/admin/ideas`) or a post (the editor's panel); "Start draft" turns an idea into a draft (its outline as headings plus outline notes) and the conversations move with it. Switching agents opens that agent's conversation; the outline is shared. "Clear" forgets the agent's conversation here (Kerby keeps the transcript) so its next message starts a new one. The server looks the conversation up from the brainstorm and agent; a client never sends a conversation id.
- **`POST /api/writer/chat`** (owner only, `no-store`): the client sends the brainstorm id, the agent and the new message. The first message creates the conversation from the agent's catalog entry (`variables: { brainstorm_id }`, `externalUserId`: the owner). The turn is `conversations.streamReply`, translated into the AI SDK UI message stream the panel reads (`lib/writer-stream.ts`, tested): text deltas, tool calls when they start and end (Kerby sends no tool-input deltas, so an outline lands in one step). Errors come back as plain text the panel shows (`409 conversation_busy`: one turn at a time per conversation). Loading a conversation maps Kerby's messages back to UI messages (`agentMessagesAction`).
- **The agents read and change things through the blog's own `/mcp`**, registered in Kerby as tool server `blog` and signed in with OAuth as the owner (`posts:write`): `get_outline` (what the brainstorm is, idea / draft / post, and its outline with section ids; a draft's is read from the saved document), `update_outline` (saved with the brainstorm), `get_draft` (with `since`: an unchanged draft answers only `{ unchanged, version }`), `get_post`, `search_posts`, `name_idea` (ideas only). The prompt tells the agent to read the draft once, keep its version and reread with `since` before talking about the text. The panel saves the draft (autosave `flush`) before each message, so what the agent reads is what is on screen.
- **Outline edits flow through the editor.** In a draft the outline lives in the document: each section is a heading, an outline note (`beat`, its `section` attr the section id) and the owner's text. Agents never edit a draft's text server-side (the owner's next save would refuse, see "Admin edits apply to the version on screen"): each finished `update_outline` result is written into the editor in place by the panel (`applyOutline`, tested): known ids keep their spot and the owner's text, an unknown id falls back to the section with the same heading, a dropped section loses only its note. An agent's outline for a draft that no editor applied (the turn ran from Kerby's console or with the draft closed, or the stream dropped) stays pending (`brainstorms.outline_pending`, set by `update_outline`, whose result tells the agent so): opening the draft offers it in a bar (Apply outline / Dismiss), never written in unasked; applying it live or from the bar, or dismissing it, settles it. Ideas, and posts that are not drafts, show the outline in the panel instead.
- **In Kerby, per install** (console, once): the model key (OpenCode, `oc_sk_…`; agents' models are `opencode/<model>`, seeded on `opencode/claude-haiku-5-5`), the integration `blog` with scope `conversations` only (its key is the blog's `KERBY_API_KEY`; never the install's own every-scope key), the tool server `blog` connected with OAuth, and its six tools above enabled (effect `read`, except `update_outline` and `name_idea`: `write`) and granted to the `blog` integration by name. New blog tools arrive disabled, and a changed tool definition stays pinned until accepted in the console. Kerby errors the panel shows: `invalid_model` (no key, or a model the provider does not serve), `unknown_tool` / `tool_not_granted` (enable and grant the tool), `invalid_variables`.
- Talk mode (`components/writer/use-voice.ts`): listen until a ~2 s pause, send, read the reply aloud, listen again. A spoken message is sent with `SPOKEN_PREFIX` (`[spoken: reply in one to three short spoken sentences, no Markdown]`), which the agents' ground rules also explain and the panel hides. Recognition and voices are the browser's (Web Speech API; Chrome sends audio to Google) unless `ASSISTANT_STT_URL` / `ASSISTANT_TTS_URL` point at OpenAI-compatible speech servers, which `/api/writer/transcribe` and `/api/writer/speak` proxy. `Permissions-Policy` allows the microphone for this origin only.
- Outline notes in a post are `beat` nodes (see the content contract): drafts only. The renderers drop them, and publish, schedule, a save of a live post and a revision restore onto a live post all refuse while one is left, because their text would reach search.

## Analytics

- `post_views` (one row per post page load: viewer kind, reader's user id, visitor hash, referrer host, engaged ms, read %) and `view_salts` (today's salt only).
- `components/view-beacon.tsx`, rendered after the post text on live posts for non-owners: a `view` beacon on open, `engage` beacons (time visible with input in the last 60 s, furthest point of the text reached) when the tab is hidden, the page unloads, or the reader navigates away in-site. The referrer is `document.referrer` only when the visit landed on that post; in-site navigation records this site's own host.
- `POST /api/views` validates with zod, applies the read rule through `readablePost`, drops the owner and bot user agents, rate-limits new views to 120/hour per IP, and answers 204 to everything valid so it never confirms a private post exists.
- Views count page loads; unique visitors are per UTC day (hashes differ across days by design). Not counted: readers without JavaScript, RSS readers.
- The admin is a sidebar dashboard (`admin/(dash)/`); the editor stays full width outside it. On phones the sidebar becomes a top bar with one scrolling row of sections. Keep the public site's look untouched; admin-only styling lives in `admin/(dash)/ui.tsx`.
- Stats over 7/30/90 UTC days: views, visitors (sum of daily distinct hashes), anonymous share and signed-in readers, median read time (views that reported any), read to end (`read_pct >= 90`), change vs. the period before, views per day (SVG, native tooltips), referrers.
- Per post (`/admin/stats/[id]`): the same, plus every signed-in reader all time and, for private posts, invited readers who have not opened it.
- Queries in `lib/views.ts` (`viewTotals`, `dailyViews`, `postViewStats`, `topReferrers`, `postReaders`), owner-only; raw SQL through `db.execute` returns timestamps as strings, so they are formatted to ISO in SQL. Tested in `views.test.ts`.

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
      ideas/                 /admin/ideas: the writing assistant's free-standing ideas (lib/brainstorms.ts)
      people/                People list: add/rename/remove who may sign in and comment
      comments/              moderation: recent comments, delete, ban/unban
      account/               owner change-password, sign out
    classes.ts               the admin's button and input class strings (client and server components)
    posts/[id]/              editor page (outside the shell, full width): editor-shell.tsx (layout: header, the writing, and a side column under the header with two tabs, Details (the post's publishing settings) and Assistant, closed while writing; publish/schedule) on use-autosave.ts (save chain, unload guard), sections.tsx (the Details tab's sections: publishing, invites, project, series), fields.tsx, history-drawer.tsx
    ideas/[id]/              one idea, full width: outline beside the conversation, Start draft (idea-shell.tsx)
    actions.ts               server actions (zod-validated, assertOwner-guarded)
  api/auth/[...all]          Better Auth handler
  healthz/route.ts           GET /healthz: 200 when `select 1` works, else 503 (health check)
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
  api/writer/chat            POST the writing assistant (owner only): the message to the agent's Kerby conversation, its turn streamed back
  api/writer/transcribe, speak   owner-only proxies to the configured speech-to-text / text-to-speech servers
  api/views                  POST view/engagement beacons from components/view-beacon.tsx (lib/views.ts); always 204
  media/[...key]             GET image, gated by mediaAccess()
  not-found.tsx              404
src/proxy.ts                 optimistic /admin cookie check (real checks are in pages/actions)
next.config.ts               security headers incl. a static CSP (why not a nonce: see the comment there and docs/operations.md)
docs/operations.md           runbook: health check, headers, cookie flags, nightly backup and restore
src/instrumentation.ts       on server boot: start metrics (instrumentation.node.ts), run migrations, bootstrap owner
src/instrumentation.node.ts  OpenTelemetry metrics over OTLP, configured only by OTEL_* env; off without an endpoint (docs/operations.md, "Metrics")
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
                             list_drafts / get_draft / create_draft / update_draft / set_draft_visibility / publish_draft,
                             list_tags / add_tags / remove_tags / rename_tag and the writing assistant's get_outline /
                             update_outline / name_idea for the owner's token with posts:write
  agents.ts                  pure builders: post Markdown, llms.txt, llms-full.txt, JSON Feed, MCP summaries, shared query params
  agents.test.ts             DB integration test: search/since/tag vs the read rule, changed_at, the review gate, reader tokens
  brainstorms.ts             the writing assistant's brainstorms (ideas, posts) and outlines, (brainstorm, agent) -> Kerby conversation, start a draft from an idea
  outline.ts                 pure: outline type/schema, outline <-> heading + beat blocks, partial outlines. Tested in outline.test.ts
  kerby.ts                   the one Kerby client (KERBY_BASE_URL, KERBY_API_KEY), made on first use
  writer.ts                  the panel's side of Kerby: the agents (prompt catalog), an agent's conversation as UI messages, Kerby errors explained
  writer-agents.ts           the starting agents as a seed (prompt text, model, tools) and seedAgents(); SPOKEN_PREFIX
  writer-stream.ts           pure: Kerby events -> AI SDK UI message chunks, a Kerby transcript -> UI messages. Tested in writer-stream.test.ts
  writer-tools.test.ts       DB integration test: the assistant's MCP tools (get_outline, update_outline and the pending outline, name_idea, get_draft since)
  writer-speech.ts           where talk mode's speech comes from (env, below); writerConfig() is what the panel may know
  email.ts                   Resend sender + email templates
  storage.ts                 S3-compatible bucket (Railway bucket `blog-media`)
  image-size.ts              pure width/height reader for uploaded images (PNG, JPEG, GIF, WebP, AVIF), tested
  slug.ts                    pure slug/tag helpers (server and client)
  metrics.ts                 the app's OpenTelemetry counters (appMetrics()): views, reading time, comments, sign-in links, assistant turns/tokens
  views.ts                   post analytics: recordView (read rule, owner/bot filter, daily-salted visitor hash), recordEngagement. Tested in views.test.ts
  editor/schema.ts           THE content contract: Tiptap JSON node/mark list + shared helpers (safeHref)
  editor/markdown.ts         Tiptap JSON -> GitHub-flavoured Markdown (agents read posts this way); same safety policy as the renderer
  editor/from-markdown.ts    Markdown -> Tiptap JSON limited to the contract (agents write drafts this way). Both tested in markdown.test.ts
src/components/
  editor/                    Tiptap editor (client). Imports post-content/prose.css
  post-content/              PostContent: server-side JSON -> React renderer, prose.css, fixture.ts, youtube-embed.tsx (click-to-play)
  writer/                    the writing assistant's panel (writer-panel.tsx), outline editor, use-voice.ts (talk mode)
  ui-classes.ts              shared site input/button class strings (the admin's denser ones are in app/admin/classes.ts)
  ...                        header, footer, kbd, post-row, writing-list, command-palette, gate, forms
e2e/, playwright.config.ts   browser smoke tests (home, writing filter, login redirect, private gate), desktop + mobile Chromium
scripts/                     seed-owner.ts, seed-dev.ts, seed-agents.ts (pnpm kerby:seed), deploy-railway.sh (CI: redeploy :prod on Railway and wait)
```

## How to work here

**Local setup**
```bash
pnpm install
pnpm services:up          # Docker (docker-compose.yml): Postgres with pgvector on :5433, Kerby beside it (below)
pnpm db:migrate           # apply migrations to the local DB
pnpm db:seed:owner        # local owner: owner@example.com / (your OWNER_PASSWORD) (see .env.local)
pnpm db:seed:dev          # a few sample posts; refuses any database but the local/CI `bigtuna` on localhost
pnpm exec next dev -p 3100   # port 3000 is taken by another local service
```
`.env.local` (gitignored) holds local secrets. `pnpm services:up` passes it to Compose (`--env-file`); use it rather than a bare `docker compose up`, which would start Kerby without its secrets.

**Kerby locally** (the writing assistant's agents). Compose runs Kerby's published image (`ghcr.io/samchristensen/kerby:prod`, all five roles) on the blog's Postgres (`SHARED_POSTGRES`: it makes its own `kerby…` databases and roles beside `bigtuna`), a RustFS bucket, and `kerby-blog-relay`, which makes the dev server `http://127.0.0.1:3100` inside Kerby's container too. The agents' tools are the blog's `/mcp`, whose OAuth issuer and resource are `BETTER_AUTH_URL`; Better Auth accepts plain http only on loopback, and the browser, Kerby and the blog must agree on that origin. So for the assistant, run the dev server at `http://127.0.0.1:3100` (at another origin, the exe.dev proxy say, everything works but the agents' tools). One-time setup:

1. `.env.local`: `KERBY_SECRET_KEY` (`openssl rand -base64 32`), `KERBY_SEED_KEY` (the install's key, every scope: `kb_$(openssl rand -hex 6)_$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')`), `KERBY_ADMIN_PASSWORD` (`openssl rand -hex 12`), `KERBY_BASE_URL=http://127.0.0.1:8180`. Then `pnpm services:up`. The console is http://localhost:3400 (owner email and `KERBY_ADMIN_PASSWORD`; from a laptop, `ssh -L 3400:localhost:3400` to this machine).
2. Console > Model keys > OpenCode: an `oc_sk_…` key (the agents run on `opencode/…` models). Kerby's fake model is off on purpose: with `KERBY_FAKE_MODEL=1` its worker opens no model key at all.
3. Console > Integrations > new `blog`, scope `conversations` only; create a key, put it in `.env.local` as `KERBY_API_KEY`.
4. `BETTER_AUTH_URL=http://127.0.0.1:3100 pnpm exec next dev -p 3100 -H 0.0.0.0` (on all interfaces, so the relay reaches it). With `KERBY_SEED_KEY` set it seeds the starting agents at boot (or `pnpm kerby:seed`).
5. Console > Tools > add server `blog`, `http://127.0.0.1:3100/mcp`, OAuth, scope `posts:write`; Connect, sign in on the blog as the owner, Allow. Enable `get_outline`, `get_draft`, `get_post`, `search_posts` (effect read), `update_outline`, `name_idea` (write), and grant those six to the `blog` integration.

Kerby keeps its state in the shared Postgres volume and `kerby-s3data`: `pnpm services:down` keeps it, `docker compose down -v` wipes the blog's database too. Uploads in dev need `S3_*` set (for example the Railway bucket's credentials with `S3_KEY_PREFIX=dev/`). Without `RESEND_API_KEY` emails are logged to the server console instead of sent.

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

**Deploy**: everything on `main` goes to production on Railway. GitHub builds the image; Railway never builds, it only pulls `ghcr.io/samchristensen/bigtuna:prod`.

1. `.github/workflows/ci.yml`, on every push to any branch: `check` (typecheck, lint, test), `e2e` and `image` run in parallel. `image` builds once and pushes `:<full sha>` and `:<branch>` (lowercased, `/` → `-`).
2. On `main` only, once all three pass: `promote` retags that commit's image as `:prod` (`docker buildx imagetools create`, registry-side, no rebuild).
3. Then `deploy` calls `.github/workflows/deploy.yml`, which runs `scripts/deploy-railway.sh`: a new Railway deployment of `:prod` (pulled fresh), waiting for `SUCCESS`. Runs on `main` are queued, never cancelled, so `:prod` only moves forward.

Redeploy the same image by hand: `gh workflow run deploy`. Roll back: `gh workflow run deploy -f sha=<full sha of an earlier main commit>` (moves `:prod` to that image, then redeploys). Migrations run on boot, so a rollback across a migration runs the old code on the new schema (another reason migrations must stay backward compatible).

**Deploy token**: `deploy.yml` runs in the GitHub environment `production` (restrict it to `main` under repository settings → Environments). `RAILWAY_TOKEN`, a Railway project token for the `production` environment, is a secret of that environment only. Rotate: create a token in Railway (project settings → Tokens, environment `production`), `gh secret set RAILWAY_TOKEN --env production` (paste at the prompt, never on the command line), delete the old one in Railway.

**Railway**: project `blog` (id `f19ba4f7-0457-4093-b1ed-1c46ac5b5ce3`), environment `production`, service `web` (source image `ghcr.io/samchristensen/bigtuna:prod`, public package so no registry credentials; health check `/healthz` with a 300 s timeout; `PORT=8080`). The CLI's `railway environment edit ... source.image` silently does nothing; change the service with the GraphQL `serviceInstanceUpdate` (`railway api`). Set variables with `railway variable set --service web --skip-deploys KEY=value` (`--stdin` for secrets). Also in the project: `Postgres` (Postgres 18 on a volume, private network only), the bucket `blog-media` (region `iad`), and the writing assistant's Kerby: service `kerby` (image `ghcr.io/samchristensen/kerby:prod`, all five roles; health check `/healthz` on the api, `PORT=8080`, `HOST=::`, private network only) on the same Postgres (its own `kerby…` databases and roles, `SHARED_POSTGRES=true`) with the bucket `kerby-bucket`, and its console at https://kerby-production.up.railway.app (the domain targets port 3000; the api has none). Sign in to the console with `OWNER_EMAIL` and `kerby`'s `KERBY_ADMIN_PASSWORD`. `kerby`'s `KERBY_SECRET_KEY` seals its model keys and tool credentials: without it a restored Kerby opens none of them, so keep a copy outside Railway. Kerby holds about 55 Postgres connections; check `show max_connections` (default 100) against the blog's pool before adding Kerby workers. Kerby's docs: `docs/deploy.md` in its repo. `web`'s `DATABASE_URL` and `S3_*` are references (`${{Postgres.DATABASE_URL}}`, `${{blog-media.ENDPOINT}}` and so on), so rotating a credential needs no change on `web`. Domains: `blog.bigtuna.dev` (custom; `bigtuna.dev` itself is kept for other things) and `web-production-6fa0538c.up.railway.app`. See `docs/operations.md`.

**Environment variables** (production; same names locally)

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Postgres (on Railway the reference `${{Postgres.DATABASE_URL}}`) |
| `DATABASE_URL_UNPOOLED` | optional: a direct (non-PgBouncer) string when `DATABASE_URL` goes through a pooler. Migrations use it (they hold a session advisory lock, which PgBouncer's transaction mode cannot); falls back to `DATABASE_URL`. Unset on Railway (no pooler) |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | auth signing secret; canonical origin (`https://blog.bigtuna.dev`) |
| `OWNER_EMAIL` | the one owner; `isOwner` is email equality |
| `OWNER_PASSWORD_HASH` | first-boot bootstrap only (creates the owner if missing). Never the plain password |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_KEY_PREFIX` | image storage. On Railway, references to the bucket `blog-media` (`S3_BUCKET` is its S3 name, `${{blog-media.BUCKET}}`, not the display name). `storage.ts` falls back to the AWS-standard names (`AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, ...) when `S3_*` are unset. Path-style addressing is forced (Railway buckets accept it). `S3_KEY_PREFIX=dev/` locally |
| `RESEND_API_KEY`, `EMAIL_FROM` | outbound email |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in (Google Cloud OAuth client; redirect URIs `https://blog.bigtuna.dev/api/auth/callback/google` and, for dev, `http://localhost:3100/api/auth/callback/google`) |
| `KERBY_BASE_URL`, `KERBY_API_KEY` | the writing assistant's Kerby (`lib/kerby.ts`): its api, and the `blog` integration's key (scope `conversations` only, made in Kerby's console). Production: `http://${{kerby.RAILWAY_PRIVATE_DOMAIN}}:8080` (private network only). Locally `http://127.0.0.1:8180`. Missing: the panel says so, the rest of the site works |
| `KERBY_SEED_KEY` | optional: a Kerby key with the `admin` scope; while set, boot seeds the starting agents (create if missing, never overwrite). Production: set it to `${{kerby.KERBY_API_KEY}}` for one deploy, then remove it. Locally the install's own key, which Compose also gives Kerby |
| `ASSISTANT_STT_URL`, `ASSISTANT_STT_KEY`, `ASSISTANT_STT_MODEL` | optional speech to text (`{url}/audio/transcriptions`, e.g. Groq Whisper or a local Whisper/Parakeet server); unset: the browser's recognition |
| `ASSISTANT_TTS_URL`, `ASSISTANT_TTS_KEY`, `ASSISTANT_TTS_MODEL`, `ASSISTANT_TTS_VOICE` | optional text to speech (`{url}/audio/speech`, e.g. OpenAI or a local Kokoro server); unset: the browser's voices |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_PROTOCOL`, `OTEL_RESOURCE_ATTRIBUTES`, `OTEL_SERVICE_NAME` | optional metrics over OTLP/HTTP (standard OpenTelemetry names; any collector or vendor). Unset endpoint: no telemetry. Tag every environment: `OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production` in production, `=development` in `.env.local`. See `docs/operations.md` ("Metrics") |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub sign-in (GitHub OAuth app, callback URL `https://blog.bigtuna.dev/api/auth/callback/github`; GitHub allows one callback per app, so dev needs its own app) |

Never print, log, commit, or paste secret values. Check that a variable exists by name only.

## Conventions and gotchas

- **Next.js 16 with `cacheComponents`.** This is not the Next.js you know; read `node_modules/next/dist/docs/01-app/` before touching routing, caching, or metadata. Anything that reads request data (cookies, headers, `params`, `searchParams`, `usePathname` on dynamic routes) or the database must sit under a `<Suspense>` boundary; DB reads call `await connection()` first. We do not use `use cache`. `LayoutProps<"/x">`, `PageProps<"/x">`, `RouteContext<"/x">` types exist only after `pnpm exec next typegen`.
- **One read rule.** Every code path that returns post content or media must go through `canReadPost` / `listVisiblePosts` / `getPostBySlug` / `mediaAccess`. New surfaces (RSS, sitemap, search, Open Graph, comments) must be written against these, never raw `select * from posts`. Public surfaces use `viewer = null`.
- **Media access scans post content.** `mediaAccess` finds the posts that contain an image URL by searching `posts.content` (and the site copy in `site_content`, whose images are public). Any new column that stores an image URL (for example a project cover) MUST be added to that check or the image will 404 or leak.
- **Content contract.** Posts are Tiptap JSON. `src/lib/editor/schema.ts` lists every allowed node/attr/mark. The editor, the renderer, and tests must agree with it. Adding a node type means: editor extension, renderer case, prose.css, `fixture.ts`, a case in `editor/markdown.ts` and `editor/from-markdown.ts`, and a doc update in `schema.ts`.
- **What readers saw change.** `posts.changed_at` and `posts.version` are set by a database trigger (drizzle/0008) whenever a reader-visible column changes; app code never writes them. A new reader-visible column on `posts` must be added to that trigger's column list (a new migration replacing the trigger). Invites and tags are other tables and deliberately do not count. `posts.search` (generated tsvector) also lives only in that migration.
- **Admin edits apply to the version on screen.** The editor reports the version it opened (`markReviewed`); `savePost`, `publishPost`, `schedulePost` and `unpublishPost` refuse when `reviewed_version <> version` (an agent changed the post since) and move `reviewed_version` along after their change. An agent publishes only a draft whose `reviewed_version = version`. A new admin mutation of a post must follow the same pattern (`onScreen` / `keepOnScreen` in posts.ts).
- **Agents.** `/mcp` needs an OAuth token; its user is the viewer, so the one read rule applies unchanged. Drafting tools exist only for the owner with `posts:write`, and change drafts only (`status = 'draft'`: text, visibility), never live text. The one exception is tagging (`add_tags`, `remove_tags`, `rename_tag`), allowed on live posts too; it clears `reviewed_version` because tags do not move `version`, and deletes tags no post uses any more.
- **Editor JSON is plain before it leaves the editor.** ProseMirror builds `attrs` as null-prototype objects and a server action call silently drops those, so `PostEditor` hands out `JSON.parse(JSON.stringify(getJSON()))`. Anything else that sends `editor.getJSON()` to a server action must do the same.
- **Server actions** follow `src/app/admin/actions.ts`: zod-validate input, `assertOwner()`, return `ActionResult` (`{ ok: true, ... } | { ok: false, error }`, `src/lib/action-result.ts`), never throw user-facing errors. Client components wrap every call in `callAction(...)` so a network failure or a stale action after a deploy shows an error instead of leaving a spinner stuck. Owner checks go through `isOwnerEmail` (`src/lib/owner.ts`) or `viewer.isOwner`.
- **Style rules in this repo**: no `ReturnType<typeof fn>` in exported types (name the type where it is owned); no one-line wrapper functions with a single call site; static imports unless the module truly is runtime-selected (document why in a comment).
- **Metrics never name a post or a person.** The metrics backend is outside the read rule. Labels on `appMetrics()` counters and on request metrics are low-cardinality enums and route patterns (`/writing/[slug]`), never a path, slug, title, id, email or model prompt. Traces are not exported for the same reason (their URLs carry slugs). Where it sends is configuration only (`OTEL_*`); no backend is named in code.
- **No fake content in production.** Sample posts exist only via `db:seed:dev`.
- **CSP.** `next.config.ts` sends a static Content-Security-Policy. Anything that loads from a new origin (scripts, frames, fetches) must be added there or it is blocked in production; `next dev` is looser, so check a production build.
- **CDN.** None today, but responses are written for one that keys on URL only (cookies ignored). A response that differs per viewer MUST send `Cache-Control: private` or `no-store`; images, fonts, CSS/JS and XML without a header would be cached anyway. HTML is never cached. See `docs/operations.md` ("CDN").
- **Design**: use tokens from `globals.css` (`bg-bg text-fg text-muted border-border bg-surface text-accent bg-accent-soft`). Everything must work in light and dark. Hide keyboard hints on touch (`max-sm:hidden pointer-coarse:hidden`).
- **Commits**: small, conventional (`feat:`, `fix:`, `ci:`), never include `.env*`.

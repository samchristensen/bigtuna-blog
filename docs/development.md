# bigtuna.dev: development guide

A personal site that feels like walking into my home, not a resume. Writing and projects share one feed. Some posts are public, some are invite-only. Posts are authored in a Notion/Confluence-style block editor. Live at https://blog.bigtuna.dev.

## Product decisions

| Area | Decision |
|---|---|
| Build vs. adopt | Custom Next.js app |
| Content model | One `posts` table. A post may carry project fields (repo, live URL, stack, cover); writing up a project is just a post with those fields. |
| Private posts | Per-post email allowlist, magic-link sign-in. Private posts are invisible to everyone not on the list: not in the feed, RSS, sitemap, search, or Open Graph. The invite-only screen is identical for a private post and a missing one so titles never leak. |
| Tags | Free-form, created as you type (`tags` + `post_tags`). |
| Comments | Own table. Anyone signed in may comment unless banned. Readers sign in with Google or GitHub, or with an email and password of their own (verified by email first); emailed sign-in links only go to addresses on the People list (`/admin/people`) or invited to a private post. Rate limits, a honeypot, owner delete and ban (`/admin/comments`). |
| Analytics | First party, in Postgres, no third-party scripts (they would see private post URLs). Assistants reading over MCP are counted too (which assistant, which tool). No cookies: unique visitors are a daily-salted hash of IP + user agent, the salt deleted the next day. Bots are never counted. The owner's own visits (signed in, the `bt_own` cookie, or a network they were recently seen on signed in) are recorded flagged `own` and left out of every stat unless the Stats page's "My visits" switch is on. Signed-in readers are recorded by name, everyone else as anonymous. |
| Series | Ordered grouping of posts |
| Drafts | `draft` / `published` / `scheduled` (goes live at `publish_at`, evaluated at read time). Autosave. Version history (latest 100 per post). |
| Look | Minimal, warm, a little playful; single-column layout. Bricolage Grotesque (`font-display`) for headings, Geist Sans for body copy, Geist Mono only for small labels (dates, tags, keys). Warm off-white / warm charcoal with one green accent (`#0e7a42` light, `#46f27d` dark). The tuna is the running joke, not a terminal: the header fish (`Mark` glyph, accent) and the fish beside a hovered post swim (`.swim-trigger` / `.swim` in globals.css), the greeting's name gets a hand-drawn accent underline, the footer sits under a wavy waterline. Motion is one-shot or on hover, and off under reduced motion. The seal (tuna on a charcoal chip, `Mark`) is the app icon and sits in the home page's About card. Light and dark, default system. |
| Navigation | Home is also the writing list (`/writing` redirects to `/`, 307 for now; posts stay at `/writing/<slug>`, tag links are `/#tag-<tag>`): a greeting (site copy, its last word gets the hand-drawn underline) and a short hello (site copy "Home: intro"), the "Want to know who's behind the tuna?" card linking to About (`components/about-card.tsx`; heading `aboutCardTitle`, text `homeMore`, clamped to two lines), then a quiet "Want to read along with your AI? Plug it in" line opening a dialog (`components/use-with-ai.tsx`: public or private MCP URL, a terminal command per client, one-click app links, llms-full.txt; data in `lib/agent-install.ts`), then every post (`components/writing-list.tsx`: search, tag/Projects chips, sort by newest/oldest/quickest read, `J K 1-9`; 10 posts a page (`lib/paginate.ts`, tested), the page in `?page=` and the chip in the hash so a refresh or shared link stays put, page links are real links that work without JavaScript, a new search/filter/sort goes back to page 1, a page past the end shows the last; no heading, the search box introduces it and its placeholder carries the post count; a "N posts · Show all" line appears only while filtering; the newest post's row is tinted and labelled Latest). The header's "Writing" is the home page. About holds the full story about me. A post ends quietly: a byline links to About, and "Keep reading" lists three titles (`components/keep-reading.tsx`). A command menu (`/` or ⌘K / Ctrl K, `components/command-palette.tsx`) does navigation and actions ("Search posts" focuses the list's search); there are no global single-key shortcuts besides the list's. |
| Writing assistant | An assistant beside the editor (⌘J) and in `/admin/ideas` for brainstorming and proposing small edits the owner accepts or rejects, never for writing the post. Five personas (Interviewer, Outliner, Skeptic, First-time reader, Copy editor), an outline it keeps current, a spoken talk mode. Models from any OpenAI-compatible host (OpenCode Console by default, cheap fast models first; a local server works in dev). Speech runs in the browser unless a speech server is configured. See "Writing assistant" below. |
| Email | Sent through Resend from `Sam <sam@bigtuna.dev>`. `hi@bigtuna.dev` is the public contact address. Both forward to the owner's personal inbox. |

## Comments and sign-in

Anyone may sign in and comment; the owner blocks people who misbehave. Being signed in or on the People list never widens `canReadPost`.

- Sign-in: Google or GitHub for everyone (no email sent, so no cost), or an email and password (`components/email-password-form.tsx`, on /login, the comment box and the invite screen; /reset-password finishes a reset). Sign-up is open but `requireEmailVerification` means no session until the emailed link is clicked, because private posts are granted by email and an unverified address must never count as owned. The verify and reset emails are capped by `mayRequestAccountEmail` (20/hour per IP, one per address per 60 s, 3/day per address and kind; a refusal is silent) and a sign-up for an address that already has an account looks the same as a new one. Passwords are at least 10 characters. An OAuth sign-in whose verified email matches an existing account links to it. Banned addresses can still sign in but cannot comment.
- Emailed links, `mayRequestSignInLink` (`src/lib/sign-in-links.ts`, limits in `LINK_LIMITS`): only for `maySignIn` addresses (the owner, the People list, invited to a private post, not banned); then 20/hour per IP, one per address per 60 s (a double submit or retry sends nothing), 2/day per address. A refused request looks like success. On top of Better Auth's 3/min per IP.
- Posting (`src/lib/comments.ts`): any signed-in address that is not banned; 5/min and 50/day per reader, 20/hour per IP; the owner is exempt from limits. Honeypot field on the comment and sign-in forms.
- Your account (`/account`, "Your account" in the header menu, for the owner too): readers change the name on their comments, see how they sign in and their comments, and delete their account themselves. Readers who signed up with a password have none to change here yet (they use "Forgot password?" on /login); the owner's is changed at `/admin/account`.
- Deleting an account (`src/lib/account.ts`): type `delete`, and the session must be under 15 minutes old (`FRESH_SIGN_IN_MS`; otherwise the dialog has them sign in again with the providers they use and returns to `/account#delete-account`). Deleting the `user` row cascades to sessions, provider links, assistants (consents, tokens, clients) and comments (hard delete); `post_views.user_id` and `agent_requests.user_id` go null, so views and assistant requests stay as counts. Bans, People and invites are keyed by email and stay, so deleting never lifts a ban. The owner's account can't be deleted. A new table that points at `user` must decide: cascade, or set null.
- Hiding and groups (`src/lib/groups.ts`, `commentVisibleTo` in `comments.ts`): the owner can hide a comment (`comments.restricted`, "Hide" under a comment or on `/admin/comments`) without deleting it. A hidden comment is seen by the owner, by its author (who is never told: they see it like any other, and only the owner is sent `restricted`/`groupIds`) and by members of the groups it is shared with (`comment_groups`). Groups (`people_groups`, `people_group_members`) are named sets of emails made on `/admin/people`; membership is by email like People and invites, and being in a group never widens the post read rule. Deleting a group re-hides the comments shared only with it. Anything new that lists other people's comments to a non-owner must apply `commentVisibleTo`. Tested in `groups.test.ts`.
- Who is who: a person on the People list is the account with the same email; for someone who signed up under another address, `/admin/people` lists accounts that match no person and the owner attaches one (`people.user_id`, unique, set null if the account is deleted). It only labels them for the owner; groups, invites and bans stay keyed by email. The login page and the comment box no longer offer "Email me a link" (the invite screen and account deletion's re-sign-in still do).
- Moderation: owner deletes any comment, authors delete their own (soft delete). "Ban author" blocks the address, takes it off the People list, hides all their comments and ends their sessions; unban at `/admin/comments`. A banned address can't be added to People until unbanned.

## Writing assistant

- One `brainstorms` row per conversation: about a post (`post_id`, at most one, opened in the editor's panel) or a free-standing idea (`/admin/ideas`). "Start draft" turns an idea into a draft (its outline as headings plus outline notes) and moves the conversation to it. Messages are AI SDK UI messages (newest 200 kept), the outline is `lib/outline.ts`.
- In a draft the outline lives in the document: each section is a heading, an outline note (`beat`, its `section` attr the section id) and the owner's text. Each finished `update_outline` is written into the editor in place (`applyOutline`, tested): known ids keep their spot and the owner's text, an unknown id falls back to the section with the same heading, a dropped section loses only its note (its text stays). The client sends the outline as read from the draft (`outlineFromDoc`) with every message. Ideas, and posts that are not drafts, show the outline in the panel instead.
- `POST /api/writer/chat` (owner only, `no-store`): the client sends only the new message, the persona, the model and the post as it is on screen; the server holds the conversation and streams the reply (AI SDK v7, `streamText`). Tools: `update_outline` (the whole outline with section ids; saved with the brainstorm, and written into the draft by the client), `search_my_posts` (`findPosts` with the owner as viewer), `name_idea` (ideas only), `propose_edits` (posts with a draft only).
- `propose_edits`: the model quotes text (`find`) and says what it becomes (`replace`), never positions (`lib/edits.ts`, tested). The server checks each against the on-screen draft (`checkEdits`: must match exactly once, change something, not overlap another); problems go back to the model to fix. The editor shows the rest as inline suggestions (`components/editor/proposals.ts`): insertions green, deletions struck through, ✓/✗ per edit, and a bar with Accept all / Reject all. Pending edits follow the text as the owner types; one whose quoted text the owner changed is dropped. Accepting is an ordinary edit (autosaved, undoable). When a batch arrives the client calls `startAgentReviewAction`, which records the edits in an agent version (see Versions); accept/reject/stale go through `decideEditsAction`, and pending edits are re-proposed on reload (`pendingEdits`).
- Personas are prompts in `lib/personas.ts`; switching persona mid-conversation keeps the history.
- Talk mode (`components/writer/use-voice.ts`): listen until a ~2 s pause, send, read the reply aloud, listen again. Recognition and voices are the browser's (Web Speech API; Chrome sends audio to Google) unless `ASSISTANT_STT_URL` / `ASSISTANT_TTS_URL` point at OpenAI-compatible speech servers, which `/api/writer/transcribe` and `/api/writer/speak` proxy. `Permissions-Policy` allows the microphone for this origin only.
- Outline notes in a post are `beat` nodes (see the content contract): drafts only. The renderers drop them, and publish, schedule, a save of a live post and a revision restore onto a live post all refuse while one is left, because their text would reach search.

## Analytics

- `post_views` (one row per post page load: viewer kind, reader's user id, visitor hash, referrer host, engaged ms, read %) and `view_salts` (today's salt only).
- Your own visits (`lib/own-traffic.ts`, `isOwnTraffic`): a visit or MCP request is yours when you are signed in as the owner, the browser has the `bt_own` cookie (set, HttpOnly, for a year, by `/api/views` whenever the owner is seen signed in, so signing out does not make you a stranger), or its IP matches `owner_networks` (a keyed hash of an IP you were seen on signed in within 30 days; never the IP). Such rows get `own = true` in `post_views` / `agent_requests` and are skipped by metrics. Every stats query adds `ownFilter(range, alias)`; `statsRange(days, { includeOwn })` carries the choice, and `?own=1` on `/admin/stats` and `/admin/stats/[id]` turns it on (`OwnToggle`). Cost of the network rule: someone on your home or office network is counted as you. Rows from before this feature are not flagged.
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
    page.tsx                 home: hello, About card, the writing list (search, tag chips, sort, J/K, 1-9)
    writing/[slug]/page.tsx  post page (byline linking to About, project card, cover, series box, then KeepReading before comments: most readers land on a post first); InviteGate when the viewer cannot read it
    writing/[slug]/opengraph-image.tsx  link card; title only for public posts
    writing/[slug]/actions.ts  reader server actions: add/delete comment
    about/ login/
  admin/                     OWNER only. Own layout (no site chrome). Same tokens as the site, denser "backend" styling
    (dash)/                  route group: everything in the sidebar shell (layout.tsx, admin-nav.tsx, ui.tsx building blocks: PageHeader, Panel, StatStrip, ViewsChart, ReferrerList, NewPostButton, table classes; action-button.tsx, local-day.tsx)
      page.tsx               /admin Overview: 30-day stats, chart, top posts, referrers, recent comments, content counts
      posts/                 /admin/posts: post table with status filters and 30-day views
      stats/                 /admin/stats?days=7|30|90 (site) and stats/[id] (one post: chart, referrers, signed-in and invited readers)
      site/                  site copy: greeting, home intro, About card (heading + text), About page, footer line (block editor and one-line fields, saved on Save, live at once; the lines' defaults are SITE_LINES in content/site.ts and the column defaults)
      ideas/                 /admin/ideas: the writing assistant's free-standing ideas (lib/brainstorms.ts)
      people/                People list: add/rename/remove who may sign in and comment
      comments/              moderation: recent comments, delete, ban/unban
      account/               owner change-password, sign out, connected assistants (the owner's account can't be deleted)
    classes.ts               the admin's button and input class strings (client and server components)
    posts/[id]/              editor page (outside the shell, full width): editor-shell.tsx (layout: header, the writing, and a side column under the header with two tabs, Details (the post's publishing settings) and Assistant, closed while writing; publish/schedule) on use-autosave.ts (save chain, unload guard), sections.tsx (the Details tab's sections: publishing, invites, project, series), fields.tsx, history-drawer.tsx (the Versions panel: list, Changes diff / Text, restore)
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
  mcp/public/route.ts        MCP (Streamable HTTP, stateless) with no sign-in: lib/mcp.ts as a signed-out reader (public posts), 600 requests/hour per IP
  mcp/private/route.ts       the same behind OAuth: requireMcpAuth verifies the JWT (resource /mcp/private), checkAgent makes the token's user the viewer
  mcp/route.ts               the old single endpoint: 410 with both new URLs
                             Both endpoints record every JSON-RPC request after responding (lib/agent-requests.ts)
  .well-known/[...path]      OAuth discovery (protected resource metadata for /mcp/private + authorization server metadata), answered by Better Auth
  (site)/oauth/consent/      consent screen for an assistant's OAuth sign-in; actions.ts answers it server-side (posts:write only for the owner, none for banned) and emails the owner when they connect one
  (site)/account/            "Your account", anyone signed in (lib/account.ts): display name, sign-in methods, their comments (read rule applies), connected assistants, sign out, Delete account (confirm <dialog>, delete-account.tsx); account/deleted is where deleting lands
  (site)/privacy/            plain-language privacy policy (linked from the footer and the Google/GitHub OAuth apps); keep it true to what the code stores
  sitemap.ts robots.ts       public posts + static pages; robots disallows /admin, /api, /md/, /mcp (both endpoints), /oauth
  api/media                  POST image upload (owner only)
  api/writer/chat            POST the writing assistant (owner only): streams a reply, tools update the outline or propose text edits (propose_edits)
  api/writer/transcribe, speak   owner-only proxies to the configured speech-to-text / text-to-speech servers
  api/views                  POST view/engagement beacons from components/view-beacon.tsx (lib/views.ts); always 204
  media/[...key]             GET image, gated by mediaAccess()
  not-found.tsx              404
src/proxy.ts                 optimistic /admin cookie check (real checks are in pages/actions). Exception: a signed-out /admin/posts/<id> (an editor link sent by mistake) goes to api/open-post/[id], a 307 to /writing/<slug> when the viewer may read the post (readableSlugById), else /login; a signed-in non-owner on the editor page gets the same hand-off
next.config.ts               security headers incl. a static CSP (why not a nonce: see the comment there and docs/operations.md)
docs/operations.md           runbook: health check, headers, cookie flags, nightly backup and restore
src/instrumentation.ts       on server boot: start metrics (instrumentation.node.ts), run migrations, bootstrap owner
src/instrumentation.node.ts  OpenTelemetry metrics over OTLP, configured only by OTEL_* env; off without an endpoint (docs/operations.md, "Metrics")
src/db/                      schema.ts, index.ts (lazy pool), migrate.ts, ensure-owner.ts
drizzle/                     generated SQL migrations (committed; applied on boot)
src/lib/
  access.ts                  canReadPost() + isLive(): THE read rule (scheduled posts included, injectable clock). Tested in access.test.ts
  posts.ts                   all post queries/mutations (public + admin); `readable()` is the SQL form of the read rule
  comments.ts                list/add/delete comments (read rule via readablePost, plus commentVisibleTo for hidden ones), bans, moderation queries
  groups.ts                  groups of emails and who may see a hidden comment (owner only). Tested in groups.test.ts
  site-content.ts            the one-row `site_content` table: site copy for home/About; images in it are public (mediaAccess)
  account.ts                 a reader's own account: overview, rename, deleteAccount (owner refused; cascades; views anonymised; bans/People/invites kept), isFreshSignIn. Tested in account.test.ts
  people.ts                  People list: isPerson, maySignIn (who may get an emailed sign-in link), isBanned, owner CRUD, and which account is a person (same email, else `people.user_id` attached by hand on /admin/people: attachPersonToUser, listUnattachedUsers). Tested in comments-revisions.test.ts
  sign-in-links.ts           mayRequestSignInLink: maySignIn plus the caps that bound how many sign-in emails we pay for
  revisions.ts               numbered human/agent versions (recordVersion, startAgentReview, decideEdits, pendingEdits, markPublished), restore, prune to 100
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
  mcp.ts                     MCP server: search_posts / list_posts / get_post, and search / fetch (OpenAI's shape) for everyone
                             (/mcp/public: viewer null; /mcp/private: the token's user);
                             list_drafts / get_draft / create_draft / update_draft / set_draft_visibility / publish_draft and
                             list_tags / add_tags / remove_tags / rename_tag for the owner's token with posts:write
  agents.ts                  pure builders: post Markdown, llms.txt, llms-full.txt, JSON Feed, MCP summaries, shared query params
  agents.test.ts             DB integration test: search/since/tag vs the read rule, changed_at, the review gate, reader tokens, /mcp/public, request recording
  agent-requests.ts          MCP analytics: recordAgentRequest (one agent_requests row per request, owner skipped, daily visitor hash), owner stats queries
  agent-clients.ts           pure: parse a JSON-RPC body (method, tool, clientInfo from initialize or 2026 _meta), name the assistant (CLIENT_LABELS). Tested
  agent-install.ts           pure: per-client install commands and one-click links for the home page's "Plug it in" dialog. Tested
  brainstorms.ts             the writing assistant's conversations and outlines (owner only), start a draft from an idea
  outline.ts                 pure: outline type/schema, outline -> heading + beat blocks, partial (streaming) outlines. Tested in outline.test.ts
  edits.ts                   pure: the assistant's proposed edits (quoted find/replace): check against the draft, locate in a ProseMirror doc, word diff -> ops. Tested in edits.test.ts
  personas.ts                pure: the assistant's personas (labels, prompts)
  writer-models.ts           where models and speech come from (env, below); writerConfig() is what the panel may know
  email.ts                   Resend sender + email templates
  storage.ts                 S3-compatible bucket (Railway bucket `blog-media`)
  image-size.ts              pure width/height reader for uploaded images (PNG, JPEG, GIF, WebP, AVIF), tested
  slug.ts                    pure slug/tag helpers (server and client)
  paginate.ts                pure: PAGE_SIZE, parsePage(?page=), paginate() for the writing list. Tested in paginate.test.ts
  related.ts                 pure: relatedPosts() for "Keep reading" (shared tags, then newest; skips the post and its series parts). Tested in related.test.ts
  metrics.ts                 the app's OpenTelemetry counters (appMetrics()): views, reading time, comments, sign-in links, assistant turns/tokens
  own-traffic.ts             which visits are the owner's (account, bt_own cookie, remembered network hashes). Tested in views.test.ts
  views.ts                   post analytics: recordView (read rule, bot filter, owner flag, daily-salted visitor hash), recordEngagement. Tested in views.test.ts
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
infra/llm-bridge/            private Railway service (Go, tsnet): web -> tailnet LLM gateway, chat completions only
scripts/                     seed-owner.ts, seed-dev.ts, deploy-railway.sh (CI: redeploy :prod on Railway and wait)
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
`.env.local` (gitignored) holds local secrets. Uploads in dev need `S3_*` set (for example the Railway bucket's credentials with `S3_KEY_PREFIX=dev/`). Without `RESEND_API_KEY` emails are logged to the server console instead of sent.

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

**Railway**: project `blog` (id `f19ba4f7-0457-4093-b1ed-1c46ac5b5ce3`), environment `production`, service `web` (source image `ghcr.io/samchristensen/bigtuna:prod`, public package so no registry credentials; health check `/healthz` with a 300 s timeout; `PORT=8080`). The CLI's `railway environment edit ... source.image` silently does nothing; change the service with the GraphQL `serviceInstanceUpdate` (`railway api`). Set variables with `railway variable set --service web --skip-deploys KEY=value` (`--stdin` for secrets). Also in the project: `llm-bridge` (private, no domain: the writing assistant's route to the LLM gateway on the owner's tailnet; image `ghcr.io/samchristensen/blog-llm-bridge`, built from `infra/llm-bridge` by `.github/workflows/llm-bridge.yml` on `llm-bridge-v*` tags; see `infra/llm-bridge/README.md`), `Postgres` (Postgres 18 on a volume, private network only) and the bucket `blog-media` (region `iad`). `web`'s `DATABASE_URL` and `S3_*` are references (`${{Postgres.DATABASE_URL}}`, `${{blog-media.ENDPOINT}}` and so on), so rotating a credential needs no change on `web`. Domains: `blog.bigtuna.dev` (custom; `bigtuna.dev` itself is kept for other things) and `web-production-6fa0538c.up.railway.app`. See `docs/operations.md`.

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
| `EMAIL_LIMIT_HOUR`, `EMAIL_LIMIT_DAY`, `EMAIL_LIMIT_MONTH` | optional site-wide caps on sent email (defaults 30 / 90 / 2500) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in (Google Cloud OAuth client; redirect URIs `https://blog.bigtuna.dev/api/auth/callback/google` and, for dev, `http://localhost:3100/api/auth/callback/google`) |
| `ASSISTANT_URL`, `ASSISTANT_KEY`, `ASSISTANT_MODELS`, `ASSISTANT_NAME` | the writing assistant's one model provider, any OpenAI-compatible host; switch provider by changing these. `ASSISTANT_URL` is required (no URL: the assistant is off). OpenCode Console: `ASSISTANT_URL=https://opencode.ai/inference/openai/v1` and `ASSISTANT_KEY` (pay-as-you-go key, `oc_sk_…`); without `ASSISTANT_MODELS` it gets a default list. Any other host (Ollama `http://localhost:11434/v1`, OpenRouter, Groq, …) needs `ASSISTANT_MODELS`; the key is optional for a local server. `ASSISTANT_MODELS` is comma-separated, first is the default. `ASSISTANT_NAME` labels the model menu (default: OpenCode, or the URL's host). Production: the tailnet LLM gateway through the private `llm-bridge` service (`ASSISTANT_URL=http://llm-bridge.railway.internal:8080/v1`, `ASSISTANT_KEY=${{llm-bridge.BRIDGE_TOKEN}}`, `ASSISTANT_MODELS=claude-haiku-5-5`, `ASSISTANT_NAME=Tailnet`); see `infra/llm-bridge/README.md`. A server on the owner's laptop is reachable from `next dev` only |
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
- **Agents.** `/mcp/public` has no token and reads as `viewer = null`; `/mcp/private` needs an OAuth token and its user is the viewer, so the one read rule applies unchanged on both. Both record each request (`agent_requests`: endpoint, assistant label and self-reported name/version, method, tool, user on private, daily visitor hash) after the response; the owner is never recorded; shown at `/admin/stats` ("Assistants"). A new MCP tool goes in `MCP_TOOL_NAMES` (metrics label only those) and, for a new client worth naming, `KNOWN_CLIENTS` in agent-clients.ts. Drafting tools exist only for the owner with `posts:write`, and change drafts only (`status = 'draft'`: text, visibility), never live text. The one exception is tagging (`add_tags`, `remove_tags`, `rename_tag`), allowed on live posts too; it clears `reviewed_version` because tags do not move `version`, and deletes tags no post uses any more.
- **Versions** (`post_revisions`, `lib/revisions.ts`; one open version, the latest, per post). A version has an author, `human` (the owner typing) or `agent` (the assistant's edits, or an MCP edit), and a per-post `number`. `recordVersion(tx, ...)` runs inside the writing transaction: same author and not published → update the open version in place; otherwise a new one; same text as the open version → nothing (tags, slug, visibility never make versions). Assistant proposals open an agent version holding the `edits` (pending/accepted/rejected/stale); a second proposal before the owner types appends to it; accepting saves with `author: "agent"` (in place); the next typing starts a new human version. Restore always starts a new human version; publish/schedule set `published_at` on the open version, which then freezes (the next save starts a new version); unpublish records nothing. Legacy rows (before versions: autosave, publish, …) are human snapshots with their old reason and are never updated in place (`OPEN_REASONS`); migration 0013 numbered them and marked publish/schedule rows published. Opening the editor (`markReviewedAction`) calls `recordBaseline`: when no open version holds the current text (none yet, or only a differing legacy row), it is kept as a frozen "baseline" version first, so the first save never loses where the post started. `version-diff.ts` (pure, tested) diffs two versions line by line (text blocks, atoms as placeholders, beats skipped) with a word diff inside changed lines.
- **Editor JSON is plain before it leaves the editor.** ProseMirror builds `attrs` as null-prototype objects and a server action call silently drops those, so `PostEditor` hands out `JSON.parse(JSON.stringify(getJSON()))`. Anything else that sends `editor.getJSON()` to a server action must do the same.
- **Server actions** follow `src/app/admin/actions.ts`: zod-validate input, `assertOwner()`, return `ActionResult` (`{ ok: true, ... } | { ok: false, error }`, `src/lib/action-result.ts`), never throw user-facing errors. Client components wrap every call in `callAction(...)` so a network failure or a stale action after a deploy shows an error instead of leaving a spinner stuck. Owner checks go through `isOwnerEmail` (`src/lib/owner.ts`) or `viewer.isOwner`.
- **Owner-only code enforces the owner itself.** Server actions go through `guarded()` (`assertOwner`); route handlers and admin pages check `isOwner` / `requireOwner`; and the owner-only library functions (`groups.ts`, the owner halves of `people.ts` and `comments.ts`, the stats queries in `views.ts` and `agent-requests.ts`) call `assertOwner()` first, so a caller that forgets cannot expose or change anything. Exception: `posts.ts` and `revisions.ts` are also called by the MCP agent path with an OAuth token and no session, so their callers (actions, pages, `lib/mcp.ts`) check. `owner-only.test.ts` fails if an action, owner route or admin page lacks a check; tests fake the session with `test-session.ts`.
- **Style rules in this repo**: no `ReturnType<typeof fn>` in exported types (name the type where it is owned); no one-line wrapper functions with a single call site; static imports unless the module truly is runtime-selected (document why in a comment).
- **Metrics never name a post or a person.** The metrics backend is outside the read rule. Labels on `appMetrics()` counters and on request metrics are low-cardinality enums and route patterns (`/writing/[slug]`), never a path, slug, title, id, email or model prompt. Traces are not exported for the same reason (their URLs carry slugs). Where it sends is configuration only (`OTEL_*`); no backend is named in code.
- **No fake content in production.** Sample posts exist only via `db:seed:dev`.
- **CSP.** `next.config.ts` sends a static Content-Security-Policy. Anything that loads from a new origin (scripts, frames, fetches) must be added there or it is blocked in production; `next dev` is looser, so check a production build.
- **CDN.** None today, but responses are written for one that keys on URL only (cookies ignored). A response that differs per viewer MUST send `Cache-Control: private` or `no-store`; images, fonts, CSS/JS and XML without a header would be cached anyway. HTML is never cached. See `docs/operations.md` ("CDN").
- **Design**: use tokens from `globals.css` (`bg-bg text-fg text-muted border-border bg-surface text-accent bg-accent-soft`). Everything must work in light and dark. Hide keyboard hints on touch (`max-sm:hidden pointer-coarse:hidden`).
- **Commits**: small, conventional (`feat:`, `fix:`, `ci:`), never include `.env*`.

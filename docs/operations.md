# Operations

Runbook for the production site (Railway project `blog`: service `web` deployed by `.github/workflows/deploy.yml`, service `Postgres`, bucket `blog-media`, private service `llm-bridge`: see `infra/llm-bridge/README.md`). Never paste secret values into a terminal you share, a ticket, or this file: every command below keeps them in shell variables.

## Health check

`GET /healthz` runs `select 1` against Postgres.

| Result | Status | Body |
|---|---|---|
| Database reachable | `200` | `ok` |
| Database unreachable | `503` | `database unavailable` (the error goes to the server log) |

Always `Cache-Control: no-store`. It is outside the `/admin` proxy matcher, so no session cookie is needed.

```bash
curl -i https://blog.bigtuna.dev/healthz
```

Railway's health check on `web` uses it (path `/healthz`, 300 s timeout): the old deployment keeps serving until the new one answers `200`, so a deploy that cannot reach the database never takes traffic. The timeout leaves room for the migrations that run on boot.

## Metrics

The app pushes OpenTelemetry metrics over OTLP/HTTP every 60 s (`src/instrumentation.node.ts`). Where they go is configuration only, with the standard OpenTelemetry variables; without `OTEL_EXPORTER_OTLP_ENDPOINT` (or `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`) nothing starts.

| Variable | Value here |
|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | base URL of any OTLP/HTTP collector or vendor (`/v1/metrics` is appended); unset: no telemetry. None is configured today |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` (default) or `http/json`; gRPC is not supported |
| `OTEL_RESOURCE_ATTRIBUTES` | `deployment.environment.name=production` in production, `=development` in `.env.local`. Unset, it follows `NODE_ENV` (a local `next start` would count as production, so set it) |
| `OTEL_SERVICE_NAME` | optional, default `bigtuna` |
| `OTEL_EXPORTER_OTLP_HEADERS` | optional, for a backend that wants a key (`authorization=Bearer ...`) |
| `OTEL_METRIC_EXPORT_INTERVAL` | optional, ms (default 60000) |
| `OTEL_LOG_LEVEL` | optional: `error` or `debug` prints export failures/payloads; export errors are otherwise silent |
| `OTEL_SDK_DISABLED=true` | turns it all off |

**What is sent.** Every series carries the resource attributes (`service.name`, `service.instance.id`, `deployment.environment.name`); filter on `deployment.environment.name` to see production only. (If the collector exports to Prometheus, resource attributes land on `target_info` unless it copies them onto each series, e.g. `resource_to_telemetry_conversion` in the collector's Prometheus exporter, or `promote_resource_attributes`.)

| Metric | Labels | What |
|---|---|---|
| `http.server.request.duration` (s, histogram) | `http.request.method`, `http.response.status_code`, `http.route` (pattern, e.g. `/writing/[slug]`; `(unmatched)` when Next names none), `next.rsc` | every request Next handles, from its request span. Requests that `proxy.ts` redirects (`/admin` without a session) are not counted |
| `blog.post.views` | `viewer` (anonymous, reader), `visibility` (public, private) | post views recorded (same rules as the stats pages: no owner, bots, or duplicates) |
| `blog.post.views.ignored` | `reason` (owner, bot, unreadable, rate_limited) | view beacons not recorded |
| `blog.post.reading_time` (s) | | reading time reported by readers' engage beacons |
| `blog.comments` | `viewer` (owner, reader) | comments posted |
| `blog.sign_in.links` | `outcome` (sent, refused) | emailed sign-in links asked for |
| `blog.writer.turns` | `persona` | writing-assistant replies finished |
| `blog.writer.tokens` | `model`, `type` (input, output) | model tokens the assistant used |
| `nodejs.eventloop.*`, `v8js.*` | | Node runtime: event-loop delay and utilization, GC, heap |

No label ever names a post or a person (see `docs/development.md`, "Metrics never name a post or a person"). Traces are not exported.

Check delivery: start the app with `OTEL_LOG_LEVEL=debug OTEL_METRIC_EXPORT_INTERVAL=5000`; every 5 s it logs `items to be sent`, and a failed export logs an error. Then look for `blog_post_views_total` (Prometheus naming) in the metrics backend.

## Security headers

Set for every path in `next.config.ts` (`headers()`), so they also cover route handlers (`/feed.xml`, `/healthz`, `/media/...`), static files, and the `/admin` -> `/login` proxy redirect.

| Header | Value |
|---|---|
| `Content-Security-Policy` | see below |
| `X-Frame-Options` | `DENY` (legacy twin of `frame-ancestors 'none'`) |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` (production builds only; browsers ignore it over plain http) |

`X-Powered-By` is turned off.

Production CSP:

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';
img-src 'self' https://i.ytimg.com data: blob:; font-src 'self'; connect-src 'self';
frame-src https://www.youtube-nocookie.com; object-src 'none'; base-uri 'self';
form-action 'self'; frame-ancestors 'none'
```

`next dev` adds `'unsafe-eval'` to `script-src` (React's dev error stacks) and `ws: wss:` to `connect-src` (HMR). `headers()` is evaluated by `next build`, so a production image never carries the dev values.

**Why a static CSP and not a nonce.** The app uses `cacheComponents`: every page is a prerendered static shell plus streamed dynamic parts. A nonce must be fresh per request, but the shell's inline scripts (the React Server Components payload and next-themes' no-flash script) are written at build time and cannot carry it; the Next docs list nonces as incompatible with partial prerendering. Hashes fail for the same reason (the inline payload differs per page and per request). The alternative, rendering every page dynamically, would give up the static shells.

**Tradeoff.** `script-src 'unsafe-inline'` means the CSP does not stop an inline script that an attacker manages to inject. It still blocks scripts, frames, plugins and `fetch`/XHR from other origins, framing of the site, `<base>` hijacking, and form posts to other sites. The injection surface is small: post bodies are Tiptap JSON rendered through React (no raw HTML), comments are plain text, images are same-origin `/media` uploads (plus YouTube's thumbnail host for the click-to-play embed), and links are limited to relative, `http(s):` and `mailto:` (no `javascript:`).

**`upgrade-insecure-requests` is deliberately absent.** Every subresource the site loads is relative or `https:`, HSTS covers the origin, and `img-src`/`frame-src` already refuse plain `http:`. The directive also breaks a local production run over `http://localhost` (WebKit upgrades the asset requests to https and they fail).

**Allowing something new.** Add the origin to the one directive that needs it in `next.config.ts` (for example a new embed provider goes in `frame-src`, never `default-src`), rebuild, and check the browser console for `Refused to ...` / `securitypolicyviolation` messages on the affected page.

Check the live headers:

```bash
for p in / /writing /admin /healthz /feed.xml; do echo "== $p"; curl -sI "https://blog.bigtuna.dev$p" | grep -iE 'content-security|x-frame|x-content|referrer|permissions|strict-transport|location'; done
```

## CDN

No CDN is configured now. The headers below are written for one, so keep them if you add one (Cloudflare, say): an edge that keys on URL only (cookies ignored) would otherwise share personal pages. Set it to **never cache HTML**.

Every page is personal (header account menu, private posts, comments) and must never be shared: HTML is `never` in the CDN settings on top of Next sending `private, no-store` for every page. What the edge does cache is decided by our `Cache-Control` (plus image/font/CSS/JS/XML content types, which it caches with the default TTL when no header says otherwise):

| Response | Cache-Control | At the edge |
|---|---|---|
| `/_next/static/*` | `public, max-age=31536000, immutable` | 1 year (hashed names) |
| `/media/...` of a public live post or the site copy | `public, max-age=31536000, s-maxage=3600, immutable` | 1 hour |
| `/media/...` of anything else, and its 404 | `private, no-store` / plain-text 404 | never |
| `/feed.xml` | `public, max-age=60` | 60 s |
| `/writing/<slug>/opengraph-image` | `public, max-age=60` | 60 s |
| HTML, `/api/*`, `/healthz`, POSTs | `private, no-store` / `no-store` / not GET | never |

Any new response that is not identical for every viewer MUST send `private` or `no-store`, especially images (an `image/*` response without a header is cached for the default TTL).

**Unpublishing, deleting, or making a post private** takes its page down at once (HTML is never cached). Copies at the edge expire on their own: the feed entry and link-preview card (title, description) within 60 s, its images (UUID URLs, known only to people who saw the post) within an hour. To drop them at once, purge the CDN's cache. Out of reach of any purge: feed readers' and social sites' own copies, search engines, and images already in a reader's browser cache.

Check: `curl -sI https://blog.bigtuna.dev/<path> | grep -iE 'x-cache|age|cache-control'` (`HIT`, `MISS`, `STALE`, or `DYNAMIC` = reached the app and not stored). Cache hits never reach the app, so server logs undercount traffic; post analytics are unaffected (client beacons to `/api/views`).

## Auth cookies

Better Auth decides the cookie flags from `BETTER_AUTH_URL` (`src/lib/auth.ts` sets no cookie options). With `https://blog.bigtuna.dev` the session cookie is

```
__Secure-better-auth.session_token=...; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax
```

(verified against a production build started with `BETTER_AUTH_URL=https://blog.bigtuna.dev`). Over `http://localhost` the name loses the `__Secure-` prefix and the `Secure` flag; nothing else changes. `SameSite=Lax` is right here: magic-link sign-in arrives as a top-level GET navigation from the mail client.

## Owner password

Change it at `/admin/account`. Doing so signs out every other session. `OWNER_PASSWORD_HASH` only bootstraps the owner on first boot when the account is missing; it is not read again, so it does not need updating.

## Agent access (MCP and OAuth)

The site is an OAuth 2.1 authorization server for MCP clients (`src/lib/auth.ts`: `jwt`, `mcp` and `cimd` plugins) and serves MCP at `/mcp/private` (OAuth) and `/mcp/public` (no sign-in, public posts only, 600 requests/hour per IP). `/mcp` itself answers 410 with both URLs; tokens issued for the old `/mcp` resource no longer verify, so an assistant connected before the split signs in again at `/mcp/private`.

- **Signing keys.** Access tokens are JWTs signed with a key the `jwt` plugin creates on first use and stores in the `jwks` table (private key included, encrypted with `BETTER_AUTH_SECRET`). Dumps contain it. Rotating `BETTER_AUTH_SECRET` makes the stored key unreadable: delete the `jwks` rows at the same time, and every assistant has to connect again.
- **Clients register themselves** (Client ID Metadata Documents, or open dynamic registration at `/api/auth/oauth2/register`), so `oauth_client` collects rows from anyone who starts a sign-in. They can do nothing without a person's consent at `/oauth/consent`.
- **Cutting an assistant off.** Anyone signed in disconnects their assistants at `/account` (the owner at `/admin/account`). That deletes the approval and every token issued to the app; `/mcp/private` checks for the approval on every call (`checkAgent` in `src/lib/mcp.ts`), so the cut-off is immediate even though access tokens are signed JWTs valid for an hour. Banning someone (`/admin/comments`) disconnects all their assistants, and `/mcp/private` and the consent page refuse banned accounts.
- **Connection emails.** When the owner approves an assistant, an email goes to the owner (`answerConsentAction`), so a connection they did not make stands out. Readers' connections send nothing.
- **Discovery URLs**, for checking a deploy: `/.well-known/oauth-protected-resource/mcp/private` (resource metadata) and `/.well-known/oauth-authorization-server/api/auth` (authorization server metadata). `POST /mcp/private` without a token must answer 401 with a `WWW-Authenticate: Bearer resource_metadata=...` header. `POST /mcp/public` with an `initialize` body must answer 200.
- **Who is using it.** `/admin/stats` → Assistants: agents per day, tool calls, by assistant. The metric `blog.agent.requests` (labels `endpoint`, `client`, `method`, `tool`) carries the same counts to the OTLP backend.

## Postgres backups

Postgres 18 is the Railway service `Postgres` (`ghcr.io/railwayapp-templates/postgres-ssl:18`) on a Railway volume, reachable only on the private network: `web`'s `DATABASE_URL` is the reference `${{Postgres.DATABASE_URL}}` (host `postgres.railway.internal`) and there is no public TCP proxy. Media files live in the bucket `blog-media` and are **not** part of any Postgres backup or restore.

- **Volume backups**: the `Postgres` service's Backups tab in the Railway dashboard (manual or scheduled snapshots of the volume; availability depends on the plan). Restoring one replaces the volume.
- **`pg_dump` as an offsite copy** (before a risky migration, or on a schedule you run yourself). Needs `pg_dump`/`pg_restore` 18 or newer. The database has no public endpoint, so open a tunnel first.

Terminal 1 (holds the tunnel open; it prints connection details, so not in a recorded or shared terminal):

```bash
railway connect Postgres --tunnel-only --port 6543
```

Terminal 2:

```bash
# DATABASE_URL with its private host swapped for the tunnel. Never echo it.
DB_URL="$(railway variables --service Postgres --json | jq -r .DATABASE_URL | sed -E 's#@[^/]+/#@localhost:6543/#')"
mkdir -p ~/bigtuna-backups
pg_dump "$DB_URL" --format=custom --no-owner --file ~/bigtuna-backups/bigtuna-$(date -u +%Y%m%d-%H%M%S).dump
pg_restore --list ~/bigtuna-backups/bigtuna-*.dump | head   # sanity check: the archive is readable
```

The dump holds user emails, sessions, the owner's password hash and the JWT signing key (encrypted with `BETTER_AUTH_SECRET`): keep it outside the repo, on encrypted storage, and delete old ones.

- **Media copy:** the bucket speaks S3. With its credentials in shell variables (`railway bucket credentials --bucket blog-media --json`, never printed), `aws s3 sync --endpoint-url https://t3.storageapi.dev s3://<bucketName> <dir>` or `rclone` copies it. Railway does not back buckets up.

### Restore drill (now and then)

Restore into a scratch database on the local Docker Postgres (`pnpm services:up`), never into the dev database:

```bash
LOCAL="postgres://postgres:dev@localhost:5433"   # docker-compose.yml credentials
psql "$LOCAL/postgres" -c 'create database restore_drill'
pg_restore --dbname "$LOCAL/restore_drill" --no-owner --exit-on-error ~/bigtuna-backups/bigtuna-<stamp>.dump
psql "$LOCAL/restore_drill" -c 'select relname, n_live_tup from pg_stat_user_tables order by 2 desc'
psql "$LOCAL/postgres" -c 'drop database restore_drill'
```

Compare the row counts with production. Note how long the restore took and how old the dump was.

### Restore a dump into production (last resort)

This replaces live data. Prefer a Railway volume backup if one is recent enough.

1. Take a fresh dump first (above), so the current state can be recovered.
2. Stop the app so nothing writes.
3. ```bash
   pg_restore --dbname "$DB_URL" --clean --if-exists --no-owner --single-transaction --exit-on-error ~/bigtuna-backups/bigtuna-<stamp>.dump
   ```
   `$DB_URL` through the tunnel, as above. `--single-transaction` makes it all-or-nothing.
4. Start the app. Migrations newer than the dump run on boot. Check `curl https://blog.bigtuna.dev/healthz` and the admin post list.

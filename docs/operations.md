# Operations

Runbook for the production site (Railway project `bigtuna`, environment `production`, services `web` and `Postgres`, bucket `bigtuna-media`). Never paste secret values into a terminal you share, a ticket, or this file: every command below keeps them in shell variables.

## Health check

`GET /healthz` runs `select 1` against Postgres.

| Result | Status | Body |
|---|---|---|
| Database reachable | `200` | `ok` |
| Database unreachable | `503` | `database unavailable` (the error goes to the server log) |

Always `Cache-Control: no-store`. It is outside the `/admin` proxy matcher, so no session cookie is needed.

```bash
curl -i https://bigtuna.dev/healthz
```

**Railway health check:** `web` has Healthcheck Path `/healthz` with a 300 s timeout (set 2026-12-02), so Railway keeps the old deployment serving until the new one answers `200`; a deploy that cannot reach the database never takes traffic. The timeout leaves room for the migrations that run on boot. Railway calls it from `healthcheck.railway.app` on `$PORT`; nothing in the app filters on host. Check the current value with:

```bash
railway api 'query { project(id: "b6e8c70b-4f54-46d3-8874-e5be20031f08") { services { edges { node { name serviceInstances { edges { node { healthcheckPath } } } } } } } }'
```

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
for p in / /writing /admin /healthz /feed.xml; do echo "== $p"; curl -sI "https://bigtuna.dev$p" | grep -iE 'content-security|x-frame|x-content|referrer|permissions|strict-transport|location'; done
```

## CDN

Railway's CDN is on for `web` (Settings → Edge; `railway cdn status --service web`). Settings: **HTML caching `never`**, default TTL 2h, honor `stale-while-revalidate`, purge HTML on deploy.

```bash
railway cdn enable --service web
railway cdn update --service web --html-caching never
```

The edge caches by URL; cookies are not part of the key. So every page is personal (header account menu, private posts, comments) and must never be shared: HTML is `never` in the CDN settings on top of Next sending `private, no-store` for every page. What the edge does cache is decided by our `Cache-Control` (plus image/font/CSS/JS/XML content types, which it caches with the default TTL when no header says otherwise):

| Response | Cache-Control | At the edge |
|---|---|---|
| `/_next/static/*` | `public, max-age=31536000, immutable` | 1 year (hashed names) |
| `/media/...` of a public live post or the site copy | `public, max-age=31536000, s-maxage=3600, immutable` | 1 hour |
| `/media/...` of anything else, and its 404 | `private, no-store` / plain-text 404 | never |
| `/feed.xml` | `public, max-age=60` | 60 s |
| `/writing/<slug>/opengraph-image` | `public, max-age=60` | 60 s |
| HTML, `/api/*`, `/healthz`, POSTs | `private, no-store` / `no-store` / not GET | never |

Any new response that is not identical for every viewer MUST send `private` or `no-store`, especially images (an `image/*` response without a header is cached for the default TTL).

**Unpublishing, deleting, or making a post private** takes its page down at once (HTML is never cached). Copies at the edge expire on their own: the feed entry and link-preview card (title, description) within 60 s, its images (UUID URLs, known only to people who saw the post) within an hour. To drop them at once: `railway cdn purge all --service web`. There is no per-URL purge. Out of reach of any purge: feed readers' and social sites' own copies, search engines, and images already in a reader's browser cache.

Check: `curl -sI https://bigtuna.dev/<path> | grep -iE 'x-cache|age|cache-control'` (`HIT`, `MISS`, `STALE`, or `DYNAMIC` = reached the app and not stored). Cache hits never reach the app, so Railway's request logs undercount traffic; post analytics are unaffected (client beacons to `/api/views`).

## Auth cookies

Better Auth decides the cookie flags from `BETTER_AUTH_URL` (`src/lib/auth.ts` sets no cookie options). With `https://bigtuna.dev` the session cookie is

```
__Secure-better-auth.session_token=...; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax
```

(verified against a production build started with `BETTER_AUTH_URL=https://bigtuna.dev`). Over `http://localhost` the name loses the `__Secure-` prefix and the `Secure` flag; nothing else changes. `SameSite=Lax` is right here: magic-link sign-in arrives as a top-level GET navigation from the mail client.

## Owner password

Change it at `/admin/account`. Doing so signs out every other session. `OWNER_PASSWORD_HASH` only bootstraps the owner on first boot when the account is missing; it is not read again, so it does not need updating.

## Agent access (MCP and OAuth)

The site is an OAuth 2.1 authorization server for MCP clients (`src/lib/auth.ts`: `jwt`, `mcp` and `cimd` plugins) and serves MCP at `/mcp`.

- **Signing keys.** Access tokens are JWTs signed with a key the `jwt` plugin creates on first use and stores in the `jwks` table (private key included, encrypted with `BETTER_AUTH_SECRET`). Nightly backups contain it. Rotating `BETTER_AUTH_SECRET` makes the stored key unreadable: delete the `jwks` rows at the same time, and every assistant has to connect again.
- **Clients register themselves** (Client ID Metadata Documents, or open dynamic registration at `/api/auth/oauth2/register`), so `oauth_client` collects rows from anyone who starts a sign-in. They can do nothing without a person's consent at `/oauth/consent`.
- **Cutting an assistant off.** Anyone signed in disconnects their assistants at `/account` (the owner at `/admin/account`). That deletes the approval and every token issued to the app; `/mcp` checks for the approval on every call (`checkAgent` in `src/lib/mcp.ts`), so the cut-off is immediate even though access tokens are signed JWTs valid for an hour. Banning someone (`/admin/comments`) disconnects all their assistants, and `/mcp` and the consent page refuse banned accounts.
- **Connection emails.** When the owner approves an assistant, an email goes to the owner (`answerConsentAction`), so a connection they did not make stands out. Readers' connections send nothing.
- **Discovery URLs**, for checking a deploy: `/.well-known/oauth-protected-resource/mcp` (resource metadata) and `/.well-known/oauth-authorization-server/api/auth` (authorization server metadata). `POST /mcp` without a token must answer 401 with a `WWW-Authenticate: Bearer resource_metadata=...` header.

## Postgres backups

Postgres 18 (`ghcr.io/railwayapp-templates/postgres-ssl:18`) on a Railway volume, reachable only on the private network: `DATABASE_URL` points at `postgres.railway.internal` and there is no public TCP proxy (`DATABASE_PUBLIC_URL` does not exist). Media files live in the `bigtuna-media` bucket and are **not** part of any Postgres backup.

### Nightly backup (in place since 2026-12-02)

The cron service `backup` runs `scripts/backup.sh` every night at 09:00 UTC, inside the private network (image `postgres:18-alpine`; pg_dump must be at least the server's major version). It keeps **only the most recent** backup of each store, in the bucket `bigtuna-backups` (owner decision):

| Object | What |
|---|---|
| `postgres/bigtuna.dump` | `pg_dump --format=custom` of production. Written to a temp file and checked with `pg_restore --list` before it replaces the previous dump, so a failed run never overwrites the last good backup. |
| `media/...` | `rclone sync` mirror of `bigtuna-media` (keys under `dev/`, which local development writes to, are skipped). Deleted images disappear from the mirror the next night. |

- Change the job: edit `scripts/backup.sh`, then run `scripts/setup-backup.sh` (it copies the script into the service's start command, sets the schedule and the variable references; idempotent). `scripts/setup-backup.sh --run-now` runs it once immediately.
- Check the last run: `railway logs --service backup` ends with `backup finished <time>`; a failed run exits non-zero and shows as a failed deployment in the dashboard.
- Variables on `backup` are references only (`${{Postgres.DATABASE_URL}}`, `${{web.S3_*}}`, `${{bigtuna-backups.*}}`), so rotating a credential needs no change here.
- Limits: one copy, in the same Railway project. It does not protect against losing the project or against a problem noticed more than a day later. Railway's own volume snapshots and point-in-time recovery are deliberately not used (owner decision, 2026-12-02).

### Restore from the nightly backup

Download the dump (credentials stay in shell variables):

```bash
creds=$(railway bucket credentials --bucket bigtuna-backups --json)
export AWS_ACCESS_KEY_ID=$(jq -r .accessKeyId <<<"$creds") AWS_SECRET_ACCESS_KEY=$(jq -r .secretAccessKey <<<"$creds")
aws s3 cp --endpoint-url "$(jq -r .endpoint <<<"$creds")" "s3://$(jq -r .bucketName <<<"$creds")/postgres/bigtuna.dump" ~/bigtuna-backups/bigtuna-latest.dump
unset creds AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
```

Then follow "Restore drill" to check it, and "Restore a dump into production" to use it. Media: copy `media/<key>` back to `<key>` in `bigtuna-media` (e.g. `rclone copy` between the two buckets with each bucket's credentials).

Drill done 2026-12-02: the first nightly dump restored into a scratch Postgres 18 with `pg_restore --no-owner --no-acl` and showed the expected rows (4 migrations applied).

### Manual dump (offsite copy, before risky migrations)

Needs `pg_dump`/`pg_restore` 18 or newer locally (`brew install libpq` or `postgresql@18`). The database has no public endpoint, so open an SSH tunnel first.

Terminal 1 (holds the tunnel open; it prints the connection details, so don't run it in a recorded or shared terminal):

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
unset DB_URL
```

The dump holds user emails, sessions and the owner's password hash: keep it outside the repo, on encrypted storage, and delete old ones.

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

This replaces live data.

1. Take a fresh dump first (above), so the current state can be recovered.
2. Stop writes: in the dashboard, remove the active deployment of `web` (or `railway down --service web`).
3. With the tunnel open and `DB_URL` set as above:
   ```bash
   pg_restore --dbname "$DB_URL" --clean --if-exists --no-owner --single-transaction --exit-on-error ~/bigtuna-backups/bigtuna-<stamp>.dump
   ```
   `--single-transaction` makes it all-or-nothing.
4. Redeploy `web` (re-run the last CI deploy or `railway service redeploy --service web`). Migrations newer than the dump run on boot. Check `curl https://bigtuna.dev/healthz` and the admin post list.

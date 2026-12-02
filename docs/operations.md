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

**Railway health check (not configured yet).** With a healthcheck path set, Railway keeps the old deployment serving until the new one answers `200`, so a deploy that cannot reach the database never takes traffic. To turn it on: service `web` -> Settings -> Deploy -> Healthcheck Path = `/healthz` (the default 300 s timeout leaves room for the migrations that run on boot). Railway calls it from `healthcheck.railway.app` on `$PORT`; nothing in the app filters on host. Check the current value with:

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
img-src 'self' https: data: blob:; font-src 'self'; connect-src 'self';
frame-src https://www.youtube-nocookie.com; object-src 'none'; base-uri 'self';
form-action 'self'; frame-ancestors 'none'
```

`next dev` adds `'unsafe-eval'` to `script-src` (React's dev error stacks) and `ws: wss:` to `connect-src` (HMR). `headers()` is evaluated by `next build`, so a production image never carries the dev values.

**Why a static CSP and not a nonce.** The app uses `cacheComponents`: every page is a prerendered static shell plus streamed dynamic parts. A nonce must be fresh per request, but the shell's inline scripts (the React Server Components payload and next-themes' no-flash script) are written at build time and cannot carry it; the Next docs list nonces as incompatible with partial prerendering. Hashes fail for the same reason (the inline payload differs per page and per request). The alternative, rendering every page dynamically, would give up the static shells.

**Tradeoff.** `script-src 'unsafe-inline'` means the CSP does not stop an inline script that an attacker manages to inject. It still blocks scripts, frames, plugins and `fetch`/XHR from other origins, framing of the site, `<base>` hijacking, and form posts to other sites. The injection surface is small: post bodies are Tiptap JSON rendered through React (no raw HTML), comments are plain text, images are same-origin or `https:`, and links are limited to relative, `http(s):` and `mailto:` (no `javascript:`).

**`upgrade-insecure-requests` is deliberately absent.** Every subresource the site loads is relative or `https:`, HSTS covers the origin, and `img-src`/`frame-src` already refuse plain `http:`. The directive also breaks a local production run over `http://localhost` (WebKit upgrades the asset requests to https and they fail).

**Allowing something new.** Add the origin to the one directive that needs it in `next.config.ts` (for example a new embed provider goes in `frame-src`, never `default-src`), rebuild, and check the browser console for `Refused to ...` / `securitypolicyviolation` messages on the affected page.

Check the live headers:

```bash
for p in / /writing /admin /healthz /feed.xml; do echo "== $p"; curl -sI "https://bigtuna.dev$p" | grep -iE 'content-security|x-frame|x-content|referrer|permissions|strict-transport|location'; done
```

## Auth cookies

Better Auth decides the cookie flags from `BETTER_AUTH_URL` (`src/lib/auth.ts` sets no cookie options). With `https://bigtuna.dev` the session cookie is

```
__Secure-better-auth.session_token=...; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax
```

(verified against a production build started with `BETTER_AUTH_URL=https://bigtuna.dev`). Over `http://localhost` the name loses the `__Secure-` prefix and the `Secure` flag; nothing else changes. `SameSite=Lax` is right here: magic-link sign-in arrives as a top-level GET navigation from the mail client.

## Owner password

Change it at `/admin/account`. Doing so signs out every other session. `OWNER_PASSWORD_HASH` only bootstraps the owner on first boot when the account is missing; it is not read again, so it does not need updating.

## Postgres backups

Postgres 18 (`ghcr.io/railwayapp-templates/postgres-ssl:18`) on a Railway volume, reachable only on the private network: `DATABASE_URL` points at `postgres.railway.internal` and there is no public TCP proxy (`DATABASE_PUBLIC_URL` does not exist). Media files live in the `bigtuna-media` bucket and are **not** part of any Postgres backup.

### Current state (checked 2026-12-02)

```bash
railway postgres pitr status --service Postgres           # Status: disabled, Bucket wired: no
railway postgres pitr schedule list --service Postgres    # No backup schedule configured
railway postgres pitr backup list --service Postgres      # No backups found
```

**There are no backups yet.** Enabling them is an owner decision (they cost volume/bucket storage) and has not been done.

### Enable (owner, once)

Either in the dashboard (service `Postgres` -> Backups tab) or with the CLI:

1. Scheduled volume snapshots. Daily is kept 6 days, weekly about a month, monthly about 3 months:
   ```bash
   railway postgres pitr schedule set --daily --weekly --monthly --service Postgres
   ```
2. Point-in-time recovery (continuous WAL archiving to a new private bucket, about 4 weeks of window). This redeploys Postgres, so expect a short blip of the site:
   ```bash
   railway postgres pitr enable --service Postgres
   railway postgres pitr status --service Postgres   # wait for archiving healthy + first base backup
   ```
3. Take a first on-demand snapshot and confirm it is listed:
   ```bash
   railway postgres pitr backup create --name initial --service Postgres
   railway postgres pitr backup list --service Postgres
   ```

PITR only covers time after it was enabled. Neither layer survives deleting the volume or the project; that is what the manual dump below is for.

### Restore from Railway backups

- **Volume snapshot** (whole database back to a snapshot time): Backups tab -> pick the date -> Restore -> review the staged change -> Deploy. Railway mounts a new volume from the snapshot and keeps the old one unmounted. Or `railway postgres pitr backup restore <backup-id> --service Postgres`.
- **Point in time** (just before a bad migration or delete):
  ```bash
  railway postgres pitr restore --service Postgres --at 2026-12-02T09:30:00Z
  ```
  This creates a sibling service `Postgres-restored-YYYYMMDD-HHMM` and leaves the original running. Inspect it (`railway connect Postgres-restored-... `), then either copy the rows you need back, or point `web` at it by changing the `DATABASE_URL` reference on `web` to `${{Postgres-restored-....DATABASE_URL}}` and redeploying `web`. The restored service does not archive; enable PITR on it if it becomes the primary.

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

### Restore drill (do this after enabling backups, then now and then)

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

Only when the Railway snapshots/PITR cannot help. This replaces live data.

1. Take a fresh dump first (above), so the current state can be recovered.
2. Stop writes: in the dashboard, remove the active deployment of `web` (or `railway down --service web`).
3. With the tunnel open and `DB_URL` set as above:
   ```bash
   pg_restore --dbname "$DB_URL" --clean --if-exists --no-owner --single-transaction --exit-on-error ~/bigtuna-backups/bigtuna-<stamp>.dump
   ```
   `--single-transaction` makes it all-or-nothing.
4. Redeploy `web` (re-run the last CI deploy or `railway service redeploy --service web`). Migrations newer than the dump run on boot. Check `curl https://bigtuna.dev/healthz` and the admin post list.

# bigtuna.dev

Sam's personal site: writing and projects in one feed, some posts public and some invite-only, authored in a block editor. Live at https://blog.bigtuna.dev.

Next.js 16 (App Router, `cacheComponents`), Postgres with Drizzle, Better Auth (owner password, magic links for readers), Tiptap, Tailwind v4. Runs on Railway (Postgres and an image bucket there too) from a GHCR image built by GitHub Actions.

- **Setup, verification, conventions and deploys:** [`docs/development.md`](docs/development.md).
- **Production runbook** (health check, headers, backups and restore): [`docs/operations.md`](docs/operations.md).

```bash
pnpm install
pnpm services:up && pnpm db:migrate && pnpm db:seed:owner && pnpm db:seed:dev
pnpm exec next dev -p 3100
```

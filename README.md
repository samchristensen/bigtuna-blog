# bigtuna.dev

Sam's personal site: writing and projects in one feed, some posts public and some invite-only, authored in a block editor. Live at https://bigtuna.dev.

Next.js 16 (App Router, `cacheComponents`), Postgres with Drizzle, Better Auth (owner password, magic links for readers), Tiptap, Tailwind v4. Deployed to Railway from a GHCR image built by CI.

- **Setup, verification, conventions and deploys:** [`PLAN.md`](PLAN.md), "How to work here" and "Conventions and gotchas".
- **Production runbook** (health check, headers, backups and restore): [`docs/operations.md`](docs/operations.md).

```bash
pnpm install
pnpm services:up && pnpm db:migrate && pnpm db:seed:owner && pnpm db:seed:dev
pnpm exec next dev -p 3100
```

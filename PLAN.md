# bigtuna.dev: plan

A personal site that feels like walking into my home, not a resume. Writing and projects share one feed. Some posts are public, some are invite-only. Posts are authored in a Notion/Confluence-style block editor.

Static design mocks live in `mocks/` (open `mocks/index.html`). They are the visual source of truth.

## Decisions

| Area | Decision |
|---|---|
| Build vs. adopt | Custom Next.js app |
| Content model | One `Post` type. A post may carry project fields (repo, live URL, stack, cover). Projects are just posts with those fields. |
| Private posts | Per-post email allowlist, magic-link sign-in. Private posts are invisible to everyone not on the list: not in the feed, RSS, sitemap, or search. The sign-in gate shows the same message for a private post and a missing one, so titles never leak. |
| Tags | Free-form, created as you type. Curate later. |
| Comments | Own table. Signed-in (email) readers only. |
| Series | Ordered grouping of posts |
| Drafts | `draft` / `scheduled` / `published`, autosave, revision history |
| Look | Minimal, techy, leerob.com layout. Geist. Warm off-white / warm charcoal with one orange accent. Light and dark, defaulting to system. |
| Navigation | Home is a dashboard: intro (expandable), `Writing` and `Projects` tiles, "Fresh off the press". Every section has a single-key shortcut. `?` shows them. |
| Mascot | None. |

## Stack

- Next.js (App Router), TypeScript, React
- Tailwind CSS v4, Geist, `next-themes`
- Postgres on Railway, Drizzle ORM
- Tiptap editor (slash menu, code blocks via Shiki, tables, images, embeds, callouts)
- Better Auth, email magic links via Resend
- S3-compatible bucket for images (Railway bucket); private-post images served through an authorized route
- Hosting: Railway, domain `bigtuna.dev`

## Phases

1. **Foundation** (in progress): scaffold, design tokens, light/dark, layout, home dashboard, writing list, about, sign-in page, 404, keyboard shortcuts, Railway deploy.
2. **Authoring**: DB schema and migrations, `/admin`, Tiptap editor, autosave, draft/publish, public rendering, tags.
3. **Private access**: magic-link login, per-post allowlist, gated routes, gated images.
4. **Projects and series**: project fields on posts, series navigation, RSS (public only), sitemap, Open Graph tags.
5. **Comments, revision history, scheduled publishing.**
6. **Polish**: accessibility and performance pass, easter eggs.

After phase 2 you can write and publish. Phase 3 makes private posts work.

## Open items

- DNS for `bigtuna.dev`: point at the Railway-provided target (done at the registrar).
- Real copy for home, About, and Contact (current text is placeholder).
- Photo for About (optional).

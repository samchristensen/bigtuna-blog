import type { JSONContent } from "@/lib/editor/schema";

const t = (text: string, ...marks: NonNullable<JSONContent["marks"]>): JSONContent =>
  marks.length ? { type: "text", text, marks } : { type: "text", text };
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });

/** Exercises every node and mark in the schema contract, plus the hostile inputs the renderer must neutralise. */
export const fixtureDoc: JSONContent = {
  type: "doc",
  content: [
    p(
      t("I've started and abandoned about four blogs. This paragraph has "),
      t("bold", { type: "bold" }),
      t(", "),
      t("italic", { type: "italic" }),
      t(", "),
      t("strike", { type: "strike" }),
      t(", "),
      t("inline code", { type: "code" }),
      t(", "),
      t("bold italic", { type: "bold" }, { type: "italic" }),
      t(" and a "),
      t("safe external link", { type: "link", attrs: { href: "https://example.com/page" } }),
      t(", an "),
      t("internal link", { type: "link", attrs: { href: "/writing" } }),
      t(", an "),
      t("anchor", { type: "link", attrs: { href: "#goals" } }),
      t(", a "),
      t("mail link", { type: "link", attrs: { href: "mailto:hi@bigtuna.dev" } }),
      t(", and a "),
      t("hostile link", { type: "link", attrs: { href: "javascript:alert(1)" } }),
      t(" next to a "),
      t("protocol-relative one", { type: "link", attrs: { href: "//evil.example" } }),
      { type: "hardBreak" },
      t("A line after a hard break, with a very long unbroken token: " + "x".repeat(120)),
    ),
    { type: "heading", attrs: { level: 2 }, content: [t("Goals")] },
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [p(t("Public posts for the world, private posts for an invite list."))] },
        {
          type: "listItem",
          content: [
            p(t("An editor that feels like Notion, with nested lists:")),
            {
              type: "orderedList",
              attrs: { start: 3 },
              content: [
                { type: "listItem", content: [p(t("third"))] },
                { type: "listItem", content: [p(t("fourth"))] },
              ],
            },
          ],
        },
        { type: "listItem", content: [p(t("Projects and writing in the same feed."))] },
      ],
    },
    {
      type: "orderedList",
      attrs: { start: 1 },
      content: [
        { type: "listItem", content: [p(t("First"))] },
        { type: "listItem", content: [p(t("Second"))] },
      ],
    },
    { type: "heading", attrs: { level: 3 }, content: [t("Callouts")] },
    {
      type: "callout",
      attrs: { kind: "note" },
      content: [p(t("Private posts never appear in the public feed, RSS, or sitemap. Use "), t("code", { type: "code" }), t(" freely."))],
    },
    { type: "callout", attrs: { kind: "tip" }, content: [p(t("Press "), t("/", { type: "code" }), t(" for the block menu."))] },
    // An outline note: the renderers must drop it, text and all.
    { type: "beat", content: [p(t("BEAT-NEVER-RENDERED: cover the four abandoned blogs here."))] },
    {
      type: "callout",
      attrs: { kind: "warning" },
      content: [p(t("Deleting a post also deletes its images.")), p(t("A second paragraph in the callout."))],
    },
    { type: "heading", attrs: { level: 4 }, content: [t("The access check")] },
    p(t("Everything private funnels through one function:")),
    {
      type: "codeBlock",
      attrs: { language: "typescript" },
      content: [
        {
          type: "text",
          text: '// can this viewer read this post?\nexport async function canRead(post: Post, viewer?: User): Promise<boolean> {\n  if (post.visibility === "public") return true;\n  if (!viewer) return false;\n  return post.allowlist.includes(viewer.email) || viewer.isOwner;\n}',
        },
      ],
    },
    { type: "codeBlock", attrs: { language: "bash" }, content: [{ type: "text", text: "pnpm install && pnpm dev # <not html>" }] },
    { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "const total = items.reduce((n, i) => n + i.price, 0);" }] },
    { type: "codeBlock", attrs: { language: "klingon" }, content: [{ type: "text", text: "unknown language falls back to auto" }] },
    { type: "codeBlock", attrs: { language: "json" } },
    { type: "heading", attrs: { level: 2 }, content: [t("Goals")] },
    { type: "heading", attrs: { level: 2 }, content: [t("Stack at a glance")] },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: ["Layer", "Choice", "Why"].map((h) => ({ type: "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t(h))] })),
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", attrs: { colspan: 1, rowspan: 2, colwidth: null }, content: [p(t("App"))] },
            { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t("Next.js"))] },
            { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t("Server rendering, route-level auth, and a rather long explanation that forces the table to want more room"))] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t("Tiptap"))] },
            { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t("Custom blocks"))] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", attrs: { colspan: 3, rowspan: 1, colwidth: null }, content: [p(t("Spans all three columns: unbreakable_identifier_" + "y".repeat(60)))] },
          ],
        },
      ],
    },
    {
      type: "blockquote",
      content: [p(t('"Boring is a feature." Pick the clever parts carefully.', { type: "italic" }))],
    },
    { type: "horizontalRule" },
    { type: "image", attrs: { src: "/media/2026-01/fixture.png", alt: "A fixture image", title: null } },
    { type: "image", attrs: { src: "/media/2026-01/fixture.png", alt: "Captioned image", title: "The first version of the homepage, in the dark theme.", width: 1600, height: 1000 } },
    { type: "image", attrs: { src: "/media/2026-01/fixture.png", alt: "Bogus size, rendered unsized", title: null, width: "100%", height: -1 } },
    { type: "image", attrs: { src: "javascript:alert(1)", alt: "dropped", title: null } },
    { type: "image", attrs: { src: "http://insecure.example/x.png", alt: "dropped", title: null } },
    { type: "image", attrs: { src: "https://example.com/x.png", alt: "dropped: not one of our uploads", title: null } },
    { type: "image", attrs: { src: "/media/fixture.svg", alt: "dropped: not an upload URL", title: null } },
    { type: "embed", attrs: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", provider: "youtube" } },
    { type: "embed", attrs: { url: "https://github.com/ueberdosis/tiptap/blob/develop/packages/core/src/Editor.ts", provider: "link" } },
    { type: "embed", attrs: { url: "javascript:alert(1)", provider: "link" } },
    { type: "mystery", content: [p(t("Unknown nodes keep their children."))] },
    { type: "paragraph" },
  ],
};

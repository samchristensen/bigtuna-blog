import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fixtureDoc } from "@/components/post-content/fixture";
import { fromMarkdown } from "./editor/from-markdown";
import { toMarkdown } from "./editor/markdown";
import { EMPTY_DOC, type JSONContent } from "./editor/schema";

const origin = "https://bigtuna.dev";

const t = (text: string, ...marks: NonNullable<JSONContent["marks"]>): JSONContent =>
  marks.length ? { type: "text", text, marks } : { type: "text", text };
const p = (...content: JSONContent[]): JSONContent => (content.length ? { type: "paragraph", content } : { type: "paragraph" });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });
const li = (...content: JSONContent[]): JSONContent => ({ type: "listItem", content });
const link = (href: string) => ({ type: "link", attrs: { href } });
const bold = { type: "bold" };
const italic = { type: "italic" };
const strike = { type: "strike" };
const code = { type: "code" };
const cell = (type: "tableHeader" | "tableCell", ...content: JSONContent[]): JSONContent => ({
  type,
  attrs: { colspan: 1, rowspan: 1, colwidth: null },
  content: [p(...content)],
});
const parse = (md: string, previous?: JSONContent) => fromMarkdown(md, { origin, previous });

describe("toMarkdown on the fixture", () => {
  const md = toMarkdown(fixtureDoc, origin);
  const has = (snippet: string) => assert.ok(md.includes(snippet), `missing ${JSON.stringify(snippet)} in:\n${md}`);

  test("marks", () => {
    has("This paragraph has **bold**, *italic*, ~~strike~~, `inline code`, ***bold italic*** and a ");
  });

  test("outline notes (beats) are dropped, text and all", () => {
    assert.ok(!md.includes("BEAT-NEVER-RENDERED"));
  });

  test("links: safe ones kept, internal made absolute, hostile and protocol-relative dropped to text", () => {
    has("[safe external link](https://example.com/page)");
    has("an [internal link](https://bigtuna.dev/writing)");
    has("an [anchor](#goals)");
    has("a [mail link](mailto:hi@bigtuna.dev)");
    has("and a hostile link next to a protocol-relative one\\\nA line after a hard break");
    assert.ok(!md.includes("javascript:"));
    assert.ok(!md.includes("evil.example"));
  });

  test("headings and lists", () => {
    has("\n\n## Goals\n\n");
    has("\n\n### Callouts\n\n");
    has("\n\n#### The access check\n\n");
    has("- An editor that feels like Notion, with nested lists:\n\n  3. third\n  4. fourth\n");
    has("\n\n1. First\n2. Second\n\n");
  });

  test("callouts are GitHub alerts", () => {
    has("> [!NOTE]\n> Private posts never appear in the public feed, RSS, or sitemap. Use `code` freely.\n\n");
    has("> [!TIP]\n> Press `/` for the block menu.\n\n");
    has("> [!WARNING]\n> Deleting a post also deletes its images.\n>\n> A second paragraph in the callout.\n\n");
  });

  test("code fences keep their language", () => {
    has("```typescript\n// can this viewer read this post?\n");
    has("```bash\npnpm install && pnpm dev # <not html>\n```");
    has("\n```\nconst total = items.reduce((n, i) => n + i.price, 0);\n```");
    has("```klingon\nunknown language falls back to auto\n```");
    has("```json\n```");
  });

  test("table: first row is the header, spanned cells are empty", () => {
    has("| Layer | Choice | Why |\n| --- | --- | --- |\n| App | Next.js | Server rendering,");
    has("|  | Tiptap | Custom blocks |\n| Spans all three columns: unbreakable_identifier_yyy");
    assert.match(md, /y{60} \|  \|  \|\n/);
  });

  test("blockquote and rule", () => {
    has('> *"Boring is a feature." Pick the clever parts carefully.*\n\n---\n\n');
  });

  test("images: only our uploads, absolute, with title", () => {
    has("![A fixture image](https://bigtuna.dev/media/2026-01/fixture.png)\n");
    has('![Captioned image](https://bigtuna.dev/media/2026-01/fixture.png "The first version of the homepage, in the dark theme.")');
    has("![Bogus size, rendered unsized](https://bigtuna.dev/media/2026-01/fixture.png)");
    assert.ok(!md.includes("dropped"));
    assert.ok(!md.includes("insecure.example"));
    assert.ok(!md.includes("fixture.svg"));
  });

  test("embeds", () => {
    has("\n\n[YouTube video](https://www.youtube.com/watch?v=dQw4w9WgXcQ)\n\n");
    has("\n\n<https://github.com/ueberdosis/tiptap/blob/develop/packages/core/src/Editor.ts>\n\n");
  });

  test("unknown node keeps its children; an empty paragraph adds nothing", () => {
    assert.ok(md.endsWith("\n\nUnknown nodes keep their children."));
  });

  test("reading it back and writing it again gives the same Markdown", () => {
    assert.equal(toMarkdown(parse(md, fixtureDoc), origin), md);
  });

  test("pipes in table cells are escaped", () => {
    const table = doc({
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", t("a | b"))] },
        { type: "tableRow", content: [cell("tableCell", t("x|y", code))] },
      ],
    });
    assert.equal(toMarkdown(table, origin), "| a \\| b |\n| --- |\n| `x\\|y` |");
    assert.deepEqual(parse(toMarkdown(table, origin)), table);
  });
});

describe("escaping", () => {
  const literals = [
    "# not a heading",
    "1. not a list",
    "2) nor this",
    "- nor this",
    "> nor a quote",
    "---",
    "*stars*",
    "**double**",
    "~~tildes~~",
    "[brackets]",
    "[!NOTE]",
    "![not](an-image)",
    "`ticks`",
    "<b>",
    "<!-- comment -->",
    "&amp; &#123;",
    "a | b",
    "back\\slash",
    "snake_case",
    "_x_",
    "trailing #",
  ];
  for (const text of literals) {
    test(JSON.stringify(text), () => {
      const d = doc(p(t(text)));
      assert.deepEqual(parse(toMarkdown(d, origin)), d);
    });
  }

  test("intraword underscores stay bare, others are escaped", () => {
    assert.equal(toMarkdown(doc(p(t("snake_case"))), origin), "snake_case");
    assert.equal(toMarkdown(doc(p(t("_x_"))), origin), "\\_x\\_");
  });

  test("literal text in a heading, list item, quote and alt text", () => {
    const d = doc(
      { type: "heading", attrs: { level: 3 }, content: [t("*not* #")] },
      { type: "bulletList", content: [li(p(t("3. item")))] },
      { type: "blockquote", content: [p(t("[!TIP] not a callout"))] },
      { type: "blockquote", content: [p(t("[!NOTE]"))] },
      { type: "image", attrs: { src: "/media/2026-01/a.png", alt: "a *b* [c] _d_", title: 'say "hi" &amp;' } },
    );
    assert.deepEqual(parse(toMarkdown(d, origin)), d);
  });

  test("! before a link does not make an image", () => {
    const d = doc(p(t("Wow!"), t("link", link("https://example.com/"))));
    assert.deepEqual(parse(toMarkdown(d, origin)), d);
  });
});

describe("round trip", () => {
  const sized = { type: "image", attrs: { src: "/media/2026-02/photo.webp", alt: "A photo", title: "Caption", width: 1600, height: 900 } };
  const full = doc(
    p(
      t("Plain, "),
      t("bold", bold),
      t(" "),
      t("italic", italic),
      t(" "),
      t("struck", strike),
      t(" "),
      t("a `tick`", code),
      t(" "),
      t("both", bold, italic),
      t(" "),
      t("all three", bold, italic, strike),
      t(" "),
      t("external", link("https://example.com/a?b=c")),
      t(" "),
      t("internal", link("/writing/hello")),
      t(" "),
      t("bold link", link("/about"), bold),
      t(" "),
      t("anchor", link("#top")),
      t(" "),
      t("mail", link("mailto:hi@bigtuna.dev")),
      t(" end."),
      { type: "hardBreak" },
      t("After a break."),
    ),
    { type: "heading", attrs: { level: 2 }, content: [t("Two "), t("marked", italic)] },
    { type: "heading", attrs: { level: 3 }, content: [t("Three")] },
    { type: "heading", attrs: { level: 4 }, content: [t("Four")] },
    {
      type: "bulletList",
      content: [
        li(p(t("one"))),
        li(
          p(t("two")),
          { type: "orderedList", attrs: { start: 3 }, content: [li(p(t("three"))), li(p(t("four")))] },
          p(t("two, again")),
        ),
      ],
    },
    { type: "bulletList", content: [li(p(t("a separate list")))] },
    { type: "orderedList", attrs: { start: 1 }, content: [li(p(t("first")), { type: "bulletList", content: [li(p(t("nested")))] }), li(p(t("second")))] },
    { type: "blockquote", content: [p(t("Quoted")), { type: "bulletList", content: [li(p(t("in a quote")))] }] },
    { type: "callout", attrs: { kind: "note" }, content: [p(t("A note."))] },
    { type: "callout", attrs: { kind: "tip" }, content: [{ type: "orderedList", attrs: { start: 2 }, content: [li(p(t("tip list")))] }] },
    { type: "callout", attrs: { kind: "warning" }, content: [{ type: "horizontalRule" }, p(t("After a rule."))] },
    { type: "codeBlock", attrs: { language: "ts" }, content: [t("const a = `x`;\n```\nnested fence")] },
    { type: "codeBlock", attrs: { language: null }, content: [t("no language")] },
    { type: "codeBlock", attrs: { language: "json" } },
    { type: "horizontalRule" },
    sized,
    { type: "image", attrs: { src: "/media/2026-02/plain.png", alt: null, title: null } },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", t("Name")), cell("tableHeader", t("Value", bold))] },
        { type: "tableRow", content: [cell("tableCell", t("line"), { type: "hardBreak" }, t("break")), cell("tableCell")] },
      ],
    },
    { type: "embed", attrs: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", provider: "youtube" } },
    { type: "embed", attrs: { url: "https://github.com/ueberdosis/tiptap", provider: "link" } },
    p(t("The end.")),
  );

  test("fromMarkdown(toMarkdown(doc)) is doc", () => {
    assert.deepEqual(parse(toMarkdown(full, origin), full), full);
  });

  test("image size comes only from previous", () => {
    const md = toMarkdown(doc(sized), origin);
    assert.deepEqual(parse(md), doc({ type: "image", attrs: { src: sized.attrs.src, alt: "A photo", title: "Caption" } }));
    const bogus = doc({ type: "image", attrs: { ...sized.attrs, width: "100%", height: -1 } });
    assert.deepEqual(parse(md, bogus), doc({ type: "image", attrs: { src: sized.attrs.src, alt: "A photo", title: "Caption" } }));
  });
});

describe("fromMarkdown", () => {
  test("empty input is the empty doc", () => {
    assert.deepEqual(parse(""), EMPTY_DOC);
    assert.deepEqual(parse("  \n\n<!-- only a comment -->\n"), EMPTY_DOC);
  });

  test("heading levels: h1 is level 2, h5 and h6 are level 4", () => {
    assert.deepEqual(
      parse("# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six\n\nSetext\n======\n\n##"),
      doc(
        ...[2, 2, 3, 4, 4, 4, 2].map((level, i) => ({
          type: "heading",
          attrs: { level },
          content: [t(["One", "Two", "Three", "Four", "Five", "Six", "Setext"][i])],
        })),
      ),
    );
  });

  test("GitHub alerts are callouts", () => {
    assert.deepEqual(
      parse("> [!note]\n> A note.\n\n> [!IMPORTANT]\n> Important.\n\n> [!CAUTION]\n> Careful.\n\n> [!TIP]\n\n> [!OTHER]\n> Quote."),
      doc(
        { type: "callout", attrs: { kind: "note" }, content: [p(t("A note."))] },
        { type: "callout", attrs: { kind: "note" }, content: [p(t("Important."))] },
        { type: "callout", attrs: { kind: "warning" }, content: [p(t("Careful."))] },
        { type: "callout", attrs: { kind: "tip" }, content: [p()] },
        { type: "blockquote", content: [p(t("[!OTHER] Quote."))] },
      ),
    );
  });

  test("raw HTML is dropped, its text kept as text; <br> is a hard break", () => {
    assert.deepEqual(
      parse('<div class="x">\n\n<script>alert(1)</script>\n\n</div>\n\nSome <b>bold</b><br>text <img src="/media/2026-01/a.png">.'),
      doc(p(t("Some bold"), { type: "hardBreak" }, t("text ."))),
    );
  });

  test("unsafe links drop to their text; site links become relative", () => {
    assert.deepEqual(
      parse("[js](javascript:alert(1)) [rel](//evil.example) [data](data:text/html,x) [site](https://bigtuna.dev/writing/x) [odd](https://bigtuna.dev//evil.example)"),
      doc(
        p(
          t("js rel data "),
          t("site", link("/writing/x")),
          t(" "),
          t("odd", link("https://bigtuna.dev//evil.example")),
        ),
      ),
    );
  });

  test("reference links resolve; definitions and footnotes are dropped", () => {
    assert.deepEqual(
      parse("See [the docs][d] and [d].[^1]\n\n[d]: https://example.com/docs\n\n[^1]: A footnote."),
      doc(p(t("See "), t("the docs", link("https://example.com/docs")), t(" and "), t("d", link("https://example.com/docs")), t("."))),
    );
  });

  test("foreign images are dropped; a bare upload path is accepted", () => {
    assert.deepEqual(
      parse("![x](https://example.com/media/2026-01/a.png)\n\n![y](https://bigtuna.dev/media/x.svg)\n\n![z](/media/2026-01/z.gif)"),
      doc({ type: "image", attrs: { src: "/media/2026-01/z.gif", alt: "z", title: null } }),
    );
  });

  test("an image inside a paragraph splits it", () => {
    assert.deepEqual(
      parse("Before ![pic](https://bigtuna.dev/media/2026-01/a.png) after, ![gone](https://example.com/b.png)still one paragraph."),
      doc(p(t("Before")), { type: "image", attrs: { src: "/media/2026-01/a.png", alt: "pic", title: null } }, p(t("after, still one paragraph."))),
    );
  });

  test("embeds only from a paragraph that is just the link; other links stay links", () => {
    assert.deepEqual(
      parse(
        "<https://example.com/x>\n\nhttps://example.com/bare\n\n[YouTube video](https://youtu.be/dQw4w9WgXcQ)\n\n[YouTube video](https://example.com/)\n\nSee <https://example.com/x>.\n\n- <https://example.com/item>",
      ),
      doc(
        { type: "embed", attrs: { url: "https://example.com/x", provider: "link" } },
        { type: "embed", attrs: { url: "https://example.com/bare", provider: "link" } },
        { type: "embed", attrs: { url: "https://youtu.be/dQw4w9WgXcQ", provider: "youtube" } },
        p(t("YouTube video", link("https://example.com/"))),
        p(t("See "), t("https://example.com/x", link("https://example.com/x")), t(".")),
        { type: "bulletList", content: [li(p(t("https://example.com/item", link("https://example.com/item"))))] },
      ),
    );
  });

  test("list items always start with a paragraph; task markers and soft breaks", () => {
    assert.deepEqual(
      parse("- ```\n  code\n  ```\n-\n- [x] done\n  next line\n\n3. three"),
      doc(
        {
          type: "bulletList",
          content: [li(p(), { type: "codeBlock", attrs: { language: null }, content: [t("code")] }), li(p()), li(p(t("done next line")))],
        },
        { type: "orderedList", attrs: { start: 3 }, content: [li(p(t("three")))] },
      ),
    );
  });

  test("tables are padded or cut to the header width", () => {
    assert.deepEqual(
      parse("| a | b |\n| - | - |\n| c |\n| d | e | f |"),
      doc({
        type: "table",
        content: [
          { type: "tableRow", content: [cell("tableHeader", t("a")), cell("tableHeader", t("b"))] },
          { type: "tableRow", content: [cell("tableCell", t("c")), cell("tableCell")] },
          { type: "tableRow", content: [cell("tableCell", t("d")), cell("tableCell", t("e"))] },
        ],
      }),
    );
  });

  test("code marks stand alone; nested marks combine in schema order", () => {
    assert.deepEqual(
      parse("**[`code` and ~~*text*~~](https://example.com/)**"),
      doc(p(t("code", code), t(" and ", link("https://example.com/"), bold), t("text", link("https://example.com/"), bold, italic, strike))),
    );
  });
});

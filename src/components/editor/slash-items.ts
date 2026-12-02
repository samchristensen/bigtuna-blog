import type { Editor } from "@tiptap/core";
import type { CalloutKind } from "@/lib/editor/schema";
import { insertBlock } from "./commands";
import { pickImages } from "./uploads";

export interface SlashContext {
  editor: Editor;
  askEmbed: () => void;
}

export interface SlashItem {
  id: string;
  title: string;
  hint: string;
  /** Short glyph shown in the icon tile. */
  icon: string;
  group: string;
  keywords: string[];
  run: (ctx: SlashContext) => void;
}

const callout = (kind: CalloutKind) => ({ editor }: SlashContext) =>
  insertBlock(editor, { type: "callout", attrs: { kind }, content: [{ type: "paragraph" }] });

export const SLASH_ITEMS: SlashItem[] = [
  {
    id: "text",
    title: "Text",
    hint: "Plain paragraph",
    icon: "¶",
    group: "Basic blocks",
    keywords: ["paragraph", "p", "plain"],
    run: ({ editor }) => void editor.chain().focus().clearNodes().run(),
  },
  {
    id: "h2",
    title: "Heading 2",
    hint: "Section title",
    icon: "H2",
    group: "Basic blocks",
    keywords: ["heading", "title", "h2"],
    run: ({ editor }) => void editor.chain().focus().setHeading({ level: 2 }).run(),
  },
  {
    id: "h3",
    title: "Heading 3",
    hint: "Subsection title",
    icon: "H3",
    group: "Basic blocks",
    keywords: ["heading", "subtitle", "h3"],
    run: ({ editor }) => void editor.chain().focus().setHeading({ level: 3 }).run(),
  },
  {
    id: "h4",
    title: "Heading 4",
    hint: "Small heading",
    icon: "H4",
    group: "Basic blocks",
    keywords: ["heading", "h4"],
    run: ({ editor }) => void editor.chain().focus().setHeading({ level: 4 }).run(),
  },
  {
    id: "bullet",
    title: "Bulleted list",
    hint: "Simple list of points",
    icon: "•",
    group: "Basic blocks",
    keywords: ["ul", "unordered", "list", "bullets"],
    run: ({ editor }) => void editor.chain().focus().toggleBulletList().run(),
  },
  {
    id: "ordered",
    title: "Numbered list",
    hint: "Steps in order",
    icon: "1.",
    group: "Basic blocks",
    keywords: ["ol", "ordered", "list", "steps"],
    run: ({ editor }) => void editor.chain().focus().toggleOrderedList().run(),
  },
  {
    id: "quote",
    title: "Quote",
    hint: "Pull a line out",
    icon: "❝",
    group: "Basic blocks",
    keywords: ["blockquote", "citation"],
    run: ({ editor }) => void editor.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "code",
    title: "Code block",
    hint: "Syntax highlighted",
    icon: "{}",
    group: "Basic blocks",
    keywords: ["pre", "snippet", "source", "programming"],
    run: ({ editor }) => void editor.chain().focus().setCodeBlock().run(),
  },
  {
    id: "divider",
    title: "Divider",
    hint: "Horizontal rule",
    icon: "—",
    group: "Basic blocks",
    keywords: ["hr", "rule", "separator", "line"],
    run: ({ editor }) => void editor.chain().focus().setHorizontalRule().run(),
  },
  {
    id: "image",
    title: "Image",
    hint: "Upload from your device",
    icon: "▣",
    group: "Media",
    keywords: ["picture", "photo", "upload", "img", "media"],
    run: ({ editor }) => pickImages(editor),
  },
  {
    id: "embed",
    title: "Embed",
    hint: "YouTube video or any link",
    icon: "▶",
    group: "Media",
    keywords: ["youtube", "video", "link", "bookmark", "url", "iframe"],
    run: ({ askEmbed }) => askEmbed(),
  },
  {
    id: "table",
    title: "Table",
    hint: "3 × 3 with a header row",
    icon: "▦",
    group: "Rich blocks",
    keywords: ["grid", "rows", "columns", "spreadsheet"],
    run: ({ editor }) =>
      void editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: "callout-note",
    title: "Callout",
    hint: "Highlighted note",
    icon: "!",
    group: "Rich blocks",
    keywords: ["note", "aside", "info", "admonition"],
    run: callout("note"),
  },
  {
    id: "callout-tip",
    title: "Tip callout",
    hint: "Helpful advice",
    icon: "✦",
    group: "Rich blocks",
    keywords: ["callout", "hint", "advice", "green"],
    run: callout("tip"),
  },
  {
    id: "callout-warning",
    title: "Warning callout",
    hint: "Something to watch out for",
    icon: "▲",
    group: "Rich blocks",
    keywords: ["callout", "caution", "danger", "alert"],
    run: callout("warning"),
  },
];

/** 0 = no match; higher is better. Exact > prefix > word prefix > substring > subsequence. */
function score(query: string, text: string): number {
  const t = text.toLowerCase();
  if (t === query) return 100;
  if (t.startsWith(query)) return 90;
  if (t.split(/[\s-]+/).some((w) => w.startsWith(query))) return 80;
  if (t.includes(query)) return 70;
  let i = 0;
  let last = -1;
  let gaps = 0;
  for (const ch of query) {
    const at = t.indexOf(ch, i);
    if (at === -1) return 0;
    if (last !== -1) gaps += at - last - 1;
    last = at;
    i = at + 1;
  }
  return Math.max(10, 50 - gaps * 4);
}

/** Fuzzy-filters the menu. With an empty query, returns everything in declaration order. */
export function filterSlashItems(rawQuery: string): SlashItem[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return SLASH_ITEMS;
  return SLASH_ITEMS.map((item) => {
    const title = score(query, item.title);
    const best = Math.max(
      title > 0 ? title + 5 : 0,
      score(query, item.hint) * 0.5,
      ...item.keywords.map((k) => score(query, k) * 0.9),
    );
    return { item, best };
  })
    .filter((r) => r.best > 0)
    .sort((a, b) => b.best - a.best)
    .map((r) => r.item);
}

import "./prose.css";
import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { common, createLowlight } from "lowlight";
import { youtubeId, type JSONContent } from "@/lib/editor/schema";
import { YouTubeEmbed } from "./youtube-embed";

/**
 * Read-only renderer for stored posts (Tiptap/ProseMirror JSON, see `lib/editor/schema.ts`).
 * Server-compatible: no hooks, no DOM, no innerHTML. Unknown nodes render their children;
 * unknown marks are ignored; invalid input renders nothing.
 */

const lowlight = createLowlight(common);

type HastChild = ReturnType<typeof lowlight.highlight>["children"][number];

type Ctx = { slugs: Map<string, number> };

const CALLOUT_LABEL: Record<string, string> = { note: "Note", tip: "Tip", warning: "Warning" };

/** `className` adds to `post-content`, e.g. `post-content-intro` for copy that sits in body text (see prose.css). */
export function PostContent({ doc, className }: { doc: JSONContent; className?: string }) {
  if (!doc || typeof doc !== "object" || doc.type !== "doc") return null;
  const blocks = renderChildren(doc.content, { slugs: new Map() });
  if (blocks.length === 0) return null;
  return <div className={className ? `post-content ${className}` : "post-content"}>{blocks}</div>;
}

function renderChildren(nodes: JSONContent[] | undefined, ctx: Ctx): ReactNode[] {
  if (!Array.isArray(nodes)) return [];
  const out: ReactNode[] = [];
  nodes.forEach((node, i) => {
    const el = node && typeof node === "object" ? renderNode(node, ctx, i) : null;
    if (el != null) out.push(el);
  });
  return out;
}

function renderNode(node: JSONContent, ctx: Ctx, key: number): ReactNode {
  const children = () => renderChildren(node.content, ctx);
  switch (node.type) {
    case "text":
      return node.text ? renderText(node, key) : null;
    case "hardBreak":
      return <br key={key} />;
    case "paragraph": {
      const c = children();
      return c.length ? <p key={key}>{c}</p> : null;
    }
    case "heading": {
      const c = children();
      if (c.length === 0) return null;
      const level = clamp(Number(node.attrs?.level), 2, 4);
      const id = uniqueSlug(textOf(node), ctx);
      const Tag = `h${level}` as "h2" | "h3" | "h4";
      return (
        <Tag key={key} id={id}>
          {c}
        </Tag>
      );
    }
    case "bulletList":
      return <ul key={key}>{children()}</ul>;
    case "orderedList": {
      const start = Number(node.attrs?.start);
      return (
        <ol key={key} start={Number.isInteger(start) && start !== 1 ? start : undefined}>
          {children()}
        </ol>
      );
    }
    case "listItem":
      return <li key={key}>{children()}</li>;
    case "blockquote":
      return <blockquote key={key}>{children()}</blockquote>;
    case "horizontalRule":
      return <hr key={key} />;
    case "codeBlock":
      return <CodeBlock key={key} node={node} />;
    case "image":
      return renderImage(node, key);
    case "table":
      return (
        // Focusable for the same reason as code blocks: wide tables scroll sideways.
        <div key={key} className="tableWrapper" tabIndex={0}>
          <table>
            <tbody>{children()}</tbody>
          </table>
        </div>
      );
    case "tableRow":
      return <tr key={key}>{children()}</tr>;
    case "tableHeader":
      return (
        <th key={key} colSpan={span(node.attrs?.colspan)} rowSpan={span(node.attrs?.rowspan)}>
          {children()}
        </th>
      );
    case "tableCell":
      return (
        <td key={key} colSpan={span(node.attrs?.colspan)} rowSpan={span(node.attrs?.rowspan)}>
          {children()}
        </td>
      );
    case "callout": {
      const kind = typeof node.attrs?.kind === "string" && node.attrs.kind in CALLOUT_LABEL ? node.attrs.kind : "note";
      return (
        <div key={key} className="callout" data-kind={kind}>
          <span className="callout-label">{CALLOUT_LABEL[kind]}</span>
          {children()}
        </div>
      );
    }
    case "embed":
      return renderEmbed(node, key);
    default:
      // Unknown node: keep its content.
      return <Fragment key={key}>{children()}</Fragment>;
  }
}

/* ---------- inline ---------- */

function renderText(node: JSONContent, key: number): ReactNode {
  let out: ReactNode = node.text;
  let href: string | null = null;
  // Inner to outer: code, bold, italic, strike, link.
  const marks = new Set<string>();
  for (const m of node.marks ?? []) {
    if (m?.type === "link") href = typeof m.attrs?.href === "string" ? m.attrs.href : null;
    else if (m?.type) marks.add(m.type);
  }
  if (marks.has("code")) out = <code>{out}</code>;
  if (marks.has("bold")) out = <strong>{out}</strong>;
  if (marks.has("italic")) out = <em>{out}</em>;
  if (marks.has("strike")) out = <s>{out}</s>;
  if (href !== null) {
    const safe = safeHref(href);
    if (safe?.kind === "internal") out = <Link href={safe.href}>{out}</Link>;
    else if (safe?.kind === "mailto") out = <a href={safe.href}>{out}</a>;
    else if (safe?.kind === "external")
      out = (
        <a href={safe.href} target="_blank" rel="noopener noreferrer">
          {out}
        </a>
      );
  }
  return <Fragment key={key}>{out}</Fragment>;
}

type SafeHref = { kind: "internal" | "external" | "mailto"; href: string };

/** Only http(s), mailto and same-site relative (`/x`, `#x`) hrefs pass. */
function safeHref(raw: string): SafeHref | null {
  const href = raw.trim().replace(/[\u0000-\u001f\u007f]/g, "");
  if (!href) return null;
  if (href.startsWith("#")) return { kind: "internal", href };
  if (href.startsWith("/")) {
    return href.startsWith("//") || href.includes("\\") ? null : { kind: "internal", href };
  }
  if (/^mailto:/i.test(href)) return { kind: "mailto", href };
  try {
    const u = new URL(href);
    if (u.protocol === "https:" || u.protocol === "http:") return { kind: "external", href: u.toString() };
  } catch {
    /* not absolute */
  }
  return null;
}

/* ---------- blocks ---------- */

function renderImage(node: JSONContent, key: number): ReactNode {
  const src = typeof node.attrs?.src === "string" ? node.attrs.src.trim() : "";
  const isRelative = src.startsWith("/") && !src.startsWith("//") && !src.includes("\\");
  if (!isRelative && !src.startsWith("https://")) return null;
  const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
  const title = typeof node.attrs?.title === "string" && node.attrs.title ? node.attrs.title : undefined;
  // Intrinsic size lets the browser reserve the box before the image loads (no layout shift); only when both are sane.
  const { width, height } = node.attrs ?? {};
  const sized = Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0;
  const img = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      title={title}
      width={sized ? width : undefined}
      height={sized ? height : undefined}
      loading="lazy"
      decoding="async"
    />
  );
  return title ? (
    <figure key={key}>
      {img}
      <figcaption>{title}</figcaption>
    </figure>
  ) : (
    <Fragment key={key}>{img}</Fragment>
  );
}

function renderEmbed(node: JSONContent, key: number): ReactNode {
  const url = typeof node.attrs?.url === "string" ? node.attrs.url.trim() : "";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;

  const id = node.attrs?.provider === "youtube" ? youtubeId(url) : null;
  if (id) {
    return (
      <div key={key} className="embed" data-provider="youtube">
        <YouTubeEmbed id={id} />
      </div>
    );
  }
  return (
    <div key={key} className="embed" data-provider="link">
      <a className="embed-card" href={parsed.toString()} target="_blank" rel="noopener noreferrer">
        <strong className="embed-host">{parsed.hostname.replace(/^www\./, "")}</strong>
        <span className="embed-url">{url}</span>
      </a>
    </div>
  );
}

function CodeBlock({ node }: { node: JSONContent }) {
  const code = textOf(node);
  const lang = typeof node.attrs?.language === "string" ? node.attrs.language.trim() : "";
  const known = lang !== "" && lowlight.registered(lang);
  let body: ReactNode = code;
  if (code) {
    const tree = known ? lowlight.highlight(lang, code) : lowlight.highlightAuto(code);
    body = hastToReact(tree.children);
  }
  return (
    // tabIndex: wide code scrolls sideways, and keyboard users need to be able to focus it to scroll.
    <pre data-language={lang || undefined} tabIndex={0}>
      <code className={known ? `hljs language-${lang}` : "hljs"}>{body}</code>
    </pre>
  );
}

function hastToReact(nodes: HastChild[]): ReactNode[] {
  return nodes.map((n, i) => {
    if (n.type === "text") return n.value;
    if (n.type !== "element") return null;
    const cn = n.properties?.className;
    return (
      <span key={i} className={Array.isArray(cn) ? cn.join(" ") : undefined}>
        {hastToReact(n.children)}
      </span>
    );
  });
}

/* ---------- helpers ---------- */

function textOf(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  return (node.content ?? []).map(textOf).join("");
}

/** GitHub-style slug, de-duplicated within the document (`foo`, `foo-1`, `foo-2`). */
function uniqueSlug(text: string, ctx: Ctx): string {
  const base =
    text
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-") || "section";
  const seen = ctx.slugs.get(base);
  if (seen === undefined) {
    ctx.slugs.set(base, 0);
    return base;
  }
  let n = seen;
  let id: string;
  do id = `${base}-${++n}`;
  while (ctx.slugs.has(id));
  ctx.slugs.set(base, n);
  ctx.slugs.set(id, 0);
  return id;
}

function clamp(n: number, min: number, max: number): number {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : min;
}

function span(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isInteger(n) && n > 1 ? n : undefined;
}

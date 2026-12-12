/**
 * The writing assistant's outline: sections, each a heading and the points to cover there.
 *
 * In a draft the outline lives in the document itself: each section is a heading followed by an outline
 * note (a `beat` node, see lib/editor/schema.ts) whose `section` attr is the section's id. The assistant
 * edits it in place (`applyOutline`): sections keep their place and the owner's text under them, so a
 * new version of the outline never piles up below the old one. A post that is not a draft keeps its outline in
 * its brainstorm row instead. Pure: shared by the server (the assistant's tool) and the client (the panel).
 */
import { z } from "zod";
import type { JSONContent } from "@/lib/editor/schema";

export const MAX_SECTIONS = 20;
export const MAX_POINTS = 12;

export const outlineSectionSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[\w-]{1,40}$/)
    .optional()
    .describe("The section's id from the current outline, to change that section in place. Leave it out for a new section."),
  heading: z.string().trim().min(1).max(160).describe("What this part of the article is about, as a working heading."),
  points: z
    .array(z.string().trim().min(1).max(400))
    .max(MAX_POINTS)
    .describe("What to cover in this part: claims, stories, examples, open questions. Short phrases in the writer's own words."),
});

export const outlineSchema = z.array(outlineSectionSchema).max(MAX_SECTIONS);

export type OutlineSection = z.infer<typeof outlineSectionSchema>;
export type Outline = OutlineSection[];

/** A short random section id. */
export function newSectionId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** Every section with an id (new ones get a fresh one). */
export function withIds(outline: Outline, newId: () => string = newSectionId): Outline {
  return outline.map((s) => (s.id ? s : { ...s, id: newId() }));
}

const text = (value: string): JSONContent => ({ type: "text", text: value });

function plain(node: JSONContent | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return " ";
  return (node.content ?? []).map(plain).join(node.content?.[0]?.type === "text" ? "" : " ");
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** An outline note holding `points` (an empty paragraph when there are none, so the section stays an outline section). */
function beatNode(id: string, points: string[]): JSONContent {
  const content: JSONContent[] = points.length
    ? [{ type: "bulletList", content: points.map((p) => ({ type: "listItem", content: [{ type: "paragraph", content: [text(p)] }] })) }]
    : [{ type: "paragraph" }];
  return { type: "beat", attrs: { section: id }, content };
}

/** The points an outline note holds: each list item, and each other non-empty block, as one line. */
export function beatPoints(beat: JSONContent): string[] {
  return (beat.content ?? []).flatMap((block) =>
    block.type === "bulletList" || block.type === "orderedList" ? (block.content ?? []).map((item) => clean(plain(item))) : [clean(plain(block))],
  ).filter(Boolean);
}

/** One section as draft blocks: a level-2 heading, its outline note, and an empty paragraph to write in. */
export function sectionToBlocks(section: OutlineSection): JSONContent[] {
  return [{ type: "heading", attrs: { level: 2 }, content: [text(section.heading)] }, beatNode(section.id ?? newSectionId(), section.points), { type: "paragraph" }];
}

/** The outline as draft blocks, to start a draft with. */
export function outlineToBlocks(outline: Outline): JSONContent[] {
  return outline.flatMap(sectionToBlocks);
}

/** A section in the draft: its heading, what the owner wrote between heading and note, the note, then the rest. */
type DocSection = { id: string; heading: JSONContent | null; lead: JSONContent[]; beat: JSONContent; rest: JSONContent[] };

/**
 * The document's top level split into what comes before the first outline section and the sections:
 * a section starts at the nearest heading before an outline note and runs to the next section.
 */
function splitDoc(doc: JSONContent): { preamble: JSONContent[]; sections: DocSection[] } {
  const preamble: JSONContent[] = [];
  const sections: DocSection[] = [];
  for (const node of doc.content ?? []) {
    const current = sections.length ? sections[sections.length - 1].rest : preamble;
    if (node.type !== "beat") {
      current.push(node);
      continue;
    }
    let at = current.length - 1;
    while (at >= 0 && current[at].type !== "heading") at--;
    const [heading = null, ...lead] = at >= 0 ? current.splice(at) : [];
    sections.push({ id: typeof node.attrs?.section === "string" ? node.attrs.section : "", heading, lead, beat: node, rest: [] });
  }
  return { preamble, sections };
}

/** The outline as it stands in a draft: one section per outline note, titled by the heading before it. */
export function outlineFromDoc(doc: JSONContent): Outline {
  return splitDoc(doc).sections.map((s) => ({
    ...(s.id ? { id: s.id } : {}),
    heading: clean(plain(s.heading ?? undefined)) || "Untitled section",
    points: beatPoints(s.beat),
  }));
}

/** The document with every outline note given an id (notes from before ids existed have none). */
export function withBeatIds(doc: JSONContent, newId: () => string = newSectionId): JSONContent {
  if (!doc.content?.some((n) => n.type === "beat" && !n.attrs?.section)) return doc;
  return { ...doc, content: doc.content.map((n) => (n.type === "beat" && !n.attrs?.section ? { ...n, attrs: { ...n.attrs, section: newId() } } : n)) };
}

const isEmptyParagraph = (n: JSONContent) => n.type === "paragraph" && !n.content?.length;

/**
 * Rewrites the draft's outline to `outline`, in place. A section whose id is in the draft keeps its
 * spot in the new order and carries the owner's text under it along; its heading and points change only
 * when the outline changed them. New sections get a heading and an outline note. A section left out loses
 * its outline note, but its heading and text stay (its heading too goes when nothing was written under it).
 */
export function applyOutline(doc: JSONContent, outline: Outline, newId: () => string = newSectionId): JSONContent {
  const { preamble, sections } = splitDoc(doc);
  const byId = new Map(sections.filter((s) => s.id).map((s) => [s.id, s]));
  outline = matchByHeading(outline, sections, byId);
  const kept = new Set(outline.map((s) => s.id).filter((id) => id && byId.has(id)));

  // What the owner wrote under a dropped section stays, after the nearest kept section before it.
  const orphans = new Map<string, JSONContent[]>();
  let lastKept = "";
  const leading: JSONContent[] = [];
  for (const s of sections) {
    if (kept.has(s.id)) {
      lastKept = s.id;
      continue;
    }
    const owned = [...s.lead, ...s.rest];
    const left = owned.some((n) => !isEmptyParagraph(n)) ? [...(s.heading ? [s.heading] : []), ...owned] : [];
    if (lastKept) orphans.set(lastKept, [...(orphans.get(lastKept) ?? []), ...left]);
    else leading.push(...left);
  }

  const out: JSONContent[] = [...preamble, ...leading];
  const placed = new Set<string>();
  for (const section of outline) {
    // An id the model repeats is a new section the second time, never the same text twice.
    const existing = section.id && !placed.has(section.id) ? byId.get(section.id) : undefined;
    if (existing) placed.add(existing.id);
    if (!existing) {
      const id = section.id && !placed.has(section.id) && !byId.has(section.id) ? section.id : newId();
      placed.add(id);
      out.push(...sectionToBlocks({ ...section, id }));
      continue;
    }
    const heading = existing.heading
      ? clean(plain(existing.heading)) === clean(section.heading)
        ? existing.heading
        : { ...existing.heading, content: [text(section.heading)] }
      : { type: "heading", attrs: { level: 2 }, content: [text(section.heading)] };
    const samePoints = JSON.stringify(beatPoints(existing.beat)) === JSON.stringify(section.points.map(clean));
    out.push(heading, ...existing.lead, samePoints ? existing.beat : beatNode(existing.id, section.points), ...existing.rest, ...(orphans.get(existing.id) ?? []));
  }

  // A draft that was only an empty paragraph becomes just the outline.
  const content = out.length > 1 && isEmptyParagraph(out[0]) && preamble.length === 1 ? out.slice(1) : out;
  return { ...doc, type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

const headingKey = (s: string) => clean(s).toLowerCase();

/**
 * Gives a section whose id the draft doesn't know (a model quoting an id from earlier in the conversation)
 * the id of a draft section with the same heading that no other section claims, so it is edited in place
 * rather than added again.
 */
function matchByHeading(outline: Outline, sections: DocSection[], byId: Map<string, DocSection>): Outline {
  const claimed = new Set(outline.map((s) => s.id).filter((id): id is string => !!id && byId.has(id)));
  return outline.map((s) => {
    if (s.id && byId.has(s.id)) return s;
    const match = sections.find((d) => d.id && !claimed.has(d.id) && headingKey(plain(d.heading ?? undefined)) === headingKey(s.heading));
    if (!match) return s;
    claimed.add(match.id);
    return { ...s, id: match.id };
  });
}

/** The outline as plain Markdown for the assistant's instructions, each section with its id. */
export function outlineMarkdown(outline: Outline): string {
  return outline
    .map((s, i) => [`${i + 1}. ${s.heading}${s.id ? ` (id: ${s.id})` : ""}`, ...s.points.map((p) => `   - ${p}`)].join("\n"))
    .join("\n");
}

/**
 * The sections of a possibly half-streamed outline (the assistant's tool input while it is still being
 * written): complete-looking sections only, so the panel can show the outline filling in.
 */
export function partialOutline(input: unknown): Outline | null {
  const sections = (input as { sections?: unknown } | undefined)?.sections;
  if (!Array.isArray(sections)) return null;
  return sections.flatMap((s): Outline => {
    const heading = typeof s?.heading === "string" ? s.heading.trim() : "";
    if (!heading) return [];
    const points = Array.isArray(s.points) ? s.points.filter((p: unknown): p is string => typeof p === "string" && p.trim() !== "") : [];
    return [{ ...(typeof s.id === "string" && s.id ? { id: s.id } : {}), heading, points }];
  });
}

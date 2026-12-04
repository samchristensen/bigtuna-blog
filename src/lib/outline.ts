/**
 * The writing assistant's outline: sections, each a heading and the points to cover there. Lives with a
 * brainstorm (never published) and can be put into a draft as headings plus outline notes (`beat` nodes,
 * see lib/editor/schema.ts). Pure: shared by the server (the assistant's tool) and the client (the panel).
 */
import { z } from "zod";
import type { JSONContent } from "@/lib/editor/schema";

export const MAX_SECTIONS = 20;
export const MAX_POINTS = 12;

export const outlineSectionSchema = z.object({
  heading: z.string().trim().min(1).max(160).describe("What this part of the article is about, as a working heading."),
  points: z
    .array(z.string().trim().min(1).max(400))
    .max(MAX_POINTS)
    .describe("What to cover in this part: claims, stories, examples, open questions. Short phrases in the writer's own words."),
});

export const outlineSchema = z.array(outlineSectionSchema).max(MAX_SECTIONS);

export type OutlineSection = z.infer<typeof outlineSectionSchema>;
export type Outline = OutlineSection[];

const text = (value: string): JSONContent => ({ type: "text", text: value });

/** One section as draft blocks: a level-2 heading, then an outline note listing its points (if any). */
export function sectionToBlocks(section: OutlineSection): JSONContent[] {
  const heading: JSONContent = { type: "heading", attrs: { level: 2 }, content: [text(section.heading)] };
  if (section.points.length === 0) return [heading];
  const list: JSONContent = {
    type: "bulletList",
    content: section.points.map((p) => ({ type: "listItem", content: [{ type: "paragraph", content: [text(p)] }] })),
  };
  return [heading, { type: "beat", content: [list] }];
}

/** The outline as draft blocks, ready to insert into the editor or to start a draft with. */
export function outlineToBlocks(outline: Outline): JSONContent[] {
  return outline.flatMap(sectionToBlocks);
}

/** The outline as plain Markdown, for the assistant's instructions. */
export function outlineMarkdown(outline: Outline): string {
  return outline.map((s, i) => [`${i + 1}. ${s.heading}`, ...s.points.map((p) => `   - ${p}`)].join("\n")).join("\n");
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
    return [{ heading, points }];
  });
}

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { toMarkdown } from "./editor/markdown";
import { hasBeats, type JSONContent } from "./editor/schema";
import { outlineMarkdown, outlineSchema, outlineToBlocks, partialOutline, type Outline } from "./outline";

const outline: Outline = [
  { heading: "Why I keep abandoning blogs", points: ["four tries in ten years", "the setup was the fun part"] },
  { heading: "What's different now", points: [] },
];

describe("outline", () => {
  test("becomes headings plus outline notes, and a section without points is a bare heading", () => {
    const blocks = outlineToBlocks(outline);
    assert.deepEqual(
      blocks.map((b) => b.type),
      ["heading", "beat", "heading"],
    );
    assert.equal(blocks[0].attrs?.level, 2);
    const doc: JSONContent = { type: "doc", content: blocks };
    assert.ok(hasBeats(doc));
    assert.ok(!hasBeats({ type: "doc", content: [blocks[0], blocks[2]] }));
  });

  test("outline notes never reach Markdown, headings do", () => {
    const md = toMarkdown({ type: "doc", content: outlineToBlocks(outline) }, "https://bigtuna.dev");
    assert.equal(md, "## Why I keep abandoning blogs\n\n## What's different now");
  });

  test("hasBeats finds a nested note", () => {
    assert.ok(hasBeats({ type: "doc", content: [{ type: "blockquote", content: [{ type: "beat", content: [{ type: "paragraph" }] }] }] }));
  });

  test("Markdown for the assistant's instructions", () => {
    assert.equal(outlineMarkdown(outline), "1. Why I keep abandoning blogs\n   - four tries in ten years\n   - the setup was the fun part\n2. What's different now");
  });

  test("a half-streamed tool input keeps the sections that have a heading", () => {
    assert.deepEqual(partialOutline({ sections: [{ heading: "One", points: ["a", ""] }, { heading: "" }, { points: ["x"] }, { heading: "Tw" }] }), [
      { heading: "One", points: ["a"] },
      { heading: "Tw", points: [] },
    ]);
    assert.equal(partialOutline(undefined), null);
    assert.equal(partialOutline({ sections: "nope" }), null);
  });

  test("the schema refuses empty headings and too many sections", () => {
    assert.ok(!outlineSchema.safeParse([{ heading: "  ", points: [] }]).success);
    assert.ok(!outlineSchema.safeParse(Array.from({ length: 21 }, () => ({ heading: "x", points: [] }))).success);
    assert.ok(outlineSchema.safeParse(outline).success);
  });
});

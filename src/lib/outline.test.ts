import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { toMarkdown } from "./editor/markdown";
import { hasBeats, type JSONContent } from "./editor/schema";
import { applyOutline, outlineFromDoc, outlineMarkdown, outlineSchema, outlineToBlocks, partialOutline, withBeatIds, type Outline } from "./outline";

const outline: Outline = [
  { id: "a", heading: "Why I keep abandoning blogs", points: ["four tries in ten years", "the setup was the fun part"] },
  { id: "b", heading: "What's different now", points: [] },
];

const p = (s: string): JSONContent => ({ type: "paragraph", content: [{ type: "text", text: s }] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });
/** Top-level blocks in short form: "h:Heading", "beat:id", "p:text". */
const shape = (d: JSONContent) =>
  (d.content ?? []).map((n) =>
    n.type === "heading" ? `h:${n.content?.[0]?.text}` : n.type === "beat" ? `beat:${n.attrs?.section}` : n.type === "paragraph" ? `p:${n.content?.[0]?.text ?? ""}` : n.type,
  );
let counter = 0;
const ids = () => `n${++counter}`;

describe("outline", () => {
  test("becomes headings plus outline notes carrying the section ids", () => {
    assert.deepEqual(shape(doc(...outlineToBlocks(outline))), ["h:Why I keep abandoning blogs", "beat:a", "p:", "h:What's different now", "beat:b", "p:"]);
    assert.ok(hasBeats(doc(...outlineToBlocks(outline))));
  });

  test("outline notes never reach Markdown, headings do", () => {
    assert.equal(toMarkdown(doc(...outlineToBlocks(outline)), "https://bigtuna.dev"), "## Why I keep abandoning blogs\n\n## What's different now");
  });

  test("reads back from the draft, owner edits to the notes included", () => {
    const d = doc(p("intro"), ...outlineToBlocks(outline));
    assert.deepEqual(outlineFromDoc(d), outline);
    const beat = d.content![2];
    assert.equal(beat.type, "beat");
    beat.content![0].content!.push({ type: "listItem", content: [p("a point I added")] });
    assert.deepEqual(outlineFromDoc(d)[0].points, ["four tries in ten years", "the setup was the fun part", "a point I added"]);
  });

  test("applying the same outline changes nothing", () => {
    const d = doc(p("intro"), ...outlineToBlocks(outline), p("my words under b"));
    assert.deepEqual(applyOutline(d, outlineFromDoc(d), ids), d);
  });

  test("a revised outline edits sections in place instead of adding a second copy", () => {
    const d = doc(...outlineToBlocks(outline).slice(0, 2), p("my words under a"), ...outlineToBlocks(outline).slice(3));
    const next = applyOutline(
      d,
      [
        { id: "a", heading: "Why I quit blogging", points: ["four tries", "setup was the fun part", "never finished a post"] },
        { id: "b", heading: "What's different now", points: ["writing in the open"] },
      ],
      ids,
    );
    assert.deepEqual(shape(next), ["h:Why I quit blogging", "beat:a", "p:my words under a", "h:What's different now", "beat:b", "p:"]);
    assert.deepEqual(outlineFromDoc(next)[0].points, ["four tries", "setup was the fun part", "never finished a post"]);
    assert.deepEqual(outlineFromDoc(next)[1].points, ["writing in the open"]);
  });

  test("reordering moves the owner's text along with its section", () => {
    const d = doc(p("intro"), ...outlineToBlocks(outline).slice(0, 2), p("under a"), ...outlineToBlocks(outline).slice(3, 5), p("under b"));
    const next = applyOutline(d, [outline[1], outline[0]], ids);
    assert.deepEqual(shape(next), ["p:intro", "h:What's different now", "beat:b", "p:under b", "h:Why I keep abandoning blogs", "beat:a", "p:under a"]);
  });

  test("a dropped section loses its note but keeps the owner's text; an untouched one goes entirely", () => {
    const three: Outline = [...outline, { id: "c", heading: "Takeaways", points: ["x"] }];
    const d = doc(...outlineToBlocks(three).slice(0, 5), p("under b"), ...outlineToBlocks(three).slice(6));
    const next = applyOutline(d, [outline[0]], ids);
    assert.deepEqual(shape(next), ["h:Why I keep abandoning blogs", "beat:a", "p:", "h:What's different now", "p:under b"]);
    // Dropping the first section: its text stays at the top.
    const d2 = doc(...outlineToBlocks(outline).slice(0, 2), p("under a"), ...outlineToBlocks(outline).slice(3));
    assert.deepEqual(shape(applyOutline(d2, [outline[1]], ids)), ["h:Why I keep abandoning blogs", "p:under a", "h:What's different now", "beat:b", "p:"]);
  });

  test("an unknown id (quoted from earlier in the conversation) falls back to the section with that heading", () => {
    const d = doc(...outlineToBlocks(outline).slice(0, 2), p("under a"), ...outlineToBlocks(outline).slice(3));
    const next = applyOutline(d, [{ id: "stale", heading: "why I keep abandoning BLOGS", points: ["new point"] }, outline[1]], ids);
    assert.deepEqual(shape(next), ["h:why I keep abandoning BLOGS", "beat:a", "p:under a", "h:What's different now", "beat:b", "p:"]);
  });

  test("text written between a heading and its note stays with that section", () => {
    const [h, beat, empty, ...b] = outlineToBlocks(outline);
    const d = doc(h, p("right under the heading"), beat, empty, ...b);
    assert.deepEqual(outlineFromDoc(d)[0].heading, "Why I keep abandoning blogs");
    const next = applyOutline(d, [outline[1], { ...outline[0], points: ["changed"] }], ids);
    assert.deepEqual(shape(next), ["h:What's different now", "beat:b", "p:", "h:Why I keep abandoning blogs", "p:right under the heading", "beat:a", "p:"]);
  });

  test("new sections get ids; an empty draft becomes just the outline; a repeated id is a new section", () => {
    counter = 0;
    const next = applyOutline(doc({ type: "paragraph" }), [{ heading: "One", points: [] }, { heading: "Two", points: ["x"] }], ids);
    assert.deepEqual(shape(next), ["h:One", "beat:n1", "p:", "h:Two", "beat:n2", "p:"]);
    const twice = applyOutline(next, [{ id: "n1", heading: "One", points: [] }, { id: "n1", heading: "One again", points: [] }], ids);
    assert.deepEqual(shape(twice), ["h:One", "beat:n1", "p:", "h:One again", "beat:n3", "p:"]);
  });

  test("notes from before ids existed get one, and the heading before a note is its heading", () => {
    counter = 0;
    const old = doc({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Old" }] }, { type: "beat", content: [p("a")] });
    const fixed = withBeatIds(old, ids);
    assert.deepEqual(outlineFromDoc(fixed), [{ id: "n1", heading: "Old", points: ["a"] }]);
    assert.equal(withBeatIds(fixed, ids), fixed);
  });

  test("Markdown for the assistant's instructions names each section's id", () => {
    assert.equal(outlineMarkdown(outline), "1. Why I keep abandoning blogs (id: a)\n   - four tries in ten years\n   - the setup was the fun part\n2. What's different now (id: b)");
  });

  test("a half-streamed tool input keeps the sections that have a heading", () => {
    assert.deepEqual(partialOutline({ sections: [{ id: "a", heading: "One", points: ["a", ""] }, { heading: "" }, { points: ["x"] }, { heading: "Tw" }] }), [
      { id: "a", heading: "One", points: ["a"] },
      { heading: "Tw", points: [] },
    ]);
    assert.equal(partialOutline(undefined), null);
  });

  test("the schema refuses empty headings, odd ids and too many sections", () => {
    assert.ok(!outlineSchema.safeParse([{ heading: "  ", points: [] }]).success);
    assert.ok(!outlineSchema.safeParse([{ id: "no spaces please", heading: "x", points: [] }]).success);
    assert.ok(!outlineSchema.safeParse(Array.from({ length: 21 }, () => ({ heading: "x", points: [] }))).success);
    assert.ok(outlineSchema.safeParse(outline).success);
  });
});

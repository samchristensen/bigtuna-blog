import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getSchema } from "@tiptap/core";
import { Transform } from "@tiptap/pm/transform";
import StarterKit from "@tiptap/starter-kit";
import { Beat } from "@/components/editor/beat";
import { checkEdits, diffSegments, editOps, locate, textAt, textblockTexts } from "./edits";
import type { JSONContent } from "./editor/schema";

const t = (text: string, marks?: string[]): JSONContent => ({ type: "text", text, ...(marks && { marks: marks.map((type) => ({ type })) }) });
const p = (...content: (string | JSONContent)[]): JSONContent => ({
  type: "paragraph",
  ...(content.length && { content: content.map((c) => (typeof c === "string" ? t(c) : c)) }),
});
const h = (text: string): JSONContent => ({ type: "heading", attrs: { level: 2 }, content: [t(text)] });
const beat = (...content: JSONContent[]): JSONContent => ({ type: "beat", attrs: { section: "a" }, content });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });

describe("textblockTexts", () => {
  test("reads paragraphs, headings, code blocks and table cells in order", () => {
    const d = doc(
      h("Title"),
      p("one ", t("two", ["bold"])),
      { type: "codeBlock", content: [t("let x = 1")] },
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [p("cell a")] }, { type: "tableCell", content: [p("cell b")] }] }] },
    );
    assert.deepEqual(textblockTexts(d), ["Title", "one two", "let x = 1", "cell a", "cell b"]);
  });

  test("a hard break reads as a newline, an empty paragraph as an empty string", () => {
    assert.deepEqual(textblockTexts(doc(p("a", { type: "hardBreak" }, "b"), p())), ["a\nb", ""]);
  });

  test("skips text inside outline notes", () => {
    assert.deepEqual(textblockTexts(doc(p("before"), beat(p("a note")), p("after"))), ["before", "after"]);
  });
});

describe("checkEdits", () => {
  const d = doc(p("I feel the I'm qualified. It was fine."), p("It was fine, really."), beat(p("only in a note")));

  test("accepts an edit that matches once", () => {
    const { ok, problems } = checkEdits(d, [{ find: "feel the", replace: "feel like" }]);
    assert.equal(ok.length, 1);
    assert.deepEqual(problems, []);
  });

  test("reports text that is not there", () => {
    const { ok, problems } = checkEdits(d, [{ find: "absent words", replace: "x" }]);
    assert.equal(ok.length, 0);
    assert.equal(problems.length, 1);
    assert.equal(problems[0].find, "absent words");
    assert.match(problems[0].reason, /^Not found/);
  });

  test("reports ambiguity within a block and across blocks", () => {
    const within = checkEdits(doc(p("a cat and a cat")), [{ find: "cat", replace: "dog" }]);
    assert.match(within.problems[0].reason, /2 times/);
    const across = checkEdits(d, [{ find: "It was fine", replace: "It was ok" }]);
    assert.equal(across.ok.length, 0);
    assert.match(across.problems[0].reason, /2 times/);
  });

  test("refuses an edit that changes nothing", () => {
    const { ok, problems } = checkEdits(d, [{ find: "feel", replace: "feel" }]);
    assert.equal(ok.length, 0);
    assert.equal(problems.length, 1);
  });

  test("an overlap with an earlier edit is a problem; separate edits in one block are fine", () => {
    const text = doc(p("alpha beta gamma delta"));
    const overlap = checkEdits(text, [
      { find: "alpha beta", replace: "A B" },
      { find: "beta gamma", replace: "B G" },
    ]);
    assert.equal(overlap.ok.length, 1);
    assert.equal(overlap.problems.length, 1);
    assert.match(overlap.problems[0].reason, /Overlaps/);
    const apart = checkEdits(text, [
      { find: "alpha", replace: "A" },
      { find: "delta", replace: "D" },
    ]);
    assert.equal(apart.ok.length, 2);
    assert.deepEqual(apart.problems, []);
  });

  test("text only inside an outline note is not found", () => {
    assert.match(checkEdits(d, [{ find: "only in a note", replace: "x" }]).problems[0].reason, /^Not found/);
  });

  test("a quote spanning two paragraphs is not found", () => {
    const { ok, problems } = checkEdits(doc(p("first paragraph."), p("second paragraph.")), [{ find: "paragraph. second", replace: "x" }]);
    assert.equal(ok.length, 0);
    assert.match(problems[0].reason, /^Not found/);
  });
});

describe("diffSegments", () => {
  const cases: [string, string][] = [
    ["I feel the I'm qualified", "I feel like I'm qualified"],
    ["hello world", "hello, world."],
    ["remove this word please", "remove word please"],
    ["some text", ""],
    ["", "new text"],
    ["same", "same"],
    ["café au lait", "cafés au lait!"],
    ["日本語のテキスト", "日本語の文章"],
    ["it's fine", "it’s fine"],
    ["a  b", "a b"],
    ["emoji 🙂 here", "emoji 🙃 here"],
    ["the the cat", "the cat"],
    ["one two three four", "four three two one"],
  ];

  test("same+del is the before text, same+ins is the after text", () => {
    for (const [before, after] of cases) {
      const segs = diffSegments(before, after);
      assert.equal(segs.filter((s) => s.kind !== "ins").map((s) => s.text).join(""), before, `before: ${before} -> ${after}`);
      assert.equal(segs.filter((s) => s.kind !== "del").map((s) => s.text).join(""), after, `after: ${before} -> ${after}`);
    }
  });

  test("adding a period is one insertion", () => {
    assert.deepEqual(diffSegments("It works", "It works."), [
      { kind: "same", text: "It works" },
      { kind: "ins", text: "." },
    ]);
  });

  test("swapping a word deletes it and inserts the new one, keeping the rest", () => {
    assert.deepEqual(diffSegments("I feel the I'm qualified", "I feel like I'm qualified"), [
      { kind: "same", text: "I feel " },
      { kind: "del", text: "the" },
      { kind: "ins", text: "like" },
      { kind: "same", text: " I'm qualified" },
    ]);
  });
});

describe("against a ProseMirror document", () => {
  const schema = getSchema([StarterKit, Beat]);
  const make = (json: JSONContent) => schema.nodeFromJSON(json);
  const d = make(doc(p("Intro line."), beat(p("a note about cats")), p("I feel the ", t("brave", ["bold"]), " I'm qualified"), p("Last cat.")));

  test("locate finds the one occurrence with exact positions", () => {
    const find = "feel the brave I'm";
    const at = locate(d, find);
    assert.ok(typeof at === "object");
    assert.equal(d.textBetween(at.from, at.to), find);
  });

  test("locate says missing or ambiguous, and skips outline notes", () => {
    assert.equal(locate(d, "nope"), "missing");
    assert.equal(locate(d, "a note about"), "missing");
    assert.equal(locate(make(doc(p("cat one"), p("cat two"))), "cat"), "ambiguous");
    // "cat" is in the note and in "Last cat.": only the latter counts
    assert.ok(typeof locate(d, "cat") === "object");
  });

  test("textAt reads inside one text block only", () => {
    const at = locate(d, "Last cat.") as { from: number; to: number };
    assert.equal(textAt(d, at.from, at.to), "Last cat.");
    // across two paragraphs
    const first = locate(d, "Intro") as { from: number; to: number };
    assert.equal(textAt(d, first.from, at.to), null);
    // inside the outline note
    let notePos = -1;
    d.descendants((n, pos) => {
      if (n.type.name === "beat") notePos = pos;
    });
    assert.equal(textAt(d, notePos + 2, notePos + 4), null);
  });

  test("editOps turn the quoted text into the replacement and keep formatting", () => {
    const find = "feel the brave I'm";
    const replace = "feel like brave I'm";
    const at = locate(d, find) as { from: number; to: number };
    const tr = new Transform(d);
    for (const op of editOps(at.from, find, replace)) {
      if (op.kind === "del") tr.delete(tr.mapping.map(op.from), tr.mapping.map(op.to));
      else {
        const pos = tr.mapping.map(op.at);
        tr.insert(pos, schema.text(op.text, tr.doc.resolve(pos).marks()));
      }
    }
    assert.deepEqual(textblockTexts(tr.doc.toJSON()), ["Intro line.", "I feel like brave I'm qualified", "Last cat."]);
    // "brave" is still bold
    let bold = "";
    tr.doc.descendants((n) => {
      if (n.isText && n.marks.some((m) => m.type.name === "bold")) bold += n.text;
    });
    assert.equal(bold, "brave");
  });
});

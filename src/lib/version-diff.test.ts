import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { JSONContent } from "./editor/schema";
import { diffDocs, type DiffRow, type VersionText } from "./version-diff";

const p = (s: string): JSONContent => ({ type: "paragraph", content: [{ type: "text", text: s }] });
const h = (level: number, s: string): JSONContent => ({ type: "heading", attrs: { level }, content: [{ type: "text", text: s }] });
const v = (content: JSONContent[], title = "Title", description = ""): VersionText => ({ title, description, content: { type: "doc", content } });
const kinds = (rows: DiffRow[]) => rows.map((r) => r.kind);
const body = (rows: DiffRow[]) => rows.filter((r) => r.block !== "title" && r.block !== "description");

describe("diffDocs", () => {
  test("identical documents are all same", () => {
    const d = v([h(2, "Intro"), p("one two three"), p("four five six")]);
    const rows = diffDocs(d, d);
    assert.ok(rows.every((r) => r.kind === "same"));
    assert.equal(rows.length, 4);
  });

  test("a changed word is one changed row with the word diff", () => {
    const rows = body(diffDocs(v([p("keep me"), p("the quick brown fox")]), v([p("keep me"), p("the quick red fox")])));
    assert.deepEqual(kinds(rows), ["same", "changed"]);
    assert.deepEqual(rows[1].segments, [
      { kind: "same", text: "the quick " },
      { kind: "del", text: "brown" },
      { kind: "ins", text: "red" },
      { kind: "same", text: " fox" },
    ]);
    assert.equal(rows[1].text, "the quick red fox");
  });

  test("an inserted paragraph is one added row", () => {
    const rows = body(diffDocs(v([p("alpha one"), p("omega two")]), v([p("alpha one"), p("middle thing"), p("omega two")])));
    assert.deepEqual(kinds(rows), ["same", "added", "same"]);
    assert.equal(rows[1].text, "middle thing");
  });

  test("a deleted paragraph is one removed row", () => {
    const rows = body(diffDocs(v([p("alpha one"), p("middle thing"), p("omega two")]), v([p("alpha one"), p("omega two")])));
    assert.deepEqual(kinds(rows), ["same", "removed", "same"]);
    assert.equal(rows[1].text, "middle thing");
  });

  test("a heading level change is a changed row that remembers the old level", () => {
    const rows = body(diffDocs(v([h(2, "Section")]), v([h(3, "Section")])));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, "changed");
    assert.equal(rows[0].level, 3);
    assert.deepEqual(rows[0].was, { block: "heading", level: 2 });
  });

  test("outline notes are ignored", () => {
    const beat: JSONContent = { type: "beat", attrs: { section: "a" }, content: [p("cover the history")] };
    const rows = diffDocs(v([p("text here"), beat]), v([p("text here"), { ...beat, content: [p("something else")] }]));
    assert.ok(rows.every((r) => r.kind === "same"));
    assert.equal(body(rows).length, 1);
  });

  test("images read as a placeholder", () => {
    const img: JSONContent = { type: "image", attrs: { src: "/media/2026-01/a.png", alt: "A tuna" } };
    const rows = body(diffDocs(v([p("before it")]), v([p("before it"), img])));
    assert.deepEqual(kinds(rows), ["same", "added"]);
    assert.equal(rows[1].block, "media");
    assert.equal(rows[1].text, "[Image: A tuna]");
  });

  test("with no earlier version everything is added", () => {
    const rows = diffDocs(null, v([h(2, "Hi"), p("some text")], "My post", "About"));
    assert.ok(rows.every((r) => r.kind === "added"));
    assert.deepEqual(rows.map((r) => r.block), ["title", "description", "heading", "paragraph"]);
  });

  test("a dissimilar replacement stays removed + added", () => {
    const rows = body(diffDocs(v([p("completely different sentence here")]), v([p("nothing shared at all")])));
    assert.deepEqual(kinds(rows), ["removed", "added"]);
  });

  test("list items, quotes and tables get their block kind", () => {
    const list: JSONContent = { type: "bulletList", content: [{ type: "listItem", content: [p("item")] }] };
    const quote: JSONContent = { type: "blockquote", content: [p("said")] };
    const table: JSONContent = { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [p("cell")] }] }] };
    assert.deepEqual(body(diffDocs(null, v([list, quote, table]))).map((r) => r.block), ["list", "quote", "table"]);
  });

  test("a title change is a changed title row, and an empty description is omitted", () => {
    const rows = diffDocs(v([p("same")], "Old title"), v([p("same")], "New title"));
    assert.equal(rows[0].block, "title");
    assert.equal(rows[0].kind, "changed");
    assert.ok(!rows.some((r) => r.block === "description"));
  });
});

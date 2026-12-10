import assert from "node:assert/strict";
import { test } from "node:test";
import { paginate, parsePage } from "./paginate";

const items = Array.from({ length: 23 }, (_, i) => i + 1);

test("pages of the given size, the last one short", () => {
  assert.deepEqual(paginate(items, 1, 10), { items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], page: 1, pages: 3 });
  assert.deepEqual(paginate(items, 3, 10), { items: [21, 22, 23], page: 3, pages: 3 });
});

test("a page past the end shows the last page; below 1 shows the first", () => {
  assert.equal(paginate(items, 99, 10).page, 3);
  assert.equal(paginate(items, 0, 10).page, 1);
});

test("an empty list is one empty page", () => {
  assert.deepEqual(paginate([], 2, 10), { items: [], page: 1, pages: 1 });
});

test("?page= accepts whole numbers from 1 up, anything else is page 1", () => {
  assert.equal(parsePage("4"), 4);
  for (const raw of [null, undefined, "", "0", "-2", "2.5", "abc", "1e3x"]) assert.equal(parsePage(raw), 1, String(raw));
});

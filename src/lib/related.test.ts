import assert from "node:assert/strict";
import { test } from "node:test";
import type { Post } from "@/content/types";
import { relatedPosts } from "./related";

const post = (slug: string, tags: string[]): Post => ({ slug, title: slug, description: "", date: "2026-11-01", tags, visibility: "public", minutes: 1 });

// Newest first, as listVisiblePosts returns them.
const all = [post("new", ["life"]), post("rust-2", ["rust", "cli"]), post("current", ["rust", "cli"]), post("rust-1", ["rust"]), post("old", [])];

test("shared tags first, then newest; never the post itself", () => {
  assert.deepEqual(relatedPosts(all[2], all, 3).map((p) => p.slug), ["rust-2", "rust-1", "new"]);
});

test("excluded slugs (series parts) are left out, and the limit holds", () => {
  assert.deepEqual(relatedPosts(all[2], all, 2, ["rust-2"]).map((p) => p.slug), ["rust-1", "new"]);
});

test("a post without tags gets the newest posts", () => {
  assert.deepEqual(relatedPosts(post("x", []), all, 2).map((p) => p.slug), ["new", "rust-2"]);
});

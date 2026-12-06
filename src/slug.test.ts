import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { slugify, uniqueSlug } from "./slug";

describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    assert.equal(slugify("My Project 2!"), "my-project-2");
    assert.equal(slugify("Green VIEW Tower!!"), "green-view-tower");
  });
  it("collapses and trims hyphens", () => {
    assert.equal(slugify("  A--B "), "a-b");
  });
  it("falls back when nothing is left", () => {
    assert.equal(slugify(""), "project");
    assert.equal(slugify("নির্মাণ"), "project");
  });
});

describe("uniqueSlug", () => {
  it("adds a numeric suffix until free", async () => {
    const taken = new Set(["a", "a-2"]);
    assert.equal(await uniqueSlug("a", async (s) => taken.has(s)), "a-3");
    assert.equal(await uniqueSlug("b", async (s) => taken.has(s)), "b");
  });
});

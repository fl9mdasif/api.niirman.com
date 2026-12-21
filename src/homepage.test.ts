import assert from "node:assert/strict";
import { test } from "node:test";
import { heroInputSchema, statsInputSchema } from "./routes/homepage";

const slide = { imageSrc: "/a.webp", imageAlt: "", title: "Hi", description: "", vertical: "top", horizontal: "right" };

test("hero takes at most five slides with a known text position", () => {
  assert.equal(heroInputSchema.safeParse({ slides: [slide] }).success, true);
  assert.equal(heroInputSchema.safeParse({ slides: Array(6).fill(slide) }).success, false);
  assert.equal(heroInputSchema.safeParse({ slides: [{ ...slide, vertical: "up" }] }).success, false);
});

test("stats take at most four whole, labelled numbers", () => {
  const stat = { value: 12, suffix: "+", label: "Years" };
  assert.equal(statsInputSchema.safeParse({ stats: [stat] }).success, true);
  assert.equal(statsInputSchema.safeParse({ stats: [{ ...stat, value: 1.5 }] }).success, false);
  assert.equal(statsInputSchema.safeParse({ stats: Array(5).fill(stat) }).success, false);
});

import { Router } from "express";
import { z } from "zod";
import { requireAdminSecret } from "../admin-auth";
import { db } from "../db";
import { HERO_SLIDE_LIMIT, HOME_STAT_LIMIT, heroSlideSchema, homeStatSchema } from "../schemas/homepage";

export const homepage = Router();

export const heroInputSchema = z.object({
  slides: z
    .array(
      heroSlideSchema.extend({
        imageSrc: z.string().trim().min(1).max(500),
        imageAlt: z.string().trim().max(200),
        title: z.string().trim().max(80),
        description: z.string().trim().max(160),
      }),
    )
    .max(HERO_SLIDE_LIMIT),
});

export const statsInputSchema = z.object({
  stats: z
    .array(homeStatSchema.extend({ value: z.number().int().min(0).max(1_000_000_000), suffix: z.string().trim().max(6), label: z.string().trim().min(1).max(60) }))
    .max(HOME_STAT_LIMIT),
});

async function readHomepage(database: NonNullable<typeof db>) {
  const [slides, stats] = await Promise.all([
    database.heroSlide.findMany({ orderBy: { position: "asc" } }),
    database.homeStat.findMany({ orderBy: { position: "asc" } }),
  ]);
  return {
    slides: slides.map(({ imageSrc, imageAlt, title, description, vertical, horizontal }) => ({ imageSrc, imageAlt, title, description, vertical, horizontal })),
    stats: stats.map(({ value, suffix, label }) => ({ value, suffix, label })),
  };
}

// Public, and also what the dashboard reads: nothing here is private.
homepage.get("/homepage", async (_req, res, next) => {
  try {
    res.json(db ? await readHomepage(db) : { slides: [], stats: [] });
  } catch (error) {
    next(error);
  }
});

// Each save replaces the whole set; a slide's or number's position is its place in the list.
homepage.put("/admin/homepage/hero", requireAdminSecret, async (req, res, next) => {
  const result = heroInputSchema.safeParse(req.body);
  if (!result.success) { res.status(400).json({ ok: false, issues: result.error.issues }); return; }
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    await db.$transaction([
      db.heroSlide.deleteMany(),
      db.heroSlide.createMany({ data: result.data.slides.map((slide, position) => ({ ...slide, position })) }),
    ]);
    res.json(await readHomepage(db));
  } catch (error) {
    next(error);
  }
});

homepage.put("/admin/homepage/stats", requireAdminSecret, async (req, res, next) => {
  const result = statsInputSchema.safeParse(req.body);
  if (!result.success) { res.status(400).json({ ok: false, issues: result.error.issues }); return; }
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    await db.$transaction([
      db.homeStat.deleteMany(),
      db.homeStat.createMany({ data: result.data.stats.map((stat, position) => ({ ...stat, position })) }),
    ]);
    res.json(await readHomepage(db));
  } catch (error) {
    next(error);
  }
});

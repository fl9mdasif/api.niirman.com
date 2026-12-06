import { Router } from "express";
import { db } from "../db";
import { products as placeholderProducts, projects as placeholderProjects } from "../data/placeholders";
import { toProduct, toProject } from "../data/map";

/** `?featured=true` keeps only featured items; anything else returns the full list. */
const featuredOnly = (query: unknown) => query === "true";

export const catalog = Router();

catalog.get("/products", async (req, res, next) => {
  try {
    const onlyFeatured = featuredOnly(req.query.featured);
    if (db) {
      const rows = await db.product.findMany({
        where: onlyFeatured ? { featured: true } : undefined,
        orderBy: { createdAt: "desc" },
      });
      res.json(rows.map(toProduct));
      return;
    }
    res.json(onlyFeatured ? placeholderProducts.filter((p) => p.featured) : placeholderProducts);
  } catch (error) {
    next(error);
  }
});

catalog.get("/projects", async (req, res, next) => {
  try {
    const onlyFeatured = featuredOnly(req.query.featured);
    if (db) {
      const rows = await db.project.findMany({
        where: onlyFeatured ? { featured: true } : undefined,
        orderBy: { createdAt: "desc" },
      });
      res.json(rows.map(toProject));
      return;
    }
    res.json(onlyFeatured ? placeholderProjects.filter((p) => p.featured) : placeholderProjects);
  } catch (error) {
    next(error);
  }
});

// One product/project by slug, for its own page. 404 when there is no match.
catalog.get("/products/:slug", async (req, res, next) => {
  try {
    if (db) {
      const row = await db.product.findUnique({ where: { slug: req.params.slug } });
      if (!row) {
        res.status(404).json({ ok: false, error: "Not found" });
        return;
      }
      res.json(toProduct(row));
      return;
    }
    const match = placeholderProducts.find((p) => p.slug === req.params.slug);
    if (!match) {
      res.status(404).json({ ok: false, error: "Not found" });
      return;
    }
    res.json(match);
  } catch (error) {
    next(error);
  }
});

catalog.get("/projects/:slug", async (req, res, next) => {
  try {
    if (db) {
      const row = await db.project.findUnique({ where: { slug: req.params.slug } });
      if (!row) {
        res.status(404).json({ ok: false, error: "Not found" });
        return;
      }
      res.json(toProject(row));
      return;
    }
    const match = placeholderProjects.find((p) => p.slug === req.params.slug);
    if (!match) {
      res.status(404).json({ ok: false, error: "Not found" });
      return;
    }
    res.json(match);
  } catch (error) {
    next(error);
  }
});

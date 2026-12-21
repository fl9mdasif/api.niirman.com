import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireAdminSecret } from "../admin-auth";
import {
  categoryInputSchema,
  imageAspectToDb,
  productInputSchema,
  projectInputSchema,
  toDbEnum,
  type ProductInput,
  type ProjectInput,
} from "../admin-input";
import { db } from "../db";
import { toCategory, toProduct, toProject } from "../data/map";
import { slugify, uniqueSlug } from "../slug";

export const admin = Router();
admin.use("/admin", requireAdminSecret);

function requireDb(res: import("express").Response) {
  if (db) return db;
  res.status(503).json({ ok: false, error: "No database configured (DATABASE_URL is unset)" });
  return null;
}

const toProductRow = (input: ProductInput) => ({
  slug: input.slug,
  categorySlug: input.category,
  name: input.name,
  brand: input.brands[0]!.name,
  brandsJson: input.brands,
  description: input.description,
  price: input.price,
  unit: input.unit,
  minOrder: input.minOrder,
  deliveryArea: input.deliveryArea,
  badge: (input.badge ? toDbEnum(input.badge) : null) as never,
  imageSrc: input.imageSrc,
  imageAlt: input.imageAlt,
  featured: input.featured,
});

const toProjectRow = (input: ProjectInput) => ({
  slug: input.slug,
  name: input.name,
  location: input.location,
  description: input.description,
  status: input.status,
  type: input.type,
  landKatha: input.landKatha,
  floors: input.floors,
  imageSrc: input.imageSrc,
  imageAlt: input.imageAlt,
  imageAspect: imageAspectToDb[input.imageAspect] as never,
  galleryJson: input.gallery,
  featured: input.featured,
});

/** Normalises the typed slug (or the name when blank) and makes it unique among projects. */
const resolveProjectSlug = (database: NonNullable<typeof db>, input: ProjectInput, excludeId?: string) =>
  uniqueSlug(slugify(input.slug || input.name), async (slug) => {
    const found = await database.project.findUnique({ where: { slug }, select: { id: true } });
    return found !== null && found.id !== excludeId;
  });

const categoryExists = async (database: NonNullable<typeof db>, slug: string) =>
  (await database.category.findUnique({ where: { slug }, select: { id: true } })) !== null;

/** Prisma's "unique constraint failed" code, almost always a duplicate slug here. */
const isUniqueConflict = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

// --- Categories ---------------------------------------------------------------

admin.get("/admin/categories", async (_req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const [rows, counts] = await Promise.all([
      database.category.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
      database.product.groupBy({ by: ["categorySlug"], _count: { _all: true } }),
    ]);
    const countOf = new Map(counts.map((c) => [c.categorySlug, c._count._all]));
    res.json(rows.map((row) => toCategory(row, countOf.get(row.slug) ?? 0)));
  } catch (error) {
    next(error);
  }
});

admin.post("/admin/categories", async (req, res, next) => {
  const result = categoryInputSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ ok: false, issues: result.error.issues });
    return;
  }
  try {
    const database = requireDb(res);
    if (!database) return;
    const slug = await uniqueSlug(slugify(result.data.name, "category"), async (candidate) => {
      return (await database.category.findUnique({ where: { slug: candidate }, select: { id: true } })) !== null;
    });
    const last = await database.category.aggregate({ _max: { sortOrder: true } });
    const row = await database.category.create({
      data: { slug, name: result.data.name, imageSrc: result.data.imageSrc, sortOrder: (last._max.sortOrder ?? -1) + 1 },
    });
    res.status(201).json(toCategory(row));
  } catch (error) {
    next(error);
  }
});

// The slug stays fixed on rename: products and links point at it.
admin.put("/admin/categories/:id", async (req, res, next) => {
  const result = categoryInputSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ ok: false, issues: result.error.issues });
    return;
  }
  try {
    const database = requireDb(res);
    if (!database) return;
    const row = await database.category.update({
      where: { id: req.params.id },
      data: { name: result.data.name, imageSrc: result.data.imageSrc },
    });
    res.json(toCategory(row));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(404).json({ ok: false, error: "Not found" });
      return;
    }
    next(error);
  }
});

admin.delete("/admin/categories/:id", async (req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const row = await database.category.findUnique({ where: { id: req.params.id } });
    if (!row) {
      res.status(404).json({ ok: false, error: "Not found" });
      return;
    }
    const inUse = await database.product.count({ where: { categorySlug: row.slug } });
    if (inUse > 0) {
      res.status(409).json({ ok: false, error: `${inUse} product(s) still use this category. Move or delete them first.` });
      return;
    }
    await database.category.delete({ where: { id: row.id } });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

// --- Products ---------------------------------------------------------------

admin.get("/admin/products", async (_req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const rows = await database.product.findMany({ orderBy: { createdAt: "desc" } });
    res.json(rows.map(toProduct));
  } catch (error) {
    next(error);
  }
});

admin.post("/admin/products", async (req, res, next) => {
  const result = productInputSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ ok: false, issues: result.error.issues });
    return;
  }
  try {
    const database = requireDb(res);
    if (!database) return;
    if (!(await categoryExists(database, result.data.category))) {
      res.status(400).json({ ok: false, error: "That category does not exist" });
      return;
    }
    const row = await database.product.create({ data: toProductRow(result.data) });
    res.status(201).json(toProduct(row));
  } catch (error) {
    if (isUniqueConflict(error)) {
      res.status(409).json({ ok: false, error: "That slug is already in use" });
      return;
    }
    next(error);
  }
});

admin.put("/admin/products/:id", async (req, res, next) => {
  const result = productInputSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ ok: false, issues: result.error.issues });
    return;
  }
  try {
    const database = requireDb(res);
    if (!database) return;
    if (!(await categoryExists(database, result.data.category))) {
      res.status(400).json({ ok: false, error: "That category does not exist" });
      return;
    }
    const row = await database.product.update({ where: { id: req.params.id }, data: toProductRow(result.data) });
    res.json(toProduct(row));
  } catch (error) {
    if (isUniqueConflict(error)) {
      res.status(409).json({ ok: false, error: "That slug is already in use" });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(404).json({ ok: false, error: "Not found" });
      return;
    }
    next(error);
  }
});

admin.delete("/admin/products/:id", async (req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    await database.product.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(404).json({ ok: false, error: "Not found" });
      return;
    }
    next(error);
  }
});

// --- Projects ----------------------------------------------------------------

const projectOrderSchema = z.object({ ids: z.array(z.string().min(1)).min(1).max(500) });

// Registered before "/admin/projects/:id", which would otherwise take "order" for an id.
admin.put("/admin/projects/order", async (req, res, next) => {
  const result = projectOrderSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ ok: false, issues: result.error.issues });
    return;
  }
  try {
    const database = requireDb(res);
    if (!database) return;
    await database.$transaction(
      result.data.ids.map((id, sortOrder) => database.project.updateMany({ where: { id }, data: { sortOrder } })),
    );
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

admin.get("/admin/projects", async (_req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const rows = await database.project.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] });
    res.json(rows.map(toProject));
  } catch (error) {
    next(error);
  }
});

admin.post("/admin/projects", async (req, res, next) => {
  const result = projectInputSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ ok: false, issues: result.error.issues });
    return;
  }
  try {
    const database = requireDb(res);
    if (!database) return;
    const slug = await resolveProjectSlug(database, result.data);
    const row = await database.project.create({ data: { ...toProjectRow(result.data), slug } });
    res.status(201).json(toProject(row));
  } catch (error) {
    if (isUniqueConflict(error)) {
      res.status(409).json({ ok: false, error: "That slug is already in use" });
      return;
    }
    next(error);
  }
});

admin.put("/admin/projects/:id", async (req, res, next) => {
  const result = projectInputSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ ok: false, issues: result.error.issues });
    return;
  }
  try {
    const database = requireDb(res);
    if (!database) return;
    const slug = await resolveProjectSlug(database, result.data, req.params.id);
    const row = await database.project.update({ where: { id: req.params.id }, data: { ...toProjectRow(result.data), slug } });
    res.json(toProject(row));
  } catch (error) {
    if (isUniqueConflict(error)) {
      res.status(409).json({ ok: false, error: "That slug is already in use" });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(404).json({ ok: false, error: "Not found" });
      return;
    }
    next(error);
  }
});

admin.delete("/admin/projects/:id", async (req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    await database.project.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(404).json({ ok: false, error: "Not found" });
      return;
    }
    next(error);
  }
});

// --- Leads (read-only: the public /leads route creates them) -----------------

admin.get("/admin/leads", async (_req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const rows = await database.orderLead.findMany({ orderBy: { createdAt: "desc" } });
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

admin.delete("/admin/leads/:id", async (req, res, next) => {
  try {
    const database = requireDb(res);
    if (!database) return;
    const linked = await database.order.count({ where: { sourceOrderLeadId: req.params.id } });
    if (linked > 0) {
      res.status(409).json({ ok: false, error: "This lead has linked orders and cannot be deleted" });
      return;
    }
    await database.orderLead.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      res.status(404).json({ ok: false, error: "Not found" });
      return;
    }
    next(error);
  }
});

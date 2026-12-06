import { Router, type Request, type Response } from "express";
import { Prisma, type CalculatorRateItem } from "@prisma/client";
import { z } from "zod";
import {
  calculatorInputSchema, profileSchema, rateBookSchema,
  type CalculatorProfileInput, type CalculatorRateBookInput,
} from "../calculator-schema/calculator";
import { requireAdminSecret } from "../admin-auth";
import { db } from "../db";

export const calculator = Router();

function toBook(row: Prisma.CalculatorRateBookGetPayload<{ include: { items: true } }>): CalculatorRateBookInput {
  return {
    version: row.version, districtCode: row.districtCode,
    effectiveAt: row.effectiveAt.toISOString(), reviewAt: row.reviewAt.toISOString(),
    items: row.items.map((item) => ({
      code: item.code, category: item.category, labelEn: item.labelEn, labelBn: item.labelBn,
      spec: item.spec, unit: item.unit, unitRateBDT: item.unitRateBDT.toString(),
      mode: item.mode as "ITEMIZED" | "COMPOSITE",
      includes: item.includes as CalculatorRateBookInput["items"][number]["includes"],
      sourceRef: item.sourceRef, sourceDate: item.sourceDate.toISOString().slice(0, 10),
    })),
  };
}

function toProfile(row: Prisma.CalculatorProfileGetPayload<object>): CalculatorProfileInput {
  return {
    version: row.version, rateBookVersion: row.rateBookVersion, districtCode: row.districtCode,
    buildingType: row.buildingType as CalculatorProfileInput["buildingType"],
    structure: row.structure as CalculatorProfileInput["structure"],
    foundation: row.foundation as CalculatorProfileInput["foundation"],
    finish: row.finish as CalculatorProfileInput["finish"], scope: row.scope as CalculatorProfileInput["scope"],
    floorMin: row.floorMin, floorMax: row.floorMax,
    areaMinSqft: row.areaMinSqft.toString(), areaMaxSqft: row.areaMaxSqft.toString(),
    effectiveAt: row.effectiveAt.toISOString(), reviewAt: row.reviewAt.toISOString(),
    engineerApproval: row.engineerApproval, referenceBOQ: row.referenceBOQ,
    rules: row.rulesJson as CalculatorProfileInput["rules"],
  };
}

function badInput(res: Response, issues: unknown) { res.status(422).json({ ok: false, issues }); }
function hasDuplicates(values: string[]) { return new Set(values).size !== values.length; }
function validDates(effectiveAt: string, reviewAt: string) { return new Date(reviewAt).getTime() > new Date(effectiveAt).getTime(); }
function dhakaDay() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return new Date(`${part("year")}-${part("month")}-${part("day")}T00:00:00.000Z`);
}
const prohibitedCharge = /commission|profit|margin|management (?:charge|fee)|service fee|design (?:fee|charge)|consultancy (?:fee|charge)|niirman (?:fee|charge)|কমিশন|লাভ|সার্ভিস ফি|ডিজাইন ফি|পরামর্শ ফি/i;

function validateRules(rules: CalculatorProfileInput["rules"], items: CalculatorRateItem[]): string | null {
  const rates = new Map(items.map((item) => [item.code, item]));
  const packages = new Map<string, { mode: string; compositeCount: number }>();
  for (const rule of rules) {
    const rate = rates.get(rule.itemCode);
    if (!rate) return `No published rate for ${rule.itemCode}.`;
    const includes = rate.includes as CalculatorRateBookInput["items"][number]["includes"];
    if (includes.waste && Number(rule.wastePct) > 0) return `${rule.itemCode} already includes waste in its rate.`;
    if (rule.packSize && (rate.mode !== "ITEMIZED" || !includes.materials)) return `Pack rounding is only for itemized purchase materials: ${rule.itemCode}.`;
    const packageState = packages.get(rule.workPackage);
    if (packageState && packageState.mode !== rate.mode) return `Itemized and composite costs overlap in ${rule.workPackage}.`;
    if (packageState && rate.mode === "COMPOSITE" && packageState.compositeCount > 0) return `Multiple installed-work allowances overlap in ${rule.workPackage}.`;
    packages.set(rule.workPackage, { mode: rate.mode, compositeCount: (packageState?.compositeCount ?? 0) + (rate.mode === "COMPOSITE" ? 1 : 0) });
  }
  return null;
}

calculator.get("/calculator/config", async (_req, res, next) => {
  try {
    const now = dhakaDay();
    const books = db ? await db.calculatorRateBook.findMany({ where: { status: "published", effectiveAt: { lte: now }, reviewAt: { gt: now } }, select: { districtCode: true, version: true, effectiveAt: true }, orderBy: { effectiveAt: "desc" } }) : [];
    res.json({ currency: "BDT", publishedDistricts: [...new Set(books.map((book) => book.districtCode))], rateBooks: books });
  } catch (error) { next(error); }
});

calculator.use("/admin/calculator", requireAdminSecret);

/** Internal data resolution for apps/web's authoritative calculation. */
calculator.post("/admin/calculator/resolve", async (req, res, next) => {
  const parsed = z.object({
    input: calculatorInputSchema,
    totalGrossSqft: z.string().regex(/^\d+(?:\.\d{1,4})?$/),
    normalFloors: z.number().int().min(1).max(100),
  }).safeParse(req.body);
  if (!parsed.success) { badInput(res, parsed.error.issues); return; }
  try {
    const { input, totalGrossSqft, normalFloors } = parsed.data;
    const now = dhakaDay();
    const bookRow = db ? await db.calculatorRateBook.findFirst({
      where: { districtCode: input.districtCode.toUpperCase(), status: "published", effectiveAt: { lte: now }, reviewAt: { gt: now } },
      include: { items: true }, orderBy: { effectiveAt: "desc" },
    }) : null;
    const profileRow = db && bookRow && input.building.foundation !== "unknown" ? await db.calculatorProfile.findFirst({
      where: {
        districtCode: input.districtCode.toUpperCase(), rateBookVersion: bookRow.version, status: "published", effectiveAt: { lte: now }, reviewAt: { gt: now },
        buildingType: input.building.type, structure: input.building.structure, foundation: input.building.foundation,
        finish: input.building.finish, scope: input.building.scope,
        floorMin: { lte: normalFloors }, floorMax: { gte: normalFloors },
        areaMinSqft: { lte: totalGrossSqft }, areaMaxSqft: { gte: totalGrossSqft },
      }, orderBy: { effectiveAt: "desc" },
    }) : null;
    res.setHeader("Cache-Control", "no-store");
    res.json({ book: bookRow ? toBook(bookRow) : null, profile: profileRow ? toProfile(profileRow) : null });
  } catch (error) { next(error); }
});

calculator.get("/admin/calculator/rate-books", async (_req, res, next) => {
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    res.json(await db.calculatorRateBook.findMany({ include: { _count: { select: { items: true } } }, orderBy: { createdAt: "desc" } }));
  } catch (error) { next(error); }
});
calculator.get("/admin/calculator/profiles", async (_req, res, next) => {
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    res.json(await db.calculatorProfile.findMany({ orderBy: { createdAt: "desc" } }));
  } catch (error) { next(error); }
});
calculator.get("/admin/calculator/audit", async (_req, res, next) => {
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    res.json(await db.calculatorAudit.findMany({ take: 100, orderBy: { createdAt: "desc" } }));
  } catch (error) { next(error); }
});
calculator.get("/admin/calculator/rate-books/:id", async (req, res, next) => {
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    const row = await db.calculatorRateBook.findUnique({ where: { id: req.params.id }, include: { items: true } });
    if (!row) { res.sendStatus(404); return; }
    res.json({ ...row, input: toBook(row) });
  } catch (error) { next(error); }
});
calculator.get("/admin/calculator/profiles/:id", async (req, res, next) => {
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    const row = await db.calculatorProfile.findUnique({ where: { id: req.params.id } });
    if (!row) { res.sendStatus(404); return; }
    res.json({ ...row, input: toProfile(row) });
  } catch (error) { next(error); }
});

function rateItemData(input: CalculatorRateBookInput) {
  return input.items.map((item) => ({
    code: item.code, category: item.category, labelEn: item.labelEn, labelBn: item.labelBn,
    spec: item.spec, unit: item.unit, unitRateBDT: item.unitRateBDT, mode: item.mode,
    includes: item.includes, sourceRef: item.sourceRef, sourceDate: new Date(`${item.sourceDate}T00:00:00.000Z`),
  }));
}
function profileData(input: CalculatorProfileInput) {
  return {
    version: input.version, rateBookVersion: input.rateBookVersion, districtCode: input.districtCode.toUpperCase(), buildingType: input.buildingType,
    structure: input.structure, foundation: input.foundation, finish: input.finish, scope: input.scope,
    floorMin: input.floorMin, floorMax: input.floorMax, areaMinSqft: input.areaMinSqft, areaMaxSqft: input.areaMaxSqft,
    effectiveAt: new Date(input.effectiveAt), reviewAt: new Date(input.reviewAt),
    engineerApproval: input.engineerApproval, referenceBOQ: input.referenceBOQ, rulesJson: input.rules,
  };
}
function actor(req: Request) { return (req.header("x-admin-email") ?? "admin").slice(0, 200); }

calculator.post("/admin/calculator/rate-books", async (req, res, next) => {
  const parsed = rateBookSchema.safeParse(req.body);
  if (!parsed.success) { badInput(res, parsed.error.issues); return; }
  const input = parsed.data;
  if (!validDates(input.effectiveAt, input.reviewAt) || hasDuplicates(input.items.map((item) => item.code))) {
    res.status(422).json({ ok: false, error: "Review date must follow effective date; item codes must be unique." }); return;
  }
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    const row = await db.$transaction(async (tx) => {
      const created = await tx.calculatorRateBook.create({ data: { version: input.version, districtCode: input.districtCode.toUpperCase(), effectiveAt: new Date(input.effectiveAt), reviewAt: new Date(input.reviewAt), items: { create: rateItemData(input) } } });
      await tx.calculatorAudit.create({ data: { entityType: "rate-book", entityId: created.id, action: "create", actor: actor(req) } });
      return created;
    });
    res.status(201).json(row);
  } catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") { res.status(409).json({ ok: false, error: "This district/version already exists." }); return; } next(error); }
});

calculator.put("/admin/calculator/rate-books/:id", async (req, res, next) => {
  const parsed = rateBookSchema.safeParse(req.body);
  if (!parsed.success) { badInput(res, parsed.error.issues); return; }
  const input = parsed.data;
  if (!validDates(input.effectiveAt, input.reviewAt) || hasDuplicates(input.items.map((item) => item.code))) { res.status(422).json({ ok: false, error: "Invalid dates or duplicate item code." }); return; }
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    const row = await db.$transaction(async (tx) => {
      const existing = await tx.calculatorRateBook.findUnique({ where: { id: req.params.id } });
      if (!existing || existing.status !== "draft") return null;
      await tx.calculatorRateItem.deleteMany({ where: { rateBookId: existing.id } });
      const updated = await tx.calculatorRateBook.update({ where: { id: existing.id }, data: { version: input.version, districtCode: input.districtCode.toUpperCase(), effectiveAt: new Date(input.effectiveAt), reviewAt: new Date(input.reviewAt), items: { create: rateItemData(input) } } });
      await tx.calculatorAudit.create({ data: { entityType: "rate-book", entityId: existing.id, action: "update", actor: actor(req) } });
      return updated;
    });
    if (!row) { res.status(409).json({ ok: false, error: "Only existing drafts can be edited." }); return; }
    res.json(row);
  } catch (error) { next(error); }
});

calculator.post("/admin/calculator/profiles", async (req, res, next) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) { badInput(res, parsed.error.issues); return; }
  const input = parsed.data;
  if (!validDates(input.effectiveAt, input.reviewAt) || input.floorMax < input.floorMin || Number(input.areaMaxSqft) < Number(input.areaMinSqft)) { res.status(422).json({ ok: false, error: "Invalid supported range or dates." }); return; }
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    const row = await db.$transaction(async (tx) => {
      const created = await tx.calculatorProfile.create({ data: profileData(input) });
      await tx.calculatorAudit.create({ data: { entityType: "profile", entityId: created.id, action: "create", actor: actor(req) } });
      return created;
    });
    res.status(201).json(row);
  } catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") { res.status(409).json({ ok: false, error: "This district/version already exists." }); return; } next(error); }
});

calculator.put("/admin/calculator/profiles/:id", async (req, res, next) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) { badInput(res, parsed.error.issues); return; }
  const input = parsed.data;
  if (!validDates(input.effectiveAt, input.reviewAt) || input.floorMax < input.floorMin || Number(input.areaMaxSqft) < Number(input.areaMinSqft)) { res.status(422).json({ ok: false, error: "Invalid supported range or dates." }); return; }
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    const row = await db.$transaction(async (tx) => {
      const existing = await tx.calculatorProfile.findUnique({ where: { id: req.params.id } });
      if (!existing || existing.status !== "draft") return null;
      const updated = await tx.calculatorProfile.update({ where: { id: existing.id }, data: profileData(input) });
      await tx.calculatorAudit.create({ data: { entityType: "profile", entityId: existing.id, action: "update", actor: actor(req) } });
      return updated;
    });
    if (!row) { res.status(409).json({ ok: false, error: "Only existing drafts can be edited." }); return; }
    res.json(row);
  } catch (error) { next(error); }
});

calculator.post("/admin/calculator/rate-books/:id/publish", async (req, res, next) => {
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    const row = await db.$transaction(async (tx) => {
      const book = await tx.calculatorRateBook.findUnique({ where: { id: req.params.id }, include: { items: true } });
      if (!book || book.status !== "draft" || book.reviewAt <= dhakaDay() || book.items.length === 0) return null;
      if (book.items.some((item) => item.sourceDate > dhakaDay() || prohibitedCharge.test(`${item.code} ${item.labelEn} ${item.labelBn} ${item.spec}`))) return null;
      const updated = await tx.calculatorRateBook.update({ where: { id: book.id }, data: { status: "published", publishedAt: new Date(), publishedBy: actor(req) } });
      await tx.calculatorAudit.create({ data: { entityType: "rate-book", entityId: book.id, action: "publish", actor: actor(req), detail: { version: book.version } } });
      return updated;
    });
    if (!row) { res.status(409).json({ ok: false, error: "Only current drafts with rates can be published." }); return; }
    res.json(row);
  } catch (error) { next(error); }
});

calculator.post("/admin/calculator/profiles/:id/publish", async (req, res, next) => {
  try {
    if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
    const row = await db.$transaction(async (tx) => {
      const profile = await tx.calculatorProfile.findUnique({ where: { id: req.params.id } });
      if (!profile || profile.status !== "draft" || profile.reviewAt <= dhakaDay()) return null;
      const book = await tx.calculatorRateBook.findFirst({ where: { districtCode: profile.districtCode, version: profile.rateBookVersion, status: "published", reviewAt: { gt: dhakaDay() } }, include: { items: true } });
      if (!book) return null;
      const rules = profileSchema.shape.rules.safeParse(profile.rulesJson);
      if (!rules.success || validateRules(rules.data, book.items)) return null;
      const updated = await tx.calculatorProfile.update({ where: { id: profile.id }, data: { status: "published", publishedAt: new Date(), publishedBy: actor(req) } });
      await tx.calculatorAudit.create({ data: { entityType: "profile", entityId: profile.id, action: "publish", actor: actor(req), detail: { version: profile.version, rateBookVersion: book.version } } });
      return updated;
    });
    if (!row) { res.status(409).json({ ok: false, error: "Publish a current matching rate book and ensure every rule has a rate." }); return; }
    res.json(row);
  } catch (error) { next(error); }
});

for (const kind of ["rate-books", "profiles"] as const) {
  calculator.post(`/admin/calculator/${kind}/:id/archive`, async (req, res, next) => {
    try {
      if (!db) { res.status(503).json({ ok: false, error: "Database unavailable" }); return; }
      const row = await db.$transaction(async (tx) => {
        const existing = kind === "rate-books"
          ? await tx.calculatorRateBook.findUnique({ where: { id: req.params.id } })
          : await tx.calculatorProfile.findUnique({ where: { id: req.params.id } });
        if (!existing || existing.status !== "published") return null;
        const updated = kind === "rate-books"
          ? await tx.calculatorRateBook.update({ where: { id: existing.id }, data: { status: "archived" } })
          : await tx.calculatorProfile.update({ where: { id: existing.id }, data: { status: "archived" } });
        await tx.calculatorAudit.create({ data: { entityType: kind === "rate-books" ? "rate-book" : "profile", entityId: existing.id, action: "archive", actor: actor(req) } });
        return updated;
      });
      if (!row) { res.status(409).json({ ok: false, error: "Only published versions can be archived." }); return; }
      res.json(row);
    } catch (error) { next(error); }
  });
}

// Shared API contract: update the corresponding web repository schema when this shape changes.
import { z } from "zod";
import { calculatorDistrictCodes } from "./calculator-districts";

export const calculatorCategories = [
  ["site", "Site preparation", "সাইট প্রস্তুতি"],
  ["foundation", "Foundation & substructure", "ভিত্তি"],
  ["structure", "RCC superstructure", "আরসিসি কাঠামো"],
  ["masonry", "Masonry", "দেয়াল"],
  ["plaster", "Plaster & screed", "প্লাস্টার"],
  ["roof", "Roof protection", "ছাদ"],
  ["flooring", "Flooring & tiling", "মেঝে ও টাইলস"],
  ["openings", "Doors & windows", "দরজা-জানালা"],
  ["electrical", "Electrical", "বৈদ্যুতিক"],
  ["plumbing", "Plumbing", "পানি ও ড্রেনেজ"],
  ["sanitary", "Sanitary fittings", "স্যানিটারি"],
  ["kitchen", "Kitchen", "রান্নাঘর"],
  ["paint", "Painting & finishing", "রং ও ফিনিশিং"],
  ["external", "External works", "বাইরের কাজ"],
  ["optional_systems", "Optional systems", "অতিরিক্ত সিস্টেম"],
  ["labour", "Labour", "শ্রমিক"],
  ["equipment", "Equipment & temporary works", "যন্ত্রপাতি"],
  ["logistics", "Transport & handling", "পরিবহন"],
  ["reserve", "Contingency", "অতিরিক্ত বরাদ্দ"],
] as const;

export const categoryCodes = calculatorCategories.map(([code]) => code) as [string, ...string[]];
export type CategoryCode = (typeof calculatorCategories)[number][0];

/** Exact decimal strings only. Bengali digits are normalized before schema validation. */
export function normalizeDigits(value: string): string {
  return value.replace(/[০-৯]/g, (digit) => String("০১২৩৪৫৬৭৮৯".indexOf(digit)));
}

export function parseDecimalInput(raw: string): string | null {
  const value = normalizeDigits(raw.trim());
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value)) return null;
  return value.replace(/,/g, "");
}

const decimalString = z.string().transform((value, context) => {
  const normalized = parseDecimalInput(value);
  if (normalized === null || normalized.length > 32) {
    context.addIssue({ code: "custom", message: "Enter a valid decimal number" });
    return z.NEVER;
  }
  return normalized;
});
const positive = decimalString.refine((value) => Number(value) > 0 && Number(value) <= 1_000_000, "Enter a value greater than 0 and at most 1,000,000");
const nonnegative = decimalString.refine((value) => Number(value) >= 0 && Number(value) <= 100, "Enter a percentage between 0 and 100");
const areaUnit = z.enum(["sqft", "sqm", "decimal", "katha", "bigha", "acre"]);
const area = z.object({ value: positive, unit: areaUnit });
const footprint = z.discriminatedUnion("basis", [
  z.object({ basis: z.literal("explicit"), area }),
  z.object({ basis: z.literal("coverage"), percentage: positive.refine((value) => Number(value) <= 100, "Coverage cannot exceed 100%") }),
]);
const floorCount = z.union([z.number(), decimalString]).transform(Number).pipe(z.number().int().min(1).max(100));
const roomCount = z.union([z.number(), decimalString]).transform(Number).pipe(z.number().int().min(0).max(500));
const floor = z.object({ name: z.string().trim().min(1).max(60), kind: z.enum(["normal", "basement", "roof_room", "stair_headroom"]), area });
const specialFloors = z.array(floor.refine((value) => value.kind !== "normal", "Select a special floor type")).max(20).default([]);

export const calculatorInputSchema = z.object({
  locale: z.enum(["en", "bn"]),
  districtCode: z.enum(calculatorDistrictCodes),
  area: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("plot"), plot: area, footprint, normalFloors: floorCount, specialFloors }),
    z.object({ mode: z.literal("dimensions"), length: positive, width: positive, unit: z.enum(["ft", "m"]), footprint, normalFloors: floorCount, specialFloors }),
    z.object({ mode: z.literal("knownGrossArea"), gross: area, normalFloors: floorCount, specialFloors }),
    z.object({ mode: z.literal("perFloor"), floors: z.array(floor).min(1).max(100) }),
  ]),
  building: z.object({
    type: z.enum(["residential", "commercial"]),
    structure: z.enum(["rcc", "other"]),
    foundation: z.enum(["unknown", "shallow", "pile"]),
    finish: z.enum(["economy", "standard", "premium"]),
    scope: z.enum(["structure", "complete"]),
  }),
  rooms: z.object({ bedrooms: roomCount.nullable(), bathrooms: roomCount.nullable(), kitchens: roomCount.nullable() }),
  extras: z.array(z.enum(["external", "optional_systems"])).max(2),
  contingencyPct: nonnegative,
  displayCurrency: z.literal("BDT"),
}).superRefine((input, context) => {
  if (input.area.mode === "perFloor" && !input.area.floors.some((floor) => floor.kind === "normal")) {
    context.addIssue({ code: "custom", path: ["area", "floors"], message: "Add at least one normal floor" });
  }
});

export type CalculatorInput = z.output<typeof calculatorInputSchema>;

export const quantityRuleSchema = z.object({
  itemCode: z.string().trim().regex(/^[a-z0-9_-]{2,60}$/),
  workPackage: z.string().trim().regex(/^[a-z0-9_-]{2,60}$/),
  driver: z.enum(["grossSqft", "footprintSqft", "plotSqft", "roofSqft", "bathrooms", "kitchens", "fixed"]),
  coefficient: positive,
  wastePct: nonnegative,
  packSize: positive.nullable(),
  note: z.string().trim().max(500).optional(),
});
export const profileRulesSchema = z.array(quantityRuleSchema).min(1).max(500);
export type QuantityRule = z.output<typeof quantityRuleSchema>;

export const rateItemSchema = z.object({
  code: z.string().trim().regex(/^[a-z0-9_-]{2,60}$/),
  category: z.enum(categoryCodes),
  labelEn: z.string().trim().min(2).max(120),
  labelBn: z.string().trim().min(2).max(120),
  spec: z.string().trim().min(2).max(240),
  unit: z.string().trim().min(1).max(30),
  unitRateBDT: positive,
  mode: z.enum(["ITEMIZED", "COMPOSITE"]),
  includes: z.object({ materials: z.boolean(), labour: z.boolean(), equipment: z.boolean(), transport: z.boolean(), tax: z.boolean(), waste: z.boolean() }),
  sourceRef: z.string().trim().min(5).max(500),
  sourceDate: z.iso.date(),
});
export type CalculatorRateItem = z.output<typeof rateItemSchema>;

export const rateBookSchema = z.object({
  version: z.string().trim().min(1).max(50),
  districtCode: z.enum(calculatorDistrictCodes),
  effectiveAt: z.iso.datetime(),
  reviewAt: z.iso.datetime(),
  items: z.array(rateItemSchema).min(1).max(1000),
});
export type CalculatorRateBookInput = z.output<typeof rateBookSchema>;

export const profileSchema = z.object({
  version: z.string().trim().min(1).max(50),
  rateBookVersion: z.string().trim().min(1).max(50),
  districtCode: z.enum(calculatorDistrictCodes),
  buildingType: z.enum(["residential", "commercial"]),
  structure: z.enum(["rcc", "other"]),
  foundation: z.enum(["shallow", "pile"]),
  finish: z.enum(["economy", "standard", "premium"]),
  scope: z.enum(["structure", "complete"]),
  floorMin: floorCount,
  floorMax: floorCount,
  areaMinSqft: positive,
  areaMaxSqft: positive,
  effectiveAt: z.iso.datetime(),
  reviewAt: z.iso.datetime(),
  engineerApproval: z.string().trim().min(5).max(160),
  referenceBOQ: z.string().trim().min(5).max(500),
  rules: profileRulesSchema,
});
export type CalculatorProfileInput = z.output<typeof profileSchema>;

export type EstimateStatus = "complete" | "partial" | "unavailable";
export type EstimateItem = { code: string; labelEn: string; labelBn: string; quantity: string; unit: string; unitRateBDT: string; costBDT: string; mode: "ITEMIZED" | "COMPOSITE"; note?: string };
export type EstimateCategory = { code: CategoryCode; labelEn: string; labelBn: string; status: "included" | "allowance" | "optional_excluded" | "not_estimated"; reason?: string; costBDT: string | null; items: EstimateItem[] };
export type EstimateResult = {
  status: EstimateStatus;
  inputsSummary: { districtCode: string; buildingType: string; structure: string; foundation: string; finish: string; scope: string; normalFloors: number; contingencyPct: string };
  normalizedArea: { plotSqft: string | null; footprintSqft: string | null; normalGrossSqft: string; specialGrossSqft: string; totalGrossSqft: string };
  rateBookVersion: string | null;
  rateAsOf: string | null;
  profileVersion: string | null;
  assumptions: string[];
  warnings: string[];
  categories: EstimateCategory[];
  materialsSummary: { code: string; labelEn: string; labelBn: string; quantity: string; unit: string }[];
  baseKnownSubtotalBDT: string | null;
  contingencyBDT: string | null;
  knownTotalBDT: string | null;
  completeTotalBDT: string | null;
  completeCostPerSqftBDT: string | null;
  rangeBDT: { low: string; high: string } | null;
  unpricedRequiredCategories: CategoryCode[];
  excludedCategories: CategoryCode[];
};

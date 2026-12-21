import { z } from "zod";
import { productBadges, projectStatuses, projectTypes } from "./schemas";

// The admin forms submit flat fields that match the Prisma columns one-to-one: the site is
// English-only, so there's one field per piece of content, no bilingual pairs.

export const productInputSchema = z.object({
  slug: z.string().trim().min(1).regex(/^[a-z0-9-]+$/, "Lowercase letters, numbers and hyphens only"),
  /** Slug of an existing category. */
  category: z.string().trim().min(1),
  name: z.string().trim().min(1),
  /** At least one brand; the first one's name is stored as the product's display `brand`. */
  brands: z.array(z.object({ name: z.string().trim().min(1), logoSrc: z.string().trim().min(1).nullable().default(null) })).min(1).max(12),
  description: z.string().trim().min(1),
  price: z.number().positive().nullable(),
  unit: z.string().trim().min(1),
  minOrder: z.number().positive(),
  deliveryArea: z.string().trim().min(1),
  badge: z.enum(productBadges).nullable(),
  imageSrc: z.string().trim().min(1),
  imageAlt: z.string().trim().min(1),
  featured: z.boolean(),
});
export type ProductInput = z.infer<typeof productInputSchema>;

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  imageSrc: z.string().trim().min(1).nullable().default(null),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

export const projectInputSchema = z.object({
  /** Optional and free-form: the route turns it (or the name) into a lowercase-hyphen slug. */
  slug: z.string().trim().default(""),
  name: z.string().trim().min(1),
  location: z.string().trim().min(1),
  description: z.string().trim().min(1),
  status: z.enum(projectStatuses),
  type: z.enum(projectTypes),
  landKatha: z.number().positive().nullable(),
  floors: z.number().int().positive().nullable(),
  imageSrc: z.string().trim().min(1),
  imageAlt: z.string().trim().min(1),
  imageAspect: z.enum(["16:9", "9:16"]),
  /** Up to 2 optional extra photos shown on the project's page. */
  gallery: z.array(z.object({ src: z.string().trim().min(1), alt: z.string().trim().min(1) })).max(2).default([]),
  featured: z.boolean(),
});
export type ProjectInput = z.infer<typeof projectInputSchema>;

/** The hyphenated strings the shared schemas use (e.g. "sand-aggregate") vs the DB enum's underscores. */
export const toDbEnum = (value: string) => value.replace(/-/g, "_");

/** "16:9" / "9:16" (the shared schema's values) vs the DB enum's identifiers. */
export const imageAspectToDb = { "16:9": "landscape", "9:16": "portrait" } as const;

// Shared API contract: update the corresponding web repository schema when this shape changes.
import { z } from "zod";
import { imageSchema, specItemSchema } from "./common";

/** A product category, managed in the admin dashboard. `productCount` is only set by the public list. */
export const categorySchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  image: z.string().nullable(),
  productCount: z.number().int().nonnegative().default(0),
});
export type Category = z.infer<typeof categorySchema>;

/** One brand sold for a product; the logo is optional. */
export const productBrandSchema = z.object({ name: z.string().min(1), logo: imageSchema.nullable().default(null) });
export type ProductBrand = z.infer<typeof productBrandSchema>;

export const productBadges = ["featured", "in-stock", "limited"] as const;
export const productBadgeSchema = z.enum(productBadges);
export type ProductBadge = z.infer<typeof productBadgeSchema>;

/** A building material in the market (agent.md §6.2, ProductCard). */
export const productSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  /** Slug of the product's category. */
  category: z.string().min(1),
  name: z.string().min(1),
  /** The first brand's name, shown on cards. */
  brand: z.string().min(1),
  /** Every brand sold for this product. */
  brands: z.array(productBrandSchema).default([]),
  /** Price in BDT per unit. null shows "Price on request". */
  price: z.number().positive().nullable(),
  /** Selling unit, for example "bag", "ton", "piece", "cft". */
  unit: z.string().min(1),
  minOrder: z.number().positive(),
  deliveryArea: z.string().min(1),
  badge: productBadgeSchema.nullable(),
  image: imageSchema,
  featured: z.boolean(),
  /** Rich-text (HTML) write-up, for the market card and the product's own page. */
  description: z.string().min(1),
  /** Extra photos beyond `image`, for the product's own page. */
  gallery: z.array(imageSchema).default([]),
  /** A simple spec sheet for the product's own page, e.g. grade, strength, origin. */
  specs: z.array(specItemSchema).default([]),
});
export type Product = z.infer<typeof productSchema>;

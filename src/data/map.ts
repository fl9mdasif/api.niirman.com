import { z } from "zod";
import type { Category as DbCategory, Product as DbProduct, Project as DbProject } from "@prisma/client";
import { imageSchema, productBrandSchema, specItemSchema, type Category, type Product, type Project } from "../schemas";

// Prisma returns enum identifiers; the website expects the hyphenated strings.
const badge = { featured: "featured", in_stock: "in-stock", limited: "limited" } as const;
const imageAspect = { landscape: "16:9", portrait: "9:16" } as const;

const galleryJsonSchema = z.array(z.object({ src: z.string().min(1), alt: z.string().min(1) }));
const brandsJsonSchema = z.array(z.object({ name: z.string().min(1), logoSrc: z.string().min(1).nullish() }));
const specsJsonSchema = z.array(z.object({ label: z.string().min(1), value: z.string().min(1) }));

/** Parses a gallery/specs JSON column; a malformed value (hand-edited in a DB tool) becomes []. */
function parseGallery(value: unknown): z.infer<typeof imageSchema>[] {
  const result = galleryJsonSchema.safeParse(value);
  if (!result.success) return [];
  return result.data;
}

function parseSpecs(value: unknown): z.infer<typeof specItemSchema>[] {
  const result = specsJsonSchema.safeParse(value);
  if (!result.success) return [];
  return result.data;
}

/** A malformed or empty brand list falls back to the single `brand` name. */
function parseBrands(value: unknown, fallback: string): z.infer<typeof productBrandSchema>[] {
  const result = brandsJsonSchema.safeParse(value);
  const list = result.success ? result.data : [];
  if (list.length === 0) return [{ name: fallback, logo: null }];
  return list.map((b) => ({ name: b.name, logo: b.logoSrc ? { src: b.logoSrc, alt: b.name } : null }));
}

/** Turns a Category row into the shape the website uses. */
export function toCategory(row: DbCategory, productCount = 0): Category {
  return { id: row.id, slug: row.slug, name: row.name, image: row.imageSrc, productCount };
}

/** Turns a Product row into the shape the website uses. */
export function toProduct(row: DbProduct): Product {
  return {
    id: row.id,
    slug: row.slug,
    category: row.categorySlug,
    name: row.name,
    brand: row.brand,
    brands: parseBrands(row.brandsJson, row.brand),
    price: row.price,
    unit: row.unit,
    minOrder: row.minOrder,
    deliveryArea: row.deliveryArea,
    badge: row.badge ? badge[row.badge] : null,
    image: { src: row.imageSrc, alt: row.imageAlt },
    featured: row.featured,
    description: row.description,
    gallery: parseGallery(row.galleryJson),
    specs: parseSpecs(row.specsJson),
  };
}

/** Turns a Project row into the shape the website uses. */
export function toProject(row: DbProject): Project {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    location: row.location,
    status: row.status,
    type: row.type,
    landKatha: row.landKatha,
    floors: row.floors,
    image: { src: row.imageSrc, alt: row.imageAlt },
    featured: row.featured,
    description: row.description,
    gallery: parseGallery(row.galleryJson),
    imageAspect: imageAspect[row.imageAspect],
  };
}

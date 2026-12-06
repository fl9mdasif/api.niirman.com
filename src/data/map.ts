import { z } from "zod";
import type { Product as DbProduct, Project as DbProject } from "@prisma/client";
import { imageSchema, specItemSchema, type Product, type Project } from "../schemas";

// Prisma returns enum identifiers; the website expects the hyphenated strings.
const category = { cement: "cement", rod: "rod", bricks: "bricks", tiles: "tiles", sand_aggregate: "sand-aggregate", others: "others" } as const;
const badge = { featured: "featured", in_stock: "in-stock", limited: "limited" } as const;
const imageAspect = { landscape: "16:9", portrait: "9:16" } as const;

const galleryJsonSchema = z.array(z.object({ src: z.string().min(1), alt: z.string().min(1) }));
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

/** Turns a Product row into the shape the website uses. */
export function toProduct(row: DbProduct): Product {
  return {
    id: row.id,
    slug: row.slug,
    category: category[row.category],
    name: row.name,
    brand: row.brand,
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

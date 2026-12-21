import { db } from "../db";
import { products, projects } from "./placeholders";

// Puts the placeholder products and projects into the database, so there is something to
// start from. Run once with `pnpm --filter api db:seed`, then edit or add real rows in
// Prisma Studio. Upserts on `slug`, so running it again does no harm.

// The website's enums use hyphens; the database enums use underscores.
const dbEnum = (value: string) => value.replace(/-/g, "_");

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed in production: it would overwrite products and projects edited in the dashboard.");
  }
  if (!db) throw new Error("No DATABASE_URL set, so there is no database to seed.");

  for (const p of products) {
    const data = {
      slug: p.slug,
      categorySlug: p.category,
      name: p.name,
      brand: p.brand,
      brandsJson: p.brands.map((b) => ({ name: b.name, logoSrc: b.logo?.src ?? null })),
      description: p.description,
      price: p.price,
      unit: p.unit,
      minOrder: p.minOrder,
      deliveryArea: p.deliveryArea,
      badge: (p.badge ? dbEnum(p.badge) : null) as never,
      imageSrc: p.image.src,
      imageAlt: p.image.alt,
      featured: p.featured,
    };
    await db.product.upsert({ where: { slug: p.slug }, create: data, update: data });
  }

  for (const p of projects) {
    const data = {
      slug: p.slug,
      name: p.name,
      location: p.location,
      description: p.description,
      status: p.status,
      type: p.type,
      landKatha: p.landKatha,
      floors: p.floors,
      imageSrc: p.image.src,
      imageAlt: p.image.alt,
      featured: p.featured,
    };
    await db.project.upsert({ where: { slug: p.slug }, create: data, update: data });
  }

  console.info(`Seeded ${products.length} products and ${projects.length} projects.`);
}

main()
  .then(() => db?.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await db?.$disconnect();
    process.exit(1);
  });

import { db } from "../db";

// One-off: creates the default categories and copies each product's old enum category (and its
// single `brand`) into the new `categorySlug` / `brandsJson` columns. Safe to run again.

const defaults = [
  { slug: "cement", name: "Cement" },
  { slug: "rod", name: "Rod" },
  { slug: "bricks", name: "Bricks" },
  { slug: "tiles", name: "Tiles" },
  { slug: "sand-aggregate", name: "Sand & Aggregate" },
  { slug: "others", name: "Others" },
];

async function main() {
  if (!db) throw new Error("No DATABASE_URL set.");
  for (const [index, c] of defaults.entries()) {
    const data = { name: c.name, imageSrc: `/homepage/market/${c.slug}.webp`, sortOrder: index };
    await db.category.upsert({ where: { slug: c.slug }, create: { slug: c.slug, ...data }, update: {} });
  }
  const updated = await db.$executeRawUnsafe(
    `UPDATE "Product" SET "categorySlug" = REPLACE("category"::text, '_', '-') WHERE "categorySlug" IS NULL`,
  );
  const branded = await db.$executeRawUnsafe(
    `UPDATE "Product" SET "brandsJson" = jsonb_build_array(jsonb_build_object('name', "brand")) WHERE "brandsJson" = '[]'::jsonb`,
  );
  console.log(`categories ready; ${updated} products got a categorySlug; ${branded} got a brand list`);
  const check = await db.$queryRawUnsafe(`SELECT slug, "categorySlug", "brandsJson" FROM "Product"`);
  console.log(JSON.stringify(check));
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

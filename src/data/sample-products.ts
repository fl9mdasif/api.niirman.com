import { db } from "../db";

// One-off: fills the market with sample products so the page has something to show. Upserts on
// `slug`, so it also rewrites the two products that were created by hand. The client replaces
// the brands, specs and pictures from the admin dashboard later.

type Sample = {
  slug: string;
  category: string;
  name: string;
  brands: string[];
  unit: string;
  minOrder: number;
  description: string;
  specs: [string, string][];
  badge: "featured" | "in_stock" | "limited" | null;
  featured: boolean;
};

const samples: Sample[] = [
  {
    slug: "tmt-rod-500w",
    category: "rod",
    name: "TMT Rod 500W",
    brands: ["BSRM", "KSRM", "AKS"],
    unit: "ton",
    minOrder: 1,
    description: "<p>High-strength TMT reinforcement bars for columns, beams and slabs. Available in the common diameters, cut and delivered to your site.</p>",
    specs: [["Grade", "500W"], ["Diameters", "8 mm to 25 mm"], ["Standard", "BDS ISO 6935-2"]],
    badge: "featured",
    featured: true,
  },
  {
    slug: "placeholder-cement1",
    category: "cement",
    name: "Portland Composite Cement (50 kg bag)",
    brands: ["Shah Cement", "Seven Rings", "Crown Cement"],
    unit: "bag",
    minOrder: 10,
    description: "<p>Portland Composite Cement for foundations, columns, slabs and plaster. Supplied fresh in sealed 50 kg bags.</p>",
    specs: [["Type", "Portland Composite Cement"], ["Pack size", "50 kg bag"], ["Standard", "BDS EN 197-1"]],
    badge: "in_stock",
    featured: true,
  },
  {
    slug: "bricks",
    category: "bricks",
    name: "First-Class Machine-Made Bricks",
    brands: ["Akij Bricks", "Sun Bricks"],
    unit: "piece",
    minOrder: 1000,
    description: "<p>Uniform, well-burnt first-class bricks for load-bearing and partition walls. Sold per thousand and delivered by truck.</p>",
    specs: [["Class", "First class"], ["Size", "9.5 x 4.5 x 2.75 in"], ["Compressive strength", "3,000 psi and above"]],
    badge: "in_stock",
    featured: true,
  },
  {
    slug: "sylhet-sand",
    category: "sand-aggregate",
    name: "Sylhet Sand",
    brands: ["Sylhet Sand Supply"],
    unit: "cft",
    minOrder: 100,
    description: "<p>Coarse Sylhet sand, washed and screened, for concrete, masonry and plaster work.</p>",
    specs: [["Type", "Coarse sand"], ["Fineness modulus", "2.8 to 3.2"], ["Source", "Sylhet"]],
    badge: null,
    featured: false,
  },
  {
    slug: "stone-chips-three-quarter",
    category: "sand-aggregate",
    name: "Stone Chips 3/4 inch",
    brands: ["Local Crusher Supply"],
    unit: "cft",
    minOrder: 100,
    description: "<p>Clean, hard-crushed stone chips for structural concrete, roof casting and road base.</p>",
    specs: [["Size", "3/4 inch"], ["Type", "Crushed stone"], ["Use", "Concrete and road base"]],
    badge: null,
    featured: false,
  },
  {
    slug: "ceramic-floor-tiles-24x24",
    category: "tiles",
    name: "Ceramic Floor Tiles 24 x 24",
    brands: ["RAK Ceramics", "Akij Ceramics"],
    unit: "box",
    minOrder: 5,
    description: "<p>Durable glazed ceramic floor tiles in neutral designs for living rooms, bedrooms and corridors.</p>",
    specs: [["Size", "24 x 24 in (600 x 600 mm)"], ["Finish", "Glazed, matte"], ["Pieces per box", "4"]],
    badge: null,
    featured: false,
  },
  {
    slug: "wall-putty-20kg",
    category: "others",
    name: "Wall Putty 20 kg",
    brands: ["Berger", "Asian Paints"],
    unit: "bag",
    minOrder: 2,
    description: "<p>White cement-based wall putty that gives a smooth, even base before painting. Suitable for interior and exterior walls.</p>",
    specs: [["Pack size", "20 kg bag"], ["Coverage", "About 120 sq ft per bag, two coats"], ["Use", "Interior and exterior"]],
    badge: null,
    featured: false,
  },
];

async function main() {
  if (!db) throw new Error("No DATABASE_URL set.");
  for (const s of samples) {
    const data = {
      slug: s.slug,
      categorySlug: s.category,
      name: s.name,
      brand: s.brands[0]!,
      brandsJson: s.brands.map((name) => ({ name, logoSrc: null })),
      price: null,
      unit: s.unit,
      minOrder: s.minOrder,
      deliveryArea: "Chuadanga and nearby areas",
      badge: s.badge as never,
      imageSrc: `/homepage/market/${s.category}.webp`,
      imageAlt: s.name,
      featured: s.featured,
      description: s.description,
      specsJson: s.specs.map(([label, value]) => ({ label, value })),
    };
    await db.product.upsert({ where: { slug: s.slug }, create: data, update: data });
    console.log("upserted", s.slug);
  }
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

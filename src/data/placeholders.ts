import type { Product, Project } from "../schemas";

// No sample content on purpose: with no DATABASE_URL the public API returns empty lists, and
// `db:seed` has nothing to insert. Real products and projects are added in the admin dashboard.

export const products: Product[] = [];

export const projects: Project[] = [];

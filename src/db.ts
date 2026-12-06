import { PrismaClient } from "@prisma/client";
import { throttled, withPoolParams } from "./db-resilience";

function create() {
  const url = process.env.DATABASE_URL;
  return url ? new PrismaClient({ datasources: { db: { url: withPoolParams(url) } } }) : null;
}

/**
 * One Prisma client for the process, or null when no database is configured.
 * With no DATABASE_URL the API keeps serving the placeholder data, so the site
 * works before any database is set up.
 *
 * `db` is a live binding: when a connection dies (Neon suspends idle databases) the error
 * handler calls `resetDb()`, and every route that reads `db` afterwards gets a fresh client.
 */
export let db: PrismaClient | null = create();

export const hasDatabase = Boolean(process.env.DATABASE_URL);

export const resetDb = throttled(() => {
  const old = db;
  db = create();
  void old?.$disconnect().catch(() => undefined);
});

/** Lets the pool close cleanly when the dev server restarts, instead of leaking connections. */
export async function closeDb() {
  await db?.$disconnect().catch(() => undefined);
}

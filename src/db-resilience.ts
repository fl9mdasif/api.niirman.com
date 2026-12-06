import { Prisma } from "@prisma/client";

/** Errors that mean "the connection went away", not "the query is wrong". Worth a fresh client. */
const TRANSIENT_CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024", "P2037"]);

export function isTransient(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return TRANSIENT_CODES.has(error.code);
  if (error instanceof Prisma.PrismaClientInitializationError) return true;
  if (error instanceof Prisma.PrismaClientRustPanicError) return true;
  if (error instanceof Prisma.PrismaClientUnknownRequestError) return /clos|terminat|connection|socket/i.test(error.message);
  return false;
}

/**
 * Windows refuses to open TLS for a process that runs in a restricted sandbox (for example one
 * started by an editor's AI agent). It is a fault of the process, not of the database, so a
 * new Prisma client in the same process can never fix it: the API must be started elsewhere.
 */
export function sandboxHint(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return /no credentials are available in the security package|-2146893042/i.test(text)
    ? "This API process cannot open TLS connections (Windows security context). Stop it and start the API from a normal terminal: pnpm run dev"
    : undefined;
}

/**
 * Adds connection-pool settings the URL does not already have, leaving the rest of it untouched.
 * Neon suspends an idle database after 5 minutes, which is also Prisma's default idle lifetime,
 * so a pooled connection can be handed out just after the server killed it. A shorter idle
 * lifetime retires connections before that, and the small pool stops every restart of the dev
 * server from opening a dozen connections.
 */
export function withPoolParams(url: string) {
  const [base, query = ""] = url.split("?");
  const params = new URLSearchParams(query);
  const defaults = {
    connect_timeout: "15",
    pool_timeout: "20",
    connection_limit: "5",
    max_idle_connection_lifetime: "60",
  };
  for (const [key, value] of Object.entries(defaults)) if (!params.has(key)) params.set(key, value);
  return `${base}?${params.toString()}`;
}

/** A short, secret-free description of an error, safe to log and to show in /health/db. */
export function describeError(error: unknown) {
  const name = error instanceof Error ? error.name : typeof error;
  const code = typeof (error as { code?: unknown })?.code === "string" ? (error as { code: string }).code : undefined;
  const message = (error instanceof Error ? error.message : String(error))
    .split("\n").map((line) => line.trim()).filter(Boolean).slice(-2).join(" ")
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"`]+/gi, "<url>")
    .slice(0, 300);
  return { name, code, message };
}

/** Runs `reset` at most once per `windowMs`, so a burst of failing requests rebuilds the client once. */
export function throttled(reset: () => void, windowMs = 2000, now: () => number = Date.now) {
  let last = Number.NEGATIVE_INFINITY;
  return () => {
    const current = now();
    if (current - last < windowMs) return false;
    last = current;
    reset();
    return true;
  };
}
